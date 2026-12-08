import crypto from "node:crypto";
import { centsToJsonString, formatBrl, parseBrlToCents, toCents, type Cents } from "@/domain/money";
import type {
  AccountKind,
  CreditCard,
  CreditCardStatement,
  DataStatus,
  FinancialTransaction,
  HouseholdRole,
  IncomeClassification,
  IncomePredictability,
  PaymentMethod,
  TransactionKind,
  Visibility,
} from "@/domain/types";
import {
  applyStatementPayment,
  computeCardLimitSummary,
  generateCardInstallments,
  resolveStatementCycleForPurchase,
} from "@/engines/fce/credit-card";
import {
  buildDoubleEntry,
  buildReversalEntry,
  computeLedgerBalances,
  resolveEventAccountPair,
} from "@/engines/fce/ledger";
import { computeThreeFinancialViews } from "@/engines/fce/reconciliation";
import { expandRecurrencesInWindow } from "@/engines/fce/recurrence";
import { evaluateBudget } from "@/engines/bie/budget";
import { suggestAdaptiveCategory } from "@/engines/fie/intelligence";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";
import {
  loadLocalDataset,
  resetLocalDataset,
  saveLocalDataset,
  LOCAL_PARTNER_ID,
} from "@/repositories/local-store";
import type { HouseholdDataset, OnboardingState } from "@/repositories/types";
import { canManageHouseholdRole, canWriteRole, filterAuthorizedRecords } from "@/security/auth";
import { getDashboardIntelligenceHighlight } from "./intelligence-service";
import { getMonthBounds, getTodayIso, resolveDatasetSecurityContext } from "./service-context";

export { getMonthBounds, getTodayIso, resolveDatasetSecurityContext };

function getOrCreateStatement(
  dataset: HouseholdDataset,
  card: CreditCard,
  purchaseDate: string,
): CreditCardStatement {
  const cycle = resolveStatementCycleForPurchase(purchaseDate, card.closingDay, card.dueDay);
  let statement = dataset.statements.find(
    (s) =>
      s.creditCardId === card.id &&
      s.cycleYear === cycle.cycleYear &&
      s.cycleMonth === cycle.cycleMonth,
  );
  if (!statement) {
    statement = {
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      creditCardId: card.id,
      cycleYear: cycle.cycleYear,
      cycleMonth: cycle.cycleMonth,
      closingDate: cycle.closingDate,
      dueDate: cycle.dueDate,
      totalCents: 0n,
      paidCents: 0n,
      creditSurplusCents: 0n,
      status: "open",
      visibility: card.visibility,
      ownerUserId: card.ownerUserId,
    };
    dataset.statements.push(statement);
  }
  return statement;
}

function getOrCreateStatementForDueDate(
  dataset: HouseholdDataset,
  card: CreditCard,
  dueDate: string,
): CreditCardStatement {
  const [yStr, mStr] = dueDate.split("-");
  const dueYear = Number(yStr);
  const dueMonth = Number(mStr);
  // Se dueDay <= closingDay, ciclo pertence ao mês anterior ao vencimento
  const cycleDate = card.dueDay <= card.closingDay
    ? new Date(Date.UTC(dueYear, dueMonth - 2, 1))
    : new Date(Date.UTC(dueYear, dueMonth - 1, 1));
  const cycleYear = cycleDate.getUTCFullYear();
  const cycleMonth = cycleDate.getUTCMonth() + 1;

  let statement = dataset.statements.find(
    (s) =>
      s.creditCardId === card.id &&
      s.cycleYear === cycleYear &&
      s.cycleMonth === cycleMonth,
  );
  if (!statement) {
    const closingDayClamped = Math.min(card.closingDay, new Date(Date.UTC(cycleYear, cycleMonth, 0)).getUTCDate());
    const closingDate = `${String(cycleYear).padStart(4, "0")}-${String(cycleMonth).padStart(2, "0")}-${String(closingDayClamped).padStart(2, "0")}`;
    statement = {
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      creditCardId: card.id,
      cycleYear,
      cycleMonth,
      closingDate,
      dueDate,
      totalCents: 0n,
      paidCents: 0n,
      creditSurplusCents: 0n,
      status: "open",
      visibility: card.visibility,
      ownerUserId: card.ownerUserId,
    };
    dataset.statements.push(statement);
  }
  return statement;
}

export function getSerializedDashboard(todayOverride?: string, sessionUserId?: string | null) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, sessionUserId);
  const today = todayOverride ?? getTodayIso();
  const { start: monthStart, end: monthEnd } = getMonthBounds(today);
  const [curYear, curMonth] = today.split("-").map(Number);

  const visibleAccounts = filterAuthorizedRecords(ctx, dataset.accounts);
  const visibleEntries = filterAuthorizedRecords(ctx, dataset.journalEntries);
  const visibleTransactions = filterAuthorizedRecords(ctx, dataset.transactions);
  const visibleCards = filterAuthorizedRecords(ctx, dataset.creditCards);
  const visibleStatements = filterAuthorizedRecords(ctx, dataset.statements);
  const visibleReserves = filterAuthorizedRecords(ctx, dataset.reserves);
  const visibleGoals = filterAuthorizedRecords(ctx, dataset.goals);
  const visibleIncomeSources = filterAuthorizedRecords(ctx, dataset.incomeSources);
  const visibleRecurrences = filterAuthorizedRecords(ctx, dataset.recurrences);
  const visibleBudgets = filterAuthorizedRecords(ctx, dataset.budgets);
  const visibleSeasonal = filterAuthorizedRecords(ctx, dataset.seasonalEvents);
  const visibleDebts = filterAuthorizedRecords(ctx, dataset.debts);

  const ledgerBalances = computeLedgerBalances(dataset.ledgerAccounts, visibleEntries);
  const accountsWithBalances: AccountWithBalance[] = visibleAccounts.map((acc) => ({
    ...acc,
    calculatedBalanceCents: ledgerBalances.data.rawAccountSums[acc.ledgerAccountId] ?? 0n,
  }));

  const approvedBudget =
    visibleBudgets
      .filter(
        (b) =>
          b.status === "approved" &&
          b.periodType === "monthly" &&
          b.periodYear === curYear &&
          b.periodMonth === curMonth,
      )
      .sort((a, b) => b.version - a.version)[0] ?? null;

  const budgetEval = evaluateBudget({
    today,
    periodStart: monthStart,
    periodEnd: monthEnd,
    budget: approvedBudget,
    categories: dataset.categories,
    transactions: visibleTransactions,
    installments: dataset.installments,
    recurrences: visibleRecurrences,
    seasonalEvents: visibleSeasonal,
  });

  const sts = computeSafeToSpend({
    today,
    accounts: accountsWithBalances,
    reserves: visibleReserves,
    goals: visibleGoals,
    statements: visibleStatements,
    transactions: visibleTransactions,
    incomeSources: visibleIncomeSources,
    recurrences: visibleRecurrences,
    debts: visibleDebts,
    safetyMarginCents: approvedBudget?.safetyMarginCents ?? 0n,
    approvedBudgetSlackCents: budgetEval.data.approvedBudgetSlackCents,
  });

  const threeViews = computeThreeFinancialViews({
    monthStart,
    monthEnd,
    transactions: visibleTransactions,
    installments: dataset.installments,
    recurrences: visibleRecurrences,
  });

  const cardsWithSummary = visibleCards
    .filter((c) => !c.isArchived)
    .map((card) => {
      const rawCardLedger = ledgerBalances.data.rawAccountSums[card.liabilityLedgerAccountId] ?? 0n;
      const ledgerLiabilityCents = -rawCardLedger; // passivo é credor negativo no ledger
      const unbilledFutureInstallmentsCents = dataset.installments
        .filter((i) => i.creditCardId === card.id && i.status === "scheduled" && i.dueDate > today)
        .reduce((acc, i) => acc + i.amountCents, 0n);

      const summary = computeCardLimitSummary({
        card,
        ledgerLiabilityCents,
        unbilledFutureInstallmentsCents,
      });

      const cardStatements = visibleStatements
        .filter((s) => s.creditCardId === card.id)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

      return {
        ...card,
        limitCents: centsToJsonString(card.limitCents),
        usedLimitCents: centsToJsonString(summary.data.usedLimitCents),
        availableLimitCents: centsToJsonString(summary.data.availableLimitCents),
        creditSurplusCents: centsToJsonString(summary.data.creditSurplusCents),
        statements: cardStatements.map((s) => ({
          ...s,
          totalCents: centsToJsonString(s.totalCents),
          paidCents: centsToJsonString(s.paidCents),
          remainingCents: centsToJsonString(s.totalCents > s.paidCents ? s.totalCents - s.paidCents : 0n),
          creditSurplusCents: centsToJsonString(s.creditSurplusCents),
        })),
      };
    });

  // Próximos vencimentos (14 dias)
  const upcomingHorizonEnd = new Date(Date.parse(`${today}T00:00:00Z`) + 14 * 86400_000)
    .toISOString()
    .slice(0, 10);

  const upcomingItems = [
    ...visibleTransactions
      .filter((t) => t.status === "planned" && (t.dueDate ?? t.purchaseDate) <= upcomingHorizonEnd)
      .map((t) => ({
        id: t.id,
        title: t.description,
        dueDate: t.dueDate ?? t.purchaseDate,
        amountCents: centsToJsonString(t.amountCents),
        kind: t.kind,
        isOverdue: (t.dueDate ?? t.purchaseDate) < today,
      })),
    ...visibleStatements
      .filter((s) => s.totalCents > s.paidCents && s.dueDate <= upcomingHorizonEnd)
      .map((s) => ({
        id: s.id,
        title: `Fatura ${String(s.cycleMonth).padStart(2, "0")}/${s.cycleYear}`,
        dueDate: s.dueDate,
        amountCents: centsToJsonString(s.totalCents - s.paidCents),
        kind: "card_statement" as const,
        isOverdue: s.dueDate < today || s.status === "overdue",
      })),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const calendarEvents = [
    ...visibleTransactions
      .filter((t) => t.status !== "cancelled" && t.status !== "reversed")
      .map((t) => ({
        id: t.id,
        date: t.dueDate ?? t.settledDate ?? t.purchaseDate,
        title: t.description,
        amountCents: centsToJsonString(t.amountCents),
        kind: t.kind,
        status: t.status,
      })),
    ...expandRecurrencesInWindow(visibleRecurrences, monthStart, monthEnd).map((occ) => ({
      id: `${occ.recurringId}-${occ.dueDate}`,
      date: occ.dueDate,
      title: `${occ.description} (previsto)`,
      amountCents: centsToJsonString(occ.amountCents),
      kind: occ.kind,
      status: "planned" as const,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const serializeHorizon = (h: typeof sts.data.untilNextIncome) => ({
    ...h,
    operationalLiquidityCents: centsToJsonString(h.operationalLiquidityCents),
    minProjectedBalanceCents: centsToJsonString(h.minProjectedBalanceCents),
    cashSlackCents: centsToJsonString(h.cashSlackCents),
    budgetSlackCents: h.budgetSlackCents !== null ? centsToJsonString(h.budgetSlackCents) : null,
    safeToSpendCents: centsToJsonString(h.safeToSpendCents),
    cashDeficitRiskCents: centsToJsonString(h.cashDeficitRiskCents),
    breakdown: h.breakdown.map((b) => ({ ...b, amountCents: centsToJsonString(b.amountCents) })),
  });

  return {
    today,
    householdId: dataset.householdId,
    householdName: dataset.householdName,
    isDemoData: dataset.isDemoData,
    currentUser: dataset.members.find((m) => m.userId === dataset.currentUserId) ?? dataset.members[0]!,
    aiConsentEnabled: dataset.aiConsentEnabled,
    onboarding: {
      ...dataset.onboarding,
      essentialMonthlyEstimateCents:
        dataset.onboarding.essentialMonthlyEstimateCents !== null
          ? centsToJsonString(dataset.onboarding.essentialMonthlyEstimateCents)
          : null,
      desiredStandardMonthlyCents:
        dataset.onboarding.desiredStandardMonthlyCents !== null
          ? centsToJsonString(dataset.onboarding.desiredStandardMonthlyCents)
          : null,
    },
    members: dataset.members,
    categories: dataset.categories,
    accounts: accountsWithBalances.filter((a) => !a.isArchived).map((a) => ({
      ...a,
      reconciledBalanceCents: centsToJsonString(a.reconciledBalanceCents),
      overdraftLimitCents: centsToJsonString(a.overdraftLimitCents),
      calculatedBalanceCents: centsToJsonString(a.calculatedBalanceCents),
      reconciliationDiffCents: centsToJsonString(a.calculatedBalanceCents - a.reconciledBalanceCents),
    })),
    archivedAccounts: accountsWithBalances.filter((a) => a.isArchived).map((a) => ({
      ...a,
      reconciledBalanceCents: centsToJsonString(a.reconciledBalanceCents),
      overdraftLimitCents: centsToJsonString(a.overdraftLimitCents),
      calculatedBalanceCents: centsToJsonString(a.calculatedBalanceCents),
      reconciliationDiffCents: centsToJsonString(a.calculatedBalanceCents - a.reconciledBalanceCents),
    })),
    creditCards: cardsWithSummary,
    incomeSources: visibleIncomeSources.map((s) => ({
      ...s,
      defaultAmountCents: s.defaultAmountCents !== null ? centsToJsonString(s.defaultAmountCents) : null,
    })),
    transactions: visibleTransactions
      .slice()
      .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate))
      .map((t) => ({
        ...t,
        amountCents: centsToJsonString(t.amountCents),
      })),
    installments: dataset.installments.map((i) => ({
      ...i,
      amountCents: centsToJsonString(i.amountCents),
    })),
    upcomingItems,
    calendarEvents,
    safeToSpend: {
      meta: sts.meta,
      status: sts.data.status,
      consolidatedLiquidBalanceCents: centsToJsonString(sts.data.consolidatedLiquidBalanceCents),
      negativeAccountsTotalCents: centsToJsonString(sts.data.negativeAccountsTotalCents),
      protectedReservesExcludedCents: centsToJsonString(sts.data.protectedReservesExcludedCents),
      unbackedGoalsExcludedCents: centsToJsonString(sts.data.unbackedGoalsExcludedCents),
      overdueObligationsCents: centsToJsonString(sts.data.overdueObligationsCents),
      untilNextIncome: serializeHorizon(sts.data.untilNextIncome),
      untilEndOfMonth: serializeHorizon(sts.data.untilEndOfMonth),
      warnings: sts.data.warnings,
    },
    threeViews: {
      period: threeViews.data.period,
      v1Consumption: {
        cashAndAccountExpensesCents: centsToJsonString(threeViews.data.v1Consumption.cashAndAccountExpensesCents),
        cardPurchasesFullCents: centsToJsonString(threeViews.data.v1Consumption.cardPurchasesFullCents),
        feesAndInterestCents: centsToJsonString(threeViews.data.v1Consumption.feesAndInterestCents),
        refundsAndCancellationsOffsetCents: centsToJsonString(
          threeViews.data.v1Consumption.refundsAndCancellationsOffsetCents,
        ),
        netConsumptionCents: centsToJsonString(threeViews.data.v1Consumption.netConsumptionCents),
      },
      v2MonthlyCommitments: {
        nonCardExpensesAndFeesCents: centsToJsonString(threeViews.data.v2MonthlyCommitments.nonCardExpensesAndFeesCents),
        cardInstallmentsDueInMonthCents: centsToJsonString(
          threeViews.data.v2MonthlyCommitments.cardInstallmentsDueInMonthCents,
        ),
        plannedRecurringExpensesCents: centsToJsonString(
          threeViews.data.v2MonthlyCommitments.plannedRecurringExpensesCents,
        ),
        debtPrincipalDueCents: centsToJsonString(threeViews.data.v2MonthlyCommitments.debtPrincipalDueCents),
        totalCommitmentsCents: centsToJsonString(threeViews.data.v2MonthlyCommitments.totalCommitmentsCents),
        expectedIncomeCents: centsToJsonString(threeViews.data.v2MonthlyCommitments.expectedIncomeCents),
        commitmentRatioPercent: threeViews.data.v2MonthlyCommitments.commitmentRatioPercent,
      },
      v3RealizedCashFlow: {
        cashInflowsCents: centsToJsonString(threeViews.data.v3RealizedCashFlow.cashInflowsCents),
        cashOutflowsCents: centsToJsonString(threeViews.data.v3RealizedCashFlow.cashOutflowsCents),
        netCashFlowCents: centsToJsonString(threeViews.data.v3RealizedCashFlow.netCashFlowCents),
        internalTransfersExcludedCents: centsToJsonString(
          threeViews.data.v3RealizedCashFlow.internalTransfersExcludedCents,
        ),
        reserveMovesExcludedCents: centsToJsonString(threeViews.data.v3RealizedCashFlow.reserveMovesExcludedCents),
        cardPaymentsIncludedInOutflowCents: centsToJsonString(
          threeViews.data.v3RealizedCashFlow.cardPaymentsIncludedInOutflowCents,
        ),
      },
      reconciliationBridge: {
        v1MinusV3Cents: centsToJsonString(threeViews.data.reconciliationBridge.v1MinusV3Cents),
        unpaidCardPurchasesMinusCardPaymentsCents: centsToJsonString(
          threeViews.data.reconciliationBridge.unpaidCardPurchasesMinusCardPaymentsCents,
        ),
        notes: threeViews.data.reconciliationBridge.notes,
      },
    },
    ledgerIntegrityCheckCents: centsToJsonString(ledgerBalances.data.netLedgerCheckCents),
    intelligenceHighlight: getDashboardIntelligenceHighlight(dataset, ctx, today),
  };
}

export function createAccountService(input: {
  name: string;
  accountKind: AccountKind;
  initialBalanceInput?: string;
  overdraftLimitInput?: string;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: papel viewer não permite criar contas.");
  }

  const accountId = crypto.randomUUID();
  const ledgerAccountId = crypto.randomUUID();
  const visibility = input.visibility ?? "shared";
  const initialBalanceCents = input.initialBalanceInput ? parseBrlToCents(input.initialBalanceInput) : 0n;
  const overdraftLimitCents = input.overdraftLimitInput ? parseBrlToCents(input.overdraftLimitInput) : 0n;

  dataset.ledgerAccounts.push({
    id: ledgerAccountId,
    householdId: dataset.householdId,
    name: input.name.trim(),
    accountType: input.accountKind === "reserve" ? "ASSET_RESERVE" : "ASSET_LIQUID",
    visibility,
    ownerUserId: ctx.userId,
  });

  const now = new Date().toISOString();
  dataset.accounts.push({
    id: accountId,
    householdId: dataset.householdId,
    name: input.name.trim(),
    accountKind: input.accountKind,
    ledgerAccountId,
    reconciledBalanceCents: initialBalanceCents,
    reconciledAt: now,
    overdraftLimitCents: overdraftLimitCents > 0n ? overdraftLimitCents : 0n,
    isProtected: input.accountKind === "reserve",
    visibility,
    ownerUserId: ctx.userId,
    isArchived: false,
  });

  // Saldo inicial não é receita — contrapartida em EQUITY_OPENING
  if (initialBalanceCents !== 0n) {
    const absAmount = initialBalanceCents > 0n ? initialBalanceCents : -initialBalanceCents;
    const debitAccountId = initialBalanceCents > 0n ? ledgerAccountId : "la-equity-opening";
    const creditAccountId = initialBalanceCents > 0n ? "la-equity-opening" : ledgerAccountId;
    const je = buildDoubleEntry({
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      entryDate: getTodayIso(),
      description: `Saldo inicial — ${input.name.trim()}`,
      eventType: "opening_balance",
      postedBy: ctx.userId,
      visibility,
      ownerUserId: ctx.userId,
      amountCents: absAmount,
      debitAccountId,
      creditAccountId,
    });
    dataset.journalEntries.push(je);

    dataset.transactions.push({
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      kind: "opening_balance",
      status: "posted",
      description: `Saldo inicial — ${input.name.trim()}`,
      amountCents: absAmount,
      purchaseDate: getTodayIso(),
      settledDate: getTodayIso(),
      paymentMethod: "other",
      accountId,
      journalEntryId: je.id,
      installmentCount: 1,
      dataStatus: "confirmed",
      visibility,
      ownerUserId: ctx.userId,
      createdBy: ctx.userId,
    });
  }

  saveLocalDataset(dataset);
  return { accountId };
}

export function updateAccountService(input: {
  accountId: string;
  name?: string;
  isArchived?: boolean;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");
  const account = filterAuthorizedRecords(ctx, dataset.accounts).find((a) => a.id === input.accountId);
  if (!account) throw new Error("Conta não encontrada.");
  const name = input.name?.trim();
  if (input.name !== undefined && !name) throw new Error("Informe o nome da conta.");
  if (input.isArchived === true && !account.isArchived) {
    const balances = computeLedgerBalances(dataset.ledgerAccounts, dataset.journalEntries);
    const balance = balances.data.rawAccountSums[account.ledgerAccountId] ?? 0n;
    if (balance !== 0n || account.reconciledBalanceCents !== 0n) {
      throw new Error("Zere o saldo calculado e concilie o saldo bancário antes de inativar a conta.");
    }
  }
  if (name !== undefined) account.name = name;
  if (input.isArchived !== undefined) account.isArchived = input.isArchived;
  saveLocalDataset(dataset);
  return { ok: true };
}

export function reconcileAccountService(input: {
  accountId: string;
  bankBalanceInput: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: papel viewer não permite conciliar contas.");
  }

  const account = dataset.accounts.find((a) => a.id === input.accountId);
  if (!account) throw new Error("Conta não encontrada.");
  if (account.visibility === "private" && account.ownerUserId !== ctx.userId) {
    throw new Error("AUTH_FORBIDDEN");
  }

  if (account.isArchived) throw new Error("Reative a conta antes de conciliá-la.");
  account.reconciledBalanceCents = parseBrlToCents(input.bankBalanceInput);
  account.reconciledAt = new Date().toISOString();
  saveLocalDataset(dataset);
  return { ok: true };
}

export function createCreditCardService(input: {
  name: string;
  last4?: string;
  limitInput: string;
  closingDay: number;
  dueDay: number;
  defaultPaymentAccountId?: string;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN");
  }

  const cardId = crypto.randomUUID();
  const liabilityLedgerAccountId = crypto.randomUUID();
  const visibility = input.visibility ?? "shared";

  dataset.ledgerAccounts.push({
    id: liabilityLedgerAccountId,
    householdId: dataset.householdId,
    name: `Passivo Cartão ${input.name.trim()}`,
    accountType: "LIABILITY_CARD",
    visibility,
    ownerUserId: ctx.userId,
  });

  dataset.creditCards.push({
    id: cardId,
    householdId: dataset.householdId,
    name: input.name.trim(),
    last4: input.last4?.trim() || null,
    limitCents: parseBrlToCents(input.limitInput),
    closingDay: input.closingDay,
    dueDay: input.dueDay,
    liabilityLedgerAccountId,
    defaultPaymentAccountId: input.defaultPaymentAccountId || null,
    recognitionPolicy: "full_on_purchase",
    visibility,
    ownerUserId: ctx.userId,
    isArchived: false,
  });

  saveLocalDataset(dataset);
  return { cardId };
}

export function recordTransactionService(input: {
  idempotencyKey?: string;
  kind: TransactionKind;
  status?: "posted" | "planned";
  description: string;
  amountInput: string;
  purchaseDate: string;
  dueDate?: string;
  paymentMethod?: PaymentMethod;
  accountId?: string;
  destinationAccountId?: string;
  creditCardId?: string;
  categoryId?: string;
  installmentCount?: number;
  visibility?: Visibility;
  notes?: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: papel viewer não permite registrar movimentações.");
  }

  if (input.idempotencyKey) {
    const existing = dataset.transactions.find((t) => t.idempotencyKey === input.idempotencyKey);
    if (existing) {
      return { transactionId: existing.id, deduplicated: true };
    }
  }

  const amountCents = parseBrlToCents(input.amountInput);
  if (amountCents <= 0n) {
    throw new RangeError("O valor da movimentação deve ser maior que zero.");
  }

  for (const id of [input.accountId, input.destinationAccountId]) {
    if (id && dataset.accounts.some((a) => a.id === id && a.isArchived)) {
      throw new Error("Reative a conta antes de registrar movimentações.");
    }
  }

  const status = input.status ?? "posted";
  const visibility = input.visibility ?? "shared";
  const txId = crypto.randomUUID();
  const installmentCount = input.installmentCount ?? 1;

  let journalEntryId: string | null = null;

  if (status === "posted") {
    const originAccount = input.accountId ? dataset.accounts.find((a) => a.id === input.accountId) : undefined;
    const destAccount = input.destinationAccountId
      ? dataset.accounts.find((a) => a.id === input.destinationAccountId)
      : undefined;
    const card = input.creditCardId ? dataset.creditCards.find((c) => c.id === input.creditCardId) : undefined;

    const pair = resolveEventAccountPair(input.kind, {
      assetAccountId: originAccount?.ledgerAccountId,
      destinationAssetAccountId: destAccount?.ledgerAccountId,
      cardLiabilityAccountId: card?.liabilityLedgerAccountId,
      incomeNominalAccountId: "la-income-nominal",
      expenseNominalAccountId: "la-expense-nominal",
      equityOpeningAccountId: "la-equity-opening",
      debtLiabilityAccountId: "la-debt-nominal",
      reserveAccountId:
        input.kind === "reserve_contribution" ? destAccount?.ledgerAccountId : originAccount?.ledgerAccountId,
    });

    const je = buildDoubleEntry({
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      entryDate: input.purchaseDate,
      description: input.description.trim(),
      eventType: input.kind,
      postedBy: ctx.userId,
      visibility,
      ownerUserId: ctx.userId,
      idempotencyKey: input.idempotencyKey ?? null,
      amountCents,
      ...pair,
    });
    dataset.journalEntries.push(je);
    journalEntryId = je.id;

    if (input.kind === "card_purchase" && card) {
      const generated = generateCardInstallments({
        transactionId: txId,
        householdId: dataset.householdId,
        creditCard: card,
        purchaseDate: input.purchaseDate,
        totalCents: amountCents,
        installmentCount,
      });

      for (const inst of generated) {
        const statement =
          inst.installmentNumber === 1
            ? getOrCreateStatement(dataset, card, input.purchaseDate)
            : getOrCreateStatementForDueDate(dataset, card, inst.dueDate);
        inst.statementId = statement.id;
        statement.totalCents += inst.amountCents;
        dataset.installments.push(inst);
      }
    }
  }

  const tx: FinancialTransaction = {
    id: txId,
    householdId: dataset.householdId,
    idempotencyKey: input.idempotencyKey ?? null,
    kind: input.kind,
    status,
    description: input.description.trim(),
    amountCents,
    purchaseDate: input.purchaseDate,
    dueDate: input.dueDate ?? (status === "planned" ? input.purchaseDate : null),
    settledDate: status === "posted" ? input.purchaseDate : null,
    paymentMethod:
      input.paymentMethod ??
      (input.kind === "card_purchase" ? "credit_card" : input.kind === "transfer" ? "transfer" : "pix"),
    accountId: input.accountId ?? null,
    destinationAccountId: input.destinationAccountId ?? null,
    creditCardId: input.creditCardId ?? null,
    categoryId: input.categoryId ?? null,
    journalEntryId,
    installmentCount,
    notes: input.notes ?? null,
    dataStatus: "confirmed",
    visibility,
    ownerUserId: ctx.userId,
    createdBy: ctx.userId,
  };

  dataset.transactions.push(tx);
  saveLocalDataset(dataset);
  return { transactionId: txId, deduplicated: false };
}

export function payCardStatementService(input: {
  statementId: string;
  accountId: string;
  amountInput: string;
  paymentDate: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN");
  }

  const statement = dataset.statements.find((s) => s.id === input.statementId);
  if (!statement) throw new Error("Fatura não encontrada.");
  const card = dataset.creditCards.find((c) => c.id === statement.creditCardId);
  if (!card) throw new Error("Cartão não encontrado.");
  const account = dataset.accounts.find((a) => a.id === input.accountId);
  if (!account) throw new Error("Conta pagadora não encontrada.");
  if (account.isArchived) throw new Error("Reative a conta antes de registrar pagamentos.");

  const amountCents = parseBrlToCents(input.amountInput);
  const pair = resolveEventAccountPair("card_payment", {
    cardLiabilityAccountId: card.liabilityLedgerAccountId,
    assetAccountId: account.ledgerAccountId,
  });

  const je = buildDoubleEntry({
    id: crypto.randomUUID(),
    householdId: dataset.householdId,
    entryDate: input.paymentDate,
    description: `Pagamento fatura ${card.name} (${String(statement.cycleMonth).padStart(2, "0")}/${statement.cycleYear})`,
    eventType: "card_payment",
    postedBy: ctx.userId,
    visibility: statement.visibility,
    ownerUserId: statement.ownerUserId,
    amountCents,
    ...pair,
  });
  dataset.journalEntries.push(je);

  const paymentId = crypto.randomUUID();
  const applied = applyStatementPayment({
    statement,
    payment: {
      id: paymentId,
      statementId: statement.id,
      creditCardId: card.id,
      accountId: account.id,
      amountCents,
      paymentDate: input.paymentDate,
      journalEntryId: je.id,
    },
    asOfDate: getTodayIso(),
  });

  Object.assign(statement, applied.updatedStatement);
  dataset.statementPayments.push({
    id: paymentId,
    statementId: statement.id,
    creditCardId: card.id,
    accountId: account.id,
    amountCents,
    paymentDate: input.paymentDate,
    paymentKind: applied.paymentKind,
    journalEntryId: je.id,
  });

  dataset.transactions.push({
    id: crypto.randomUUID(),
    householdId: dataset.householdId,
    kind: "card_payment",
    status: "posted",
    description: `Pagamento fatura ${card.name}`,
    amountCents,
    purchaseDate: input.paymentDate,
    settledDate: input.paymentDate,
    paymentMethod: "transfer",
    accountId: account.id,
    creditCardId: card.id,
    journalEntryId: je.id,
    installmentCount: 1,
    dataStatus: "confirmed",
    visibility: statement.visibility,
    ownerUserId: statement.ownerUserId,
    createdBy: ctx.userId,
  });

  saveLocalDataset(dataset);
  return {
    paymentKind: applied.paymentKind,
    remainingBalanceCents: centsToJsonString(applied.remainingBalanceCents),
  };
}

export function reverseTransactionService(input: {
  transactionId: string;
  reason: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN");
  }
  if (!input.reason.trim()) {
    throw new Error("Motivo do estorno é obrigatório.");
  }

  const origTx = dataset.transactions.find((t) => t.id === input.transactionId);
  if (!origTx) throw new Error("Movimentação não encontrada.");
  if (origTx.status === "reversed") throw new Error("Movimentação já estornada.");
  if (origTx.visibility === "private" && origTx.ownerUserId !== ctx.userId) {
    throw new Error("AUTH_FORBIDDEN");
  }

  let reversalEntryId: string | null = null;
  if (origTx.journalEntryId) {
    const origEntry = dataset.journalEntries.find((e) => e.id === origTx.journalEntryId);
    if (origEntry && origEntry.status === "posted") {
      const { updatedOriginal, reversalEntry } = buildReversalEntry({
        original: origEntry,
        reversalId: crypto.randomUUID(),
        reversalDate: getTodayIso(),
        reason: input.reason,
        reversedBy: ctx.userId,
      });
      Object.assign(origEntry, updatedOriginal);
      dataset.journalEntries.push(reversalEntry);
      reversalEntryId = reversalEntry.id;
    }
  }

  origTx.status = "reversed";
  // Reverter parcelas vinculadas e deduzir faturas abertas
  for (const inst of dataset.installments) {
    if (inst.transactionId === origTx.id && inst.status !== "reversed") {
      inst.status = "reversed";
      if (inst.statementId) {
        const st = dataset.statements.find((s) => s.id === inst.statementId);
        if (st && st.totalCents >= inst.amountCents) {
          st.totalCents -= inst.amountCents;
        }
      }
    }
  }

  const refundTxId = crypto.randomUUID();
  dataset.transactions.push({
    id: refundTxId,
    householdId: dataset.householdId,
    kind: "refund",
    status: "posted",
    description: `Estorno: ${origTx.description}`,
    amountCents: origTx.amountCents,
    purchaseDate: getTodayIso(),
    settledDate: getTodayIso(),
    paymentMethod: origTx.paymentMethod,
    accountId: origTx.accountId ?? null,
    creditCardId: origTx.creditCardId ?? null,
    categoryId: origTx.categoryId ?? null,
    reversedTransactionId: origTx.id,
    journalEntryId: reversalEntryId,
    installmentCount: 1,
    notes: input.reason.trim(),
    dataStatus: "confirmed",
    visibility: origTx.visibility,
    ownerUserId: origTx.ownerUserId,
    createdBy: ctx.userId,
  });

  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: dataset.householdId,
    actorUserId: ctx.userId,
    action: "transaction.reverse",
    entityType: "transaction",
    entityId: origTx.id,
    reason: input.reason.trim(),
    createdAt: new Date().toISOString(),
  });

  saveLocalDataset(dataset);
  return { refundTxId };
}

export function createIncomeSourceService(input: {
  name: string;
  classification: IncomeClassification;
  predictability: IncomePredictability;
  expectedDay: number | null;
  defaultAmountInput?: string;
  dataStatus: DataStatus;
  accountId?: string;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const id = crypto.randomUUID();
  dataset.incomeSources.push({
    id,
    householdId: dataset.householdId,
    name: input.name.trim(),
    classification: input.classification,
    predictability: input.predictability,
    expectedDay: input.expectedDay,
    defaultAmountCents: input.defaultAmountInput ? parseBrlToCents(input.defaultAmountInput) : null,
    accountId: input.accountId || null,
    dataStatus: input.dataStatus,
    visibility: input.visibility ?? "shared",
    ownerUserId: ctx.userId,
    isActive: true,
  });
  saveLocalDataset(dataset);
  return { id };
}

export function saveOnboardingService(input: {
  householdName?: string;
  stage: OnboardingState["stage"];
  essentialMonthlyEstimateInput?: string | null;
  essentialDataStatus?: DataStatus;
  desiredStandardMonthlyInput?: string | null;
  hasConfirmedNoDebts?: boolean;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  if (input.householdName && input.householdName.trim()) {
    dataset.householdName = input.householdName.trim();
  }
  dataset.onboarding.stage = input.stage;
  if (input.essentialDataStatus) {
    dataset.onboarding.essentialDataStatus = input.essentialDataStatus;
  }
  if (input.essentialMonthlyEstimateInput !== undefined) {
    dataset.onboarding.essentialMonthlyEstimateCents = input.essentialMonthlyEstimateInput
      ? parseBrlToCents(input.essentialMonthlyEstimateInput)
      : null;
  }
  if (input.desiredStandardMonthlyInput !== undefined) {
    dataset.onboarding.desiredStandardMonthlyCents = input.desiredStandardMonthlyInput
      ? parseBrlToCents(input.desiredStandardMonthlyInput)
      : null;
  }
  if (input.hasConfirmedNoDebts !== undefined) {
    dataset.onboarding.hasConfirmedNoDebts = input.hasConfirmedNoDebts;
  }

  saveLocalDataset(dataset);
  return { ok: true };
}

export function addHouseholdMemberService(input: {
  displayName: string;
  role: HouseholdRole;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canManageHouseholdRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: apenas owner ou partner podem convidar integrantes.");
  }

  const memberId = crypto.randomUUID();
  const userId = dataset.members.length === 1 ? LOCAL_PARTNER_ID : crypto.randomUUID();
  dataset.members.push({
    id: memberId,
    householdId: dataset.householdId,
    userId,
    displayName: input.displayName.trim(),
    role: input.role,
    status: "active",
  });
  saveLocalDataset(dataset);
  return { memberId };
}

export function updateHouseholdMemberRoleService(input: {
  memberId: string;
  role: "partner" | "member" | "viewer";
  status: "active" | "revoked";
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canManageHouseholdRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: somente owner ou partner pode gerenciar integrantes.");
  }

  const target = dataset.members.find(
    (m) => m.householdId === dataset.householdId && m.id === input.memberId,
  );
  if (!target) {
    throw new Error("MEMBER_NOT_FOUND");
  }
  if (target.role === "owner") {
    throw new Error("AUTH_FORBIDDEN: não é permitido alterar ou revogar o titular.");
  }
  if (target.userId === ctx.userId && input.status === "revoked") {
    throw new Error("AUTH_FORBIDDEN: não é permitido revogar o próprio acesso.");
  }

  target.role = input.role;
  target.status = input.status;
  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: dataset.householdId,
    actorUserId: ctx.userId,
    action: "household.member_updated",
    entityType: "household_member",
    entityId: target.id,
    createdAt: new Date().toISOString(),
  });
  saveLocalDataset(dataset);
  return { ok: true, memberId: target.id, role: target.role, status: target.status };
}

export function updatePrivacySettingsService(input: {
  aiConsentEnabled: boolean;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");
  dataset.aiConsentEnabled = input.aiConsentEnabled;
  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: dataset.householdId,
    actorUserId: ctx.userId,
    action: "privacy.ai_consent_updated",
    entityType: "profile",
    entityId: ctx.userId,
    createdAt: new Date().toISOString(),
  });
  saveLocalDataset(dataset);
  return { aiConsentEnabled: dataset.aiConsentEnabled };
}

export function loadDemoScenarioService(options?: { explicitUserConfirmation?: boolean }) {
  const dataset = resetLocalDataset(options);
  dataset.isDemoData = true;
  dataset.householdName = "Família Silva (Demonstração)";
  dataset.onboarding.stage = "completed";
  dataset.onboarding.essentialMonthlyEstimateCents = 420000n;
  dataset.onboarding.essentialDataStatus = "confirmed";
  saveLocalDataset(dataset);

  // Conta corrente e conta de reserva
  const { accountId: checkingId } = createAccountService({
    name: "Conta Principal",
    accountKind: "checking",
    initialBalanceInput: "3200,00",
  });
  createAccountService({
    name: "Reserva de Emergência",
    accountKind: "reserve",
    initialBalanceInput: "5000,00",
  });

  // Cartão
  const { cardId } = createCreditCardService({
    name: "Cartão VITA",
    last4: "4242",
    limitInput: "4500,00",
    closingDay: 10,
    dueDay: 20,
    defaultPaymentAccountId: checkingId,
  });

  // Fonte de renda
  createIncomeSourceService({
    name: "Salário Mensal",
    classification: "fixed",
    predictability: "high",
    expectedDay: 15,
    defaultAmountInput: "7500,00",
    dataStatus: "confirmed",
    accountId: checkingId,
  });

  const today = getTodayIso();
  recordTransactionService({
    kind: "expense",
    status: "posted",
    description: "Supermercado Central",
    amountInput: "485,90",
    purchaseDate: today,
    accountId: checkingId,
    categoryId: "cat-supermercado",
  });
  recordTransactionService({
    kind: "card_purchase",
    status: "posted",
    description: "Eletrodoméstico Cozinha",
    amountInput: "900,00",
    purchaseDate: today,
    creditCardId: cardId,
    categoryId: "cat-manutencao",
    installmentCount: 3,
  });
  recordTransactionService({
    kind: "expense",
    status: "planned",
    description: "Aluguel Mensal",
    amountInput: "2100,00",
    purchaseDate: today,
    dueDate: today.slice(0, 8) + "25",
    accountId: checkingId,
    categoryId: "cat-moradia",
  });

  return { ok: true, label: formatBrl(320000n) };
}

export function resetToEmptyWorkspaceService(options?: { explicitUserConfirmation?: boolean }) {
  resetLocalDataset(options);
  return { ok: true };
}

export function exportAuthorizedDatasetJson(sessionUserId?: string | null): string {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, sessionUserId);
  const safePayload = {
    exportedAt: new Date().toISOString(),
    householdName: dataset.householdName,
    isDemoData: dataset.isDemoData,
    accounts: filterAuthorizedRecords(ctx, dataset.accounts).map((a) => ({
      ...a,
      reconciledBalanceCents: centsToJsonString(a.reconciledBalanceCents),
      overdraftLimitCents: centsToJsonString(a.overdraftLimitCents),
    })),
    transactions: filterAuthorizedRecords(ctx, dataset.transactions).map((t) => ({
      ...t,
      amountCents: centsToJsonString(t.amountCents),
    })),
    creditCards: filterAuthorizedRecords(ctx, dataset.creditCards).map((c) => ({
      ...c,
      limitCents: centsToJsonString(c.limitCents),
    })),
  };
  return JSON.stringify(safePayload, null, 2);
}

export function suggestCategoryForDescription(
  description: string,
  sessionUserId?: string | null,
): string | null {
  const normalized = description.trim().toLowerCase();
  if (!normalized) return null;

  const dataset = loadLocalDataset();
  let authorizedTxs = dataset.transactions;
  let authorizedMappings = dataset.merchantCategoryMappings;
  if (sessionUserId) {
    try {
      const ctx = resolveDatasetSecurityContext(dataset, sessionUserId);
      authorizedTxs = filterAuthorizedRecords(ctx, dataset.transactions);
      authorizedMappings = filterAuthorizedRecords(ctx, dataset.merchantCategoryMappings);
    } catch {
      authorizedTxs = dataset.transactions.filter((t) => t.visibility === "shared");
      authorizedMappings = dataset.merchantCategoryMappings.filter((m) => m.visibility === "shared");
    }
  } else {
    authorizedTxs = dataset.transactions.filter((t) => t.visibility === "shared");
    authorizedMappings = dataset.merchantCategoryMappings.filter((m) => m.visibility === "shared");
  }

  const adaptive = suggestAdaptiveCategory({
    description,
    categories: dataset.categories,
    mappings: authorizedMappings,
    history: authorizedTxs,
  });
  if (adaptive.categoryId) return adaptive.categoryId;

  const match = authorizedTxs.find(
    (t) => t.categoryId && t.description.toLowerCase().includes(normalized),
  );
  if (match?.categoryId) return match.categoryId;

  const heuristics: Array<[RegExp, string]> = [
    [/mercado|supermercado|atacad|hortifruti/, "cat-supermercado"],
    [/ifood|restaurante|lanch|pizza|padaria|café/, "cat-restaurantes"],
    [/uber|99|ônibus|metrô|pedágio/, "cat-transporte"],
    [/posto|gasolina|etanol|diesel|combust/, "cat-combustivel"],
    [/aluguel|condomínio|iptu/, "cat-moradia"],
    [/energia|luz|água|internet|vivo|claro|tim/, "cat-utilidades"],
    [/farmácia|médico|consulta|exame|plano de saúde/, "cat-saude"],
    [/netflix|spotify|amazon|assinatura/, "cat-assinaturas"],
  ];

  for (const [rx, catId] of heuristics) {
    if (rx.test(normalized)) return catId;
  }
  return null;
}

export function parseCentsStrict(v: string | number | bigint): Cents {
  return toCents(v);
}
