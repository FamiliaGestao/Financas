import crypto from "node:crypto";
import { assertReserveAllocationAvailable } from "@/domain/invariants";
import { centsToJsonString, divideAndRound, parseBrlToCents, sumCents, type Cents } from "@/domain/money";
import type {
  AssetType,
  Budget,
  BudgetPeriodType,
  DataStatus,
  DebtType,
  PaymentMethod,
  ScenarioType,
  ValuationMethod,
  Visibility,
} from "@/domain/types";
import { evaluateBudget, generateAdaptiveBudgetProposal } from "@/engines/bie/budget";
import { computeCashFlowForecast, type ForecastHorizonDays, type ForecastScenario } from "@/engines/cffe/cash-flow";
import { computeCostOfLiving } from "@/engines/cle/cost-of-living";
import { buildMonthlyClosureSnapshot, reopenMonthlyClosure } from "@/engines/closure/monthly-closure";
import { evaluateDebts } from "@/engines/dme/debt";
import { buildDoubleEntry, computeLedgerBalances, resolveEventAccountPair } from "@/engines/fce/ledger";
import { computeThreeFinancialViews } from "@/engines/fce/reconciliation";
import { evaluateGoals } from "@/engines/gpe/goals";
import { previewCsvImport, type CsvColumnMapping } from "@/engines/importer/csv-import";
import { evaluatePurchaseDecision } from "@/engines/purchase/purchase-eval";
import { computeReverseFinancialPlan } from "@/engines/rfpe/reverse-plan";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";
import { runWhatIfSimulation } from "@/engines/simulator/what-if";
import { computeWealthEvolution } from "@/engines/wee/wealth";
import { loadLocalDataset, saveLocalDataset } from "@/repositories/local-store";
import { canWriteRole, filterAuthorizedRecords } from "@/security/auth";
import {
  getMonthBounds,
  getTodayIso,
  resolveDatasetSecurityContext,
  suggestCategoryForDescription,
} from "./financial-service";

function buildPlanningContext(sessionUserId?: string | null, todayOverride?: string) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, sessionUserId);
  const today = todayOverride ?? getTodayIso();
  const { start: monthStart, end: monthEnd } = getMonthBounds(today);

  const visibleAccounts = filterAuthorizedRecords(ctx, dataset.accounts);
  const visibleEntries = filterAuthorizedRecords(ctx, dataset.journalEntries);
  const visibleTransactions = filterAuthorizedRecords(ctx, dataset.transactions);
  const visibleStatements = filterAuthorizedRecords(ctx, dataset.statements);
  const visibleReserves = filterAuthorizedRecords(ctx, dataset.reserves);
  const visibleGoals = filterAuthorizedRecords(ctx, dataset.goals);
  const visibleIncomeSources = filterAuthorizedRecords(ctx, dataset.incomeSources);
  const visibleRecurrences = filterAuthorizedRecords(ctx, dataset.recurrences);
  const visibleBudgets = filterAuthorizedRecords(ctx, dataset.budgets);
  const visibleSeasonal = filterAuthorizedRecords(ctx, dataset.seasonalEvents);
  const visibleDebts = filterAuthorizedRecords(ctx, dataset.debts);
  const visibleAssets = filterAuthorizedRecords(ctx, dataset.assets);
  const visibleClosures = filterAuthorizedRecords(ctx, dataset.monthlyClosures);

  const ledgerBalances = computeLedgerBalances(dataset.ledgerAccounts, visibleEntries);
  const accountsWithBalances: AccountWithBalance[] = visibleAccounts.map((acc) => ({
    ...acc,
    calculatedBalanceCents: ledgerBalances.data.rawAccountSums[acc.ledgerAccountId] ?? 0n,
  }));

  return {
    dataset,
    ctx,
    today,
    monthStart,
    monthEnd,
    visibleAccounts,
    accountsWithBalances,
    visibleTransactions,
    visibleStatements,
    visibleReserves,
    visibleGoals,
    visibleIncomeSources,
    visibleRecurrences,
    visibleBudgets,
    visibleSeasonal,
    visibleDebts,
    visibleAssets,
    visibleClosures,
  };
}

export function getPlanningOverview(params: {
  todayOverride?: string;
  horizonDays?: ForecastHorizonDays;
  scenario?: ForecastScenario;
  sessionUserId?: string | null;
} = {}) {
  const state = buildPlanningContext(params.sessionUserId, params.todayOverride);
  const [curYear, curMonth] = state.today.split("-").map(Number);

  const activeBudget =
    state.visibleBudgets
      .filter((b) => b.periodType === "monthly" && b.periodYear === curYear && b.periodMonth === curMonth)
      .sort((a, b) => (a.status === "approved" && b.status !== "approved" ? -1 : b.version - a.version))[0] ?? null;

  const approvedBudget =
    state.visibleBudgets
      .filter((b) => b.status === "approved" && b.periodType === "monthly" && b.periodYear === curYear && b.periodMonth === curMonth)
      .sort((a, b) => b.version - a.version)[0] ?? null;

  const budgetReport = evaluateBudget({
    today: state.today,
    periodStart: state.monthStart,
    periodEnd: state.monthEnd,
    budget: activeBudget,
    categories: state.dataset.categories,
    transactions: state.visibleTransactions,
    installments: state.dataset.installments,
    recurrences: state.visibleRecurrences,
    seasonalEvents: state.visibleSeasonal,
  });

  const sts = computeSafeToSpend({
    today: state.today,
    accounts: state.accountsWithBalances,
    reserves: state.visibleReserves,
    goals: state.visibleGoals,
    statements: state.visibleStatements,
    transactions: state.visibleTransactions,
    incomeSources: state.visibleIncomeSources,
    recurrences: state.visibleRecurrences,
    debts: state.visibleDebts,
    safetyMarginCents: approvedBudget?.safetyMarginCents ?? 0n,
    approvedBudgetSlackCents: budgetReport.data.approvedBudgetSlackCents,
  });

  const horizonDays: ForecastHorizonDays = params.horizonDays ?? 30;
  const scenario: ForecastScenario = params.scenario ?? "realistic";
  const cffe = computeCashFlowForecast({
    today: state.today,
    horizonDays,
    scenario,
    accounts: state.accountsWithBalances,
    statements: state.visibleStatements,
    installments: state.dataset.installments,
    transactions: state.visibleTransactions,
    incomeSources: state.visibleIncomeSources,
    recurrences: state.visibleRecurrences,
    debts: state.visibleDebts,
    goals: state.visibleGoals,
    seasonalEvents: state.visibleSeasonal,
  });

  const debtsReport = evaluateDebts({ debts: state.visibleDebts });
  const threeViews = computeThreeFinancialViews({
    monthStart: state.monthStart,
    monthEnd: state.monthEnd,
    transactions: state.visibleTransactions,
    installments: state.dataset.installments,
    recurrences: state.visibleRecurrences,
  });

  const monthlyIncomeCents =
    threeViews.data.v2MonthlyCommitments.expectedIncomeCents > 0n
      ? threeViews.data.v2MonthlyCommitments.expectedIncomeCents
      : sumCents(state.visibleIncomeSources.map((s) => s.defaultAmountCents ?? 0n));

  const cle = computeCostOfLiving({
    transactions: state.visibleTransactions,
    categories: state.dataset.categories,
    assets: state.visibleAssets,
    monthlyIncomeCents,
    desiredStandardMonthlyCents: state.dataset.onboarding.desiredStandardMonthlyCents,
    onboardingEssentialEstimateCents: state.dataset.onboarding.essentialMonthlyEstimateCents,
    onboardingEssentialStatus: state.dataset.onboarding.essentialDataStatus,
    plannedProjectsMonthlyCents: sumCents(
      state.visibleGoals.filter((g) => g.status === "active").map((g) => g.plannedMonthlyContributionCents ?? 0n),
    ),
  });

  const wee = computeWealthEvolution({
    accounts: state.accountsWithBalances,
    reserves: state.visibleReserves,
    assets: state.visibleAssets,
    debts: state.visibleDebts,
    statements: state.visibleStatements,
    periodTransactions: state.visibleTransactions,
  });

  const monthlySavingsCapacityCents =
    monthlyIncomeCents > cle.data.currentStandardMonthlyCostCents
      ? monthlyIncomeCents - cle.data.currentStandardMonthlyCostCents
      : 0n;

  const gpe = evaluateGoals({
    today: state.today,
    goals: state.visibleGoals,
    reserves: state.visibleReserves,
    availableMonthlySavingsCapacityCents: monthlySavingsCapacityCents,
  });

  return {
    today: state.today,
    householdName: state.dataset.householdName,
    isDemoData: state.dataset.isDemoData,
    categories: state.dataset.categories,
    accounts: state.accountsWithBalances.filter((a) => !a.isArchived).map((a) => ({
      id: a.id,
      name: a.name,
      calculatedBalanceCents: centsToJsonString(a.calculatedBalanceCents),
      reconciliationDiffCents: centsToJsonString(a.calculatedBalanceCents - a.reconciledBalanceCents),
    })),
    creditCards: state.dataset.creditCards.map((c) => ({
      id: c.id,
      name: c.name,
      limitCents: centsToJsonString(c.limitCents),
    })),
    safeToSpend: {
      status: sts.data.status,
      untilNextIncomeCents: centsToJsonString(sts.data.untilNextIncome.safeToSpendCents),
      untilEndOfMonthCents: centsToJsonString(sts.data.untilEndOfMonth.safeToSpendCents),
      budgetSlackCents:
        sts.data.untilEndOfMonth.budgetSlackCents !== null
          ? centsToJsonString(sts.data.untilEndOfMonth.budgetSlackCents)
          : null,
      cashSlackCents: centsToJsonString(sts.data.untilEndOfMonth.cashSlackCents),
    },
    budget: {
      meta: budgetReport.meta,
      allBudgets: state.visibleBudgets.map((b) => ({
        ...b,
        plannedIncomeCents: centsToJsonString(b.plannedIncomeCents),
        safetyMarginCents: centsToJsonString(b.safetyMarginCents),
        categories: b.categories.map((c) => ({ ...c, plannedCents: centsToJsonString(c.plannedCents) })),
      })),
      evaluation: {
        ...budgetReport.data,
        plannedIncomeCents: centsToJsonString(budgetReport.data.plannedIncomeCents),
        totalPlannedExpensesCents: centsToJsonString(budgetReport.data.totalPlannedExpensesCents),
        seasonalProvisionTotalCents: centsToJsonString(budgetReport.data.seasonalProvisionTotalCents),
        totalRealizedExpensesCents: centsToJsonString(budgetReport.data.totalRealizedExpensesCents),
        totalCommittedFutureCents: centsToJsonString(budgetReport.data.totalCommittedFutureCents),
        totalProjectedEndCents: centsToJsonString(budgetReport.data.totalProjectedEndCents),
        plannedSurplusOrDeficitCents: centsToJsonString(budgetReport.data.plannedSurplusOrDeficitCents),
        approvedBudgetSlackCents:
          budgetReport.data.approvedBudgetSlackCents !== null
            ? centsToJsonString(budgetReport.data.approvedBudgetSlackCents)
            : null,
        envelopes: budgetReport.data.envelopes.map((e) => ({
          ...e,
          plannedCents: centsToJsonString(e.plannedCents),
          realizedCents: centsToJsonString(e.realizedCents),
          committedCents: centsToJsonString(e.committedCents),
          remainingCents: centsToJsonString(e.remainingCents),
          overspentCents: centsToJsonString(e.overspentCents),
          projectedEndCents: centsToJsonString(e.projectedEndCents),
        })),
      },
      seasonalEvents: state.visibleSeasonal.map((s) => ({
        ...s,
        expectedAmountCents: centsToJsonString(s.expectedAmountCents),
        monthlyProvisionCents: centsToJsonString(s.monthlyProvisionCents),
      })),
    },
    cashFlowForecast: {
      meta: cffe.meta,
      ...cffe.data,
      startingBalanceCents: centsToJsonString(cffe.data.startingBalanceCents),
      projectedEndBalanceCents: centsToJsonString(cffe.data.projectedEndBalanceCents),
      minProjectedBalanceCents: centsToJsonString(cffe.data.minProjectedBalanceCents),
      totalProjectedInflowsCents: centsToJsonString(cffe.data.totalProjectedInflowsCents),
      totalProjectedOutflowsCents: centsToJsonString(cffe.data.totalProjectedOutflowsCents),
      timeline: cffe.data.timeline.map((p) => ({
        ...p,
        inflowsCents: centsToJsonString(p.inflowsCents),
        outflowsCents: centsToJsonString(p.outflowsCents),
        closingBalanceCents: centsToJsonString(p.closingBalanceCents),
      })),
    },
    debts: {
      meta: debtsReport.meta,
      items: state.visibleDebts.map((d) => ({
        ...d,
        originalAmountCents: d.originalAmountCents !== null ? centsToJsonString(d.originalAmountCents) : null,
        currentBalanceCents: centsToJsonString(d.currentBalanceCents),
        installmentAmountCents: d.installmentAmountCents !== null ? centsToJsonString(d.installmentAmountCents) : null,
        informedPayoffCents: d.informedPayoffCents !== null ? centsToJsonString(d.informedPayoffCents) : null,
      })),
      report: {
        totalDebtBalanceCents: centsToJsonString(debtsReport.data.totalDebtBalanceCents),
        totalMonthlyInstallmentsCents: centsToJsonString(debtsReport.data.totalMonthlyInstallmentsCents),
        recommendedStrategyNote: debtsReport.data.recommendedStrategyNote,
        avalanche: {
          ...debtsReport.data.avalanche,
          monthlyExtraPaymentCents: centsToJsonString(debtsReport.data.avalanche.monthlyExtraPaymentCents),
          totalInterestPaidCents: centsToJsonString(debtsReport.data.avalanche.totalInterestPaidCents),
          interestSavedVsBaselineCents: centsToJsonString(debtsReport.data.avalanche.interestSavedVsBaselineCents),
        },
        snowball: {
          ...debtsReport.data.snowball,
          monthlyExtraPaymentCents: centsToJsonString(debtsReport.data.snowball.monthlyExtraPaymentCents),
          totalInterestPaidCents: centsToJsonString(debtsReport.data.snowball.totalInterestPaidCents),
          interestSavedVsBaselineCents: centsToJsonString(debtsReport.data.snowball.interestSavedVsBaselineCents),
        },
      },
    },
    costOfLiving: {
      meta: cle.meta,
      ...cle.data,
      minimumMonthlyCostCents: centsToJsonString(cle.data.minimumMonthlyCostCents),
      balancedMonthlyCostCents: centsToJsonString(cle.data.balancedMonthlyCostCents),
      currentStandardMonthlyCostCents: centsToJsonString(cle.data.currentStandardMonthlyCostCents),
      fixedEssentialCostCents: centsToJsonString(cle.data.fixedEssentialCostCents),
      adjustableAndVariableCostCents: centsToJsonString(cle.data.adjustableAndVariableCostCents),
      extraordinaryCostCents: centsToJsonString(cle.data.extraordinaryCostCents),
      assetMaintenanceMonthlyCents: centsToJsonString(cle.data.assetMaintenanceMonthlyCents),
      vehicleMaintenanceMonthlyCents: centsToJsonString(cle.data.vehicleMaintenanceMonthlyCents),
      currentMonthlyIncomeCents: centsToJsonString(cle.data.currentMonthlyIncomeCents),
      requiredIncomeForCurrentStandardCents: centsToJsonString(cle.data.requiredIncomeForCurrentStandardCents),
      requiredIncomeForDesiredStandardCents: centsToJsonString(cle.data.requiredIncomeForDesiredStandardCents),
      requiredIncomeWithProjectsCents: centsToJsonString(cle.data.requiredIncomeWithProjectsCents),
      reorganizationPotentialCents: centsToJsonString(cle.data.reorganizationPotentialCents),
    },
    goals: {
      meta: gpe.meta,
      reserves: state.visibleReserves.map((r) => ({
        ...r,
        balanceCents: centsToJsonString(r.balanceCents),
        allocatedCents: centsToJsonString(r.allocatedCents),
        availableCents: centsToJsonString(r.balanceCents - r.allocatedCents),
      })),
      report: {
        totalReservesCents: centsToJsonString(gpe.data.totalReservesCents),
        totalAllocatedReservesCents: centsToJsonString(gpe.data.totalAllocatedReservesCents),
        unallocatedReservesCents: centsToJsonString(gpe.data.unallocatedReservesCents),
        totalPlannedMonthlyContributionsCents: centsToJsonString(
          gpe.data.totalPlannedMonthlyContributionsCents,
        ),
        availableMonthlySavingsCapacityCents: centsToJsonString(
          gpe.data.availableMonthlySavingsCapacityCents,
        ),
        capacityConflict: gpe.data.capacityConflict,
        goals: gpe.data.goals.map((g) => ({
          ...g,
          targetCents: centsToJsonString(g.targetCents),
          accumulatedCents: centsToJsonString(g.accumulatedCents),
          remainingCents: centsToJsonString(g.remainingCents),
          plannedMonthlyContributionCents: centsToJsonString(g.plannedMonthlyContributionCents),
          requiredMonthlyContributionCents:
            g.requiredMonthlyContributionCents !== null
              ? centsToJsonString(g.requiredMonthlyContributionCents)
              : null,
        })),
      },
    },
    wealth: {
      meta: wee.meta,
      assets: state.visibleAssets.map((a) => ({
        ...a,
        currentValuationCents: centsToJsonString(a.currentValuationCents),
        monthlyMaintenanceCents: centsToJsonString(a.monthlyMaintenanceCents),
      })),
      report: {
        liquidAssetsCents: centsToJsonString(wee.data.liquidAssetsCents),
        reserveAssetsCents: centsToJsonString(wee.data.reserveAssetsCents),
        nonFinancialAssetsCents: centsToJsonString(wee.data.nonFinancialAssetsCents),
        totalAssetsCents: centsToJsonString(wee.data.totalAssetsCents),
        cardLiabilitiesCents: centsToJsonString(wee.data.cardLiabilitiesCents),
        debtLiabilitiesCents: centsToJsonString(wee.data.debtLiabilitiesCents),
        totalLiabilitiesCents: centsToJsonString(wee.data.totalLiabilitiesCents),
        netWorthCents: centsToJsonString(wee.data.netWorthCents),
        estimatedIlliquidShareCents: centsToJsonString(wee.data.estimatedIlliquidShareCents),
        coverageRatio: wee.data.coverageRatio,
        periodBreakdown: {
          newSavingsFromIncomeMinusConsumptionCents: centsToJsonString(
            wee.data.periodBreakdown.newSavingsFromIncomeMinusConsumptionCents,
          ),
          debtAmortizationCents: centsToJsonString(wee.data.periodBreakdown.debtAmortizationCents),
          assetRevaluationCents: centsToJsonString(wee.data.periodBreakdown.assetRevaluationCents),
          realizedInvestmentReturnsCents: centsToJsonString(
            wee.data.periodBreakdown.realizedInvestmentReturnsCents,
          ),
          internalTransfersNeutralCents: centsToJsonString(
            wee.data.periodBreakdown.internalTransfersNeutralCents,
          ),
        },
      },
    },
    savedScenarios: filterAuthorizedRecords(state.ctx, state.dataset.simulationScenarios),
    purchaseEvaluations: filterAuthorizedRecords(state.ctx, state.dataset.purchaseEvaluations).map((p) => ({
      ...p,
      amountCents: centsToJsonString(p.amountCents),
    })),
    closures: state.visibleClosures.map((c) => ({
      ...c,
      reconciliationDiffCents: centsToJsonString(c.reconciliationDiffCents),
    })),
  };
}

export function createOrUpdateBudgetService(input: {
  name: string;
  periodType: BudgetPeriodType;
  periodYear: number;
  periodMonth: number | null;
  plannedIncomeInput: string;
  safetyMarginInput?: string;
  approveImmediately?: boolean;
  envelopes: Array<{
    categoryId: string;
    envelopeName: string;
    plannedInput: string;
    isSeasonalProvision?: boolean;
    isContinuous?: boolean;
  }>;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const existingSamePeriod = dataset.budgets.filter(
    (b) =>
      b.periodType === input.periodType &&
      b.periodYear === input.periodYear &&
      b.periodMonth === input.periodMonth,
  );
  const nextVersion = existingSamePeriod.reduce((max, b) => Math.max(max, b.version), 0) + 1;

  if (input.approveImmediately) {
    for (const prev of existingSamePeriod) {
      if (prev.status === "approved") prev.status = "superseded";
    }
  }

  const budgetId = crypto.randomUUID();
  const now = new Date().toISOString();
  const budget: Budget = {
    id: budgetId,
    householdId: dataset.householdId,
    name: input.name.trim(),
    periodType: input.periodType,
    periodYear: input.periodYear,
    periodMonth: input.periodMonth,
    version: nextVersion,
    status: input.approveImmediately ? "approved" : "draft",
    plannedIncomeCents: parseBrlToCents(input.plannedIncomeInput),
    safetyMarginCents: input.safetyMarginInput ? parseBrlToCents(input.safetyMarginInput) : 0n,
    categories: input.envelopes.map((e) => ({
      id: crypto.randomUUID(),
      categoryId: e.categoryId,
      envelopeName: e.envelopeName.trim(),
      plannedCents: parseBrlToCents(e.plannedInput),
      isSeasonalProvision: Boolean(e.isSeasonalProvision),
      isContinuous: e.isContinuous ?? true,
    })),
    approvedBy: input.approveImmediately ? ctx.userId : null,
    approvedAt: input.approveImmediately ? now : null,
    visibility: input.visibility ?? "shared",
    ownerUserId: ctx.userId,
    createdBy: ctx.userId,
    createdAt: now,
  };

  dataset.budgets.push(budget);
  saveLocalDataset(dataset);
  return { budgetId, version: nextVersion, status: budget.status };
}

export function approveBudgetVersionService(input: { budgetId: string; sessionUserId?: string | null }) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const target = dataset.budgets.find((b) => b.id === input.budgetId);
  if (!target) throw new Error("Orçamento não encontrado.");
  for (const b of dataset.budgets) {
    if (
      b.id !== target.id &&
      b.periodType === target.periodType &&
      b.periodYear === target.periodYear &&
      b.periodMonth === target.periodMonth &&
      b.status === "approved"
    ) {
      b.status = "superseded";
    }
  }
  target.status = "approved";
  target.approvedBy = ctx.userId;
  target.approvedAt = new Date().toISOString();
  saveLocalDataset(dataset);
  return { ok: true };
}

export function addSeasonalEventService(input: {
  name: string;
  categoryId?: string;
  expectedMonth: number;
  expectedAmountInput: string;
  recurrenceKind?: "annual" | "one_time";
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const expectedAmountCents = parseBrlToCents(input.expectedAmountInput);
  const monthlyProvisionCents = divideAndRound(expectedAmountCents, 12n, "HALF_UP");
  const id = crypto.randomUUID();

  dataset.seasonalEvents.push({
    id,
    householdId: dataset.householdId,
    name: input.name.trim(),
    categoryId: input.categoryId || null,
    expectedMonth: input.expectedMonth,
    expectedAmountCents,
    monthlyProvisionCents,
    recurrenceKind: input.recurrenceKind ?? "annual",
    visibility: input.visibility ?? "shared",
    ownerUserId: ctx.userId,
    isActive: true,
  });
  saveLocalDataset(dataset);
  return { id, monthlyProvisionCents: centsToJsonString(monthlyProvisionCents) };
}

export function proposeAdaptiveBudgetService(input: {
  expectedMonthlyIncomeInput: string;
  sessionUserId?: string | null;
}) {
  const state = buildPlanningContext(input.sessionUserId);
  const incomeCents = parseBrlToCents(input.expectedMonthlyIncomeInput);
  const histByCat: Record<string, Cents> = {};
  for (const t of state.visibleTransactions) {
    if (t.status === "posted" && (t.kind === "expense" || t.kind === "card_purchase")) {
      const cat = t.categoryId ?? "cat-outros";
      histByCat[cat] = (histByCat[cat] ?? 0n) + t.amountCents;
    }
  }
  const proposal = generateAdaptiveBudgetProposal({
    expectedMonthlyIncomeCents: incomeCents,
    categories: state.dataset.categories,
    historicalMonthlyAverageByCat: histByCat,
    seasonalEvents: state.visibleSeasonal,
  });
  return {
    plannedIncomeCents: centsToJsonString(proposal.plannedIncomeCents),
    safetyMarginCents: centsToJsonString(proposal.safetyMarginCents),
    hasStructuralDeficit: proposal.hasStructuralDeficit,
    suggestedEnvelopes: proposal.suggestedEnvelopes.map((e) => ({
      ...e,
      plannedCents: centsToJsonString(e.plannedCents),
    })),
  };
}

export function createDebtService(input: {
  creditor: string;
  debtType: DebtType;
  currentBalanceInput: string;
  originalAmountInput?: string;
  monthlyInterestPercent?: number | null;
  totalInstallments?: number | null;
  remainingInstallments?: number | null;
  installmentAmountInput?: string;
  dueDay?: number | null;
  informedPayoffInput?: string;
  dataStatus?: DataStatus;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const id = crypto.randomUUID();
  dataset.debts.push({
    id,
    householdId: dataset.householdId,
    creditor: input.creditor.trim(),
    debtType: input.debtType,
    originalAmountCents: input.originalAmountInput ? parseBrlToCents(input.originalAmountInput) : null,
    currentBalanceCents: parseBrlToCents(input.currentBalanceInput),
    monthlyInterestRateBps:
      input.monthlyInterestPercent !== null && input.monthlyInterestPercent !== undefined
        ? Math.round(input.monthlyInterestPercent * 100)
        : null,
    annualCetBps: null,
    totalInstallments: input.totalInstallments ?? null,
    remainingInstallments: input.remainingInstallments ?? null,
    installmentAmountCents: input.installmentAmountInput ? parseBrlToCents(input.installmentAmountInput) : null,
    dueDay: input.dueDay ?? null,
    informedPayoffCents: input.informedPayoffInput ? parseBrlToCents(input.informedPayoffInput) : null,
    status: "active",
    dataStatus: input.dataStatus ?? "confirmed",
    visibility: input.visibility ?? "shared",
    ownerUserId: ctx.userId,
  });

  saveLocalDataset(dataset);
  return { id };
}

export function payDebtService(input: {
  debtId: string;
  accountId: string;
  principalInput: string;
  interestAndFeesInput?: string;
  paymentDate: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const debt = dataset.debts.find((d) => d.id === input.debtId);
  if (!debt) throw new Error("Dívida não encontrada.");
  const account = dataset.accounts.find((a) => a.id === input.accountId);
  if (!account) throw new Error("Conta pagadora não encontrada.");
  if (account.isArchived) throw new Error("Reative a conta antes de registrar pagamentos.");

  const principalCents = parseBrlToCents(input.principalInput);
  const interestCents = input.interestAndFeesInput ? parseBrlToCents(input.interestAndFeesInput) : 0n;

  let jeId: string | null = null;
  if (principalCents > 0n) {
    const pair = resolveEventAccountPair("debt_principal", {
      debtLiabilityAccountId: "la-debt-nominal",
      assetAccountId: account.ledgerAccountId,
    });
    const je = buildDoubleEntry({
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      entryDate: input.paymentDate,
      description: `Amortização principal — ${debt.creditor}`,
      eventType: "debt_principal",
      postedBy: ctx.userId,
      visibility: debt.visibility,
      ownerUserId: debt.ownerUserId,
      amountCents: principalCents,
      ...pair,
    });
    dataset.journalEntries.push(je);
    jeId = je.id;

    dataset.transactions.push({
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      kind: "debt_principal",
      status: "posted",
      description: `Amortização dívida: ${debt.creditor}`,
      amountCents: principalCents,
      purchaseDate: input.paymentDate,
      settledDate: input.paymentDate,
      paymentMethod: "transfer",
      accountId: account.id,
      categoryId: "cat-dividas",
      journalEntryId: je.id,
      installmentCount: 1,
      dataStatus: "confirmed",
      visibility: debt.visibility,
      ownerUserId: debt.ownerUserId,
      createdBy: ctx.userId,
    });

    debt.currentBalanceCents =
      debt.currentBalanceCents > principalCents ? debt.currentBalanceCents - principalCents : 0n;
    if (debt.remainingInstallments && debt.remainingInstallments > 0) {
      debt.remainingInstallments -= 1;
    }
    if (debt.currentBalanceCents === 0n) {
      debt.status = "paid_off";
    }
  }

  if (interestCents > 0n) {
    const pair = resolveEventAccountPair("fee_or_interest", {
      expenseNominalAccountId: "la-expense-nominal",
      assetAccountId: account.ledgerAccountId,
    });
    const jeInt = buildDoubleEntry({
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      entryDate: input.paymentDate,
      description: `Juros/Encargos — ${debt.creditor}`,
      eventType: "fee_or_interest",
      postedBy: ctx.userId,
      visibility: debt.visibility,
      ownerUserId: debt.ownerUserId,
      amountCents: interestCents,
      ...pair,
    });
    dataset.journalEntries.push(jeInt);

    dataset.transactions.push({
      id: crypto.randomUUID(),
      householdId: dataset.householdId,
      kind: "fee_or_interest",
      status: "posted",
      description: `Juros dívida: ${debt.creditor}`,
      amountCents: interestCents,
      purchaseDate: input.paymentDate,
      settledDate: input.paymentDate,
      paymentMethod: "transfer",
      accountId: account.id,
      categoryId: "cat-dividas",
      journalEntryId: jeInt.id,
      installmentCount: 1,
      dataStatus: "confirmed",
      visibility: debt.visibility,
      ownerUserId: debt.ownerUserId,
      createdBy: ctx.userId,
    });
  }

  dataset.debtPayments.push({
    id: crypto.randomUUID(),
    householdId: dataset.householdId,
    debtId: debt.id,
    accountId: account.id,
    paymentDate: input.paymentDate,
    principalCents,
    interestAndFeesCents: interestCents,
    journalEntryId: jeId,
    createdBy: ctx.userId,
  });

  saveLocalDataset(dataset);
  return { remainingBalanceCents: centsToJsonString(debt.currentBalanceCents), status: debt.status };
}

export function createReserveService(input: {
  name: string;
  balanceInput: string;
  accountId?: string;
  isProtected?: boolean;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const id = crypto.randomUUID();
  dataset.reserves.push({
    id,
    householdId: dataset.householdId,
    name: input.name.trim(),
    accountId: input.accountId || null,
    balanceCents: parseBrlToCents(input.balanceInput),
    allocatedCents: 0n,
    isProtected: input.isProtected ?? true,
    visibility: input.visibility ?? "shared",
    ownerUserId: ctx.userId,
  });
  saveLocalDataset(dataset);
  return { id };
}

export function createGoalService(input: {
  name: string;
  targetInput: string;
  plannedMonthlyInput?: string;
  deadlineDate?: string;
  priority?: number;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const id = crypto.randomUUID();
  dataset.goals.push({
    id,
    householdId: dataset.householdId,
    name: input.name.trim(),
    targetCents: parseBrlToCents(input.targetInput),
    allocatedCents: 0n,
    plannedMonthlyContributionCents: input.plannedMonthlyInput ? parseBrlToCents(input.plannedMonthlyInput) : 0n,
    deadlineDate: input.deadlineDate || null,
    priority: input.priority ?? 1,
    status: "active",
    visibility: input.visibility ?? "shared",
    ownerUserId: ctx.userId,
  });
  saveLocalDataset(dataset);
  return { id };
}

export function allocateReserveToGoalService(input: {
  reserveId: string;
  goalId: string;
  amountInput: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const reserve = dataset.reserves.find((r) => r.id === input.reserveId);
  if (!reserve) throw new Error("Reserva não encontrada.");
  const goal = dataset.goals.find((g) => g.id === input.goalId);
  if (!goal) throw new Error("Meta não encontrada.");

  const amountCents = parseBrlToCents(input.amountInput);
  assertReserveAllocationAvailable(reserve, amountCents);

  reserve.allocatedCents += amountCents;
  goal.allocatedCents += amountCents;
  if (goal.allocatedCents >= goal.targetCents) {
    goal.status = "completed";
  }

  saveLocalDataset(dataset);
  return { ok: true, goalAllocatedCents: centsToJsonString(goal.allocatedCents) };
}

export function toggleGoalStatusService(input: {
  goalId: string;
  status: "active" | "paused";
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");
  const goal = dataset.goals.find((g) => g.id === input.goalId);
  if (!goal) throw new Error("Meta não encontrada.");
  goal.status = input.status;
  saveLocalDataset(dataset);
  return { ok: true };
}

export function computeReversePlanService(input: {
  goalName: string;
  targetInput: string;
  alreadyAccumulatedInput?: string;
  desiredMonths: number;
  sessionUserId?: string | null;
}) {
  const overview = getPlanningOverview({ sessionUserId: input.sessionUserId });
  const targetCents = parseBrlToCents(input.targetInput);
  const alreadyAccumulatedCents = input.alreadyAccumulatedInput
    ? parseBrlToCents(input.alreadyAccumulatedInput)
    : 0n;
  const currentCapacity = BigInt(overview.goals.report.availableMonthlySavingsCapacityCents);
  const flexExpenses = BigInt(overview.costOfLiving.adjustableAndVariableCostCents);
  const otherGoalsNeed = BigInt(overview.goals.report.totalPlannedMonthlyContributionsCents);

  const report = computeReverseFinancialPlan({
    goalName: input.goalName,
    targetCents,
    alreadyAccumulatedCents,
    desiredMonths: input.desiredMonths,
    currentMonthlySavingCapacityCents: currentCapacity,
    flexibleExpensesMonthlyCents: flexExpenses,
    otherActiveGoalsMonthlyNeedCents: otherGoalsNeed,
  });

  return {
    meta: report.meta,
    ...report.data,
    targetCents: centsToJsonString(report.data.targetCents),
    alreadyAccumulatedCents: centsToJsonString(report.data.alreadyAccumulatedCents),
    remainingCents: centsToJsonString(report.data.remainingCents),
    requiredMonthlySavingCents: centsToJsonString(report.data.requiredMonthlySavingCents),
    currentMonthlySavingCapacityCents: centsToJsonString(report.data.currentMonthlySavingCapacityCents),
    monthlyGapCents: centsToJsonString(report.data.monthlyGapCents),
    additionalIncomeNeededMonthlyCents: centsToJsonString(report.data.additionalIncomeNeededMonthlyCents),
    options: report.data.options.map((o) => ({
      ...o,
      monthlyAdjustmentCents: centsToJsonString(o.monthlyAdjustmentCents),
    })),
  };
}

export function createAssetService(input: {
  name: string;
  assetType: AssetType;
  valuationInput: string;
  valuationDate: string;
  valuationSource: string;
  valuationMethod: ValuationMethod;
  isEstimated: boolean;
  monthlyMaintenanceInput?: string;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const id = crypto.randomUUID();
  const valuationCents = parseBrlToCents(input.valuationInput);
  dataset.assets.push({
    id,
    householdId: dataset.householdId,
    name: input.name.trim(),
    assetType: input.assetType,
    currentValuationCents: valuationCents,
    valuationDate: input.valuationDate,
    valuationSource: input.valuationSource.trim(),
    valuationMethod: input.valuationMethod,
    isEstimated: input.isEstimated,
    monthlyMaintenanceCents: input.monthlyMaintenanceInput ? parseBrlToCents(input.monthlyMaintenanceInput) : 0n,
    visibility: input.visibility ?? "shared",
    ownerUserId: ctx.userId,
  });

  dataset.assetValuations.push({
    id: crypto.randomUUID(),
    householdId: dataset.householdId,
    assetId: id,
    valuationCents,
    valuationDate: input.valuationDate,
    source: input.valuationSource.trim(),
    method: input.valuationMethod,
    isEstimated: input.isEstimated,
    createdBy: ctx.userId,
  });

  saveLocalDataset(dataset);
  return { id };
}

export function runWhatIfService(input: {
  name: string;
  scenarioType: ScenarioType;
  amountInput: string;
  installmentCount?: number;
  saveScenario?: boolean;
  sessionUserId?: string | null;
}) {
  const state = buildPlanningContext(input.sessionUserId);
  const [curYear, curMonth] = state.today.split("-").map(Number);
  const approvedBudget =
    state.visibleBudgets
      .filter((b) => b.status === "approved" && b.periodType === "monthly" && b.periodYear === curYear && b.periodMonth === curMonth)
      .sort((a, b) => b.version - a.version)[0] ?? null;

  const budgetEval = evaluateBudget({
    today: state.today,
    periodStart: state.monthStart,
    periodEnd: state.monthEnd,
    budget: approvedBudget,
    categories: state.dataset.categories,
    transactions: state.visibleTransactions,
    installments: state.dataset.installments,
    recurrences: state.visibleRecurrences,
    seasonalEvents: state.visibleSeasonal,
  });

  const amountCents = parseBrlToCents(input.amountInput);
  const sim = runWhatIfSimulation({
    name: input.name.trim(),
    scenarioType: input.scenarioType,
    amountCents,
    installmentCount: input.installmentCount,
    baselineSts: {
      today: state.today,
      accounts: state.accountsWithBalances,
      reserves: state.visibleReserves,
      goals: state.visibleGoals,
      statements: state.visibleStatements,
      transactions: state.visibleTransactions,
      incomeSources: state.visibleIncomeSources,
      recurrences: state.visibleRecurrences,
      debts: state.visibleDebts,
      safetyMarginCents: approvedBudget?.safetyMarginCents ?? 0n,
      approvedBudgetSlackCents: budgetEval.data.approvedBudgetSlackCents,
    },
    baselineCffe: {
      today: state.today,
      accounts: state.accountsWithBalances,
      statements: state.visibleStatements,
      installments: state.dataset.installments,
      transactions: state.visibleTransactions,
      incomeSources: state.visibleIncomeSources,
      recurrences: state.visibleRecurrences,
      debts: state.visibleDebts,
      goals: state.visibleGoals,
      seasonalEvents: state.visibleSeasonal,
    },
  });

  const serialized = {
    meta: sim.meta,
    scenarioName: sim.data.scenarioName,
    scenarioType: sim.data.scenarioType,
    baseline: {
      safeToSpendEndOfMonthCents: centsToJsonString(sim.data.baseline.safeToSpendEndOfMonthCents),
      minCash30DaysCents: centsToJsonString(sim.data.baseline.minCash30DaysCents),
      minCash90DaysCents: centsToJsonString(sim.data.baseline.minCash90DaysCents),
      riskDays90Days: sim.data.baseline.riskDays90Days,
    },
    simulated: {
      safeToSpendEndOfMonthCents: centsToJsonString(sim.data.simulated.safeToSpendEndOfMonthCents),
      minCash30DaysCents: centsToJsonString(sim.data.simulated.minCash30DaysCents),
      minCash90DaysCents: centsToJsonString(sim.data.simulated.minCash90DaysCents),
      riskDays90Days: sim.data.simulated.riskDays90Days,
    },
    impact: {
      safeToSpendDeltaCents: centsToJsonString(sim.data.impact.safeToSpendDeltaCents),
      minCash30DaysDeltaCents: centsToJsonString(sim.data.impact.minCash30DaysDeltaCents),
      minCash90DaysDeltaCents: centsToJsonString(sim.data.impact.minCash90DaysDeltaCents),
      recoveryMonthsEstimate: sim.data.impact.recoveryMonthsEstimate,
      createsCashDeficitRisk: sim.data.impact.createsCashDeficitRisk,
    },
    alternatives: sim.data.alternatives,
  };

  if (input.saveScenario) {
    if (!canWriteRole(state.ctx.role)) throw new Error("AUTH_FORBIDDEN");
    state.dataset.simulationScenarios.push({
      id: crypto.randomUUID(),
      householdId: state.dataset.householdId,
      name: input.name.trim(),
      scenarioType: input.scenarioType,
      parameters: { amountCents: centsToJsonString(amountCents), installmentCount: input.installmentCount ?? 1 },
      resultSnapshot: {
        safeToSpendAfterCents: serialized.simulated.safeToSpendEndOfMonthCents,
        createsCashDeficitRisk: serialized.impact.createsCashDeficitRisk,
        alternatives: serialized.alternatives,
      },
      createdBy: state.ctx.userId,
      visibility: "shared",
      ownerUserId: state.ctx.userId,
      createdAt: new Date().toISOString(),
    });
    saveLocalDataset(state.dataset);
  }

  return serialized;
}

export function evaluatePurchaseService(input: {
  itemName: string;
  amountInput: string;
  paymentMethod: PaymentMethod;
  installmentCount: number;
  urgency: "immediate" | "soon" | "flexible";
  necessity: "essential" | "important" | "desire";
  creditCardId?: string;
  sessionUserId?: string | null;
}) {
  const state = buildPlanningContext(input.sessionUserId);
  const [curYear, curMonth] = state.today.split("-").map(Number);
  const approvedBudget =
    state.visibleBudgets
      .filter((b) => b.status === "approved" && b.periodType === "monthly" && b.periodYear === curYear && b.periodMonth === curMonth)
      .sort((a, b) => b.version - a.version)[0] ?? null;

  const budgetEval = evaluateBudget({
    today: state.today,
    periodStart: state.monthStart,
    periodEnd: state.monthEnd,
    budget: approvedBudget,
    categories: state.dataset.categories,
    transactions: state.visibleTransactions,
    installments: state.dataset.installments,
    recurrences: state.visibleRecurrences,
    seasonalEvents: state.visibleSeasonal,
  });

  const sts = computeSafeToSpend({
    today: state.today,
    accounts: state.accountsWithBalances,
    reserves: state.visibleReserves,
    goals: state.visibleGoals,
    statements: state.visibleStatements,
    transactions: state.visibleTransactions,
    incomeSources: state.visibleIncomeSources,
    recurrences: state.visibleRecurrences,
    debts: state.visibleDebts,
    safetyMarginCents: approvedBudget?.safetyMarginCents ?? 0n,
    approvedBudgetSlackCents: budgetEval.data.approvedBudgetSlackCents,
  });

  let cardAvailableLimitCents: Cents | null = null;
  if (input.creditCardId) {
    const card = state.dataset.creditCards.find((c) => c.id === input.creditCardId);
    if (card) {
      const ledgerBalances = computeLedgerBalances(
        state.dataset.ledgerAccounts,
        filterAuthorizedRecords(state.ctx, state.dataset.journalEntries),
      );
      const liability = -(ledgerBalances.data.rawAccountSums[card.liabilityLedgerAccountId] ?? 0n);
      cardAvailableLimitCents = card.limitCents - liability;
    }
  }

  const amountCents = parseBrlToCents(input.amountInput);
  const evalResult = evaluatePurchaseDecision({
    itemName: input.itemName.trim(),
    amountCents,
    paymentMethod: input.paymentMethod,
    installmentCount: input.installmentCount,
    urgency: input.urgency,
    necessity: input.necessity,
    safeToSpend: sts.data,
    cardAvailableLimitCents,
    activeGoalsMonthlyNeedCents: sumCents(
      state.visibleGoals.filter((g) => g.status === "active").map((g) => g.plannedMonthlyContributionCents ?? 0n),
    ),
  });

  if (canWriteRole(state.ctx.role)) {
    state.dataset.purchaseEvaluations.push({
      id: crypto.randomUUID(),
      householdId: state.dataset.householdId,
      itemName: evalResult.data.itemName,
      amountCents,
      paymentMethod: input.paymentMethod,
      installmentCount: input.installmentCount,
      urgency: input.urgency,
      necessity: input.necessity,
      classification: evalResult.data.classification,
      reasons: evalResult.data.reasons,
      evaluatedBy: state.ctx.userId,
      visibility: "shared",
      ownerUserId: state.ctx.userId,
      createdAt: new Date().toISOString(),
    });
    saveLocalDataset(state.dataset);
  }

  return {
    meta: evalResult.meta,
    ...evalResult.data,
    amountCents: centsToJsonString(evalResult.data.amountCents),
    firstMonthImpactCents: centsToJsonString(evalResult.data.firstMonthImpactCents),
    installmentAmountCents: centsToJsonString(evalResult.data.installmentAmountCents),
  };
}

export function previewCsvImportService(input: {
  csvContent: string;
  accountId: string;
  mapping?: CsvColumnMapping;
  sessionUserId?: string | null;
}) {
  const state = buildPlanningContext(input.sessionUserId);
  const preview = previewCsvImport({
    csvContent: input.csvContent,
    accountId: input.accountId,
    mapping: input.mapping,
    existingTransactions: state.visibleTransactions,
    suggestCategory: suggestCategoryForDescription,
  });

  const alreadyImportedFile = state.dataset.importBatches.some(
    (b) => b.fileHash === preview.fileHash && b.status === "completed",
  );

  return {
    ...preview,
    alreadyImportedFile,
    rows: preview.rows.map((r) => ({
      ...r,
      signedAmountCents: r.signedAmountCents !== null ? centsToJsonString(r.signedAmountCents) : null,
    })),
  };
}

export function confirmCsvImportService(input: {
  fileName: string;
  csvContent: string;
  accountId: string;
  mapping?: CsvColumnMapping;
  approvedAmbiguousRowIndices?: number[];
  sessionUserId?: string | null;
}) {
  const state = buildPlanningContext(input.sessionUserId);
  if (!canWriteRole(state.ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const account = state.dataset.accounts.find((a) => a.id === input.accountId);
  if (!account) throw new Error("Conta de destino não encontrada.");
  if (account.isArchived) throw new Error("Reative a conta antes de importar movimentações.");

  const preview = previewCsvImport({
    csvContent: input.csvContent,
    accountId: input.accountId,
    mapping: input.mapping,
    existingTransactions: state.visibleTransactions,
    suggestCategory: suggestCategoryForDescription,
  });

  const existingBatch = state.dataset.importBatches.find((b) => b.fileHash === preview.fileHash);
  if (existingBatch && existingBatch.status === "completed") {
    return {
      deduplicatedBatch: true,
      importedRows: 0,
      skippedDuplicates: preview.counts.total,
      batchId: existingBatch.id,
    };
  }

  const approvedSet = new Set(input.approvedAmbiguousRowIndices ?? []);
  let importedRows = 0;

  for (const row of preview.rows) {
    const shouldImport =
      row.status === "ready" ||
      (row.status === "ambiguous_possible_duplicate" && approvedSet.has(row.rowIndex));
    if (!shouldImport || !row.dateIso || !row.signedAmountCents || !row.kind) continue;

    const absAmount = row.signedAmountCents < 0n ? -row.signedAmountCents : row.signedAmountCents;
    const idempotencyKey = `csv:${preview.fileHash}:${row.rowIndex}`;
    if (state.dataset.transactions.some((t) => t.idempotencyKey === idempotencyKey)) {
      continue;
    }

    const pair = resolveEventAccountPair(row.kind, {
      assetAccountId: account.ledgerAccountId,
      incomeNominalAccountId: "la-income-nominal",
      expenseNominalAccountId: "la-expense-nominal",
    });

    const je = buildDoubleEntry({
      id: crypto.randomUUID(),
      householdId: state.dataset.householdId,
      entryDate: row.dateIso,
      description: row.description,
      eventType: row.kind,
      postedBy: state.ctx.userId,
      visibility: account.visibility,
      ownerUserId: account.ownerUserId,
      idempotencyKey,
      amountCents: absAmount,
      ...pair,
    });
    state.dataset.journalEntries.push(je);

    state.dataset.transactions.push({
      id: crypto.randomUUID(),
      householdId: state.dataset.householdId,
      idempotencyKey,
      kind: row.kind,
      status: "posted",
      description: row.description,
      amountCents: absAmount,
      purchaseDate: row.dateIso,
      settledDate: row.dateIso,
      paymentMethod: "other",
      accountId: account.id,
      categoryId: row.suggestedCategoryId ?? (row.kind === "income" ? "cat-outras_receitas" : "cat-outros"),
      journalEntryId: je.id,
      installmentCount: 1,
      dataStatus: "confirmed",
      visibility: account.visibility,
      ownerUserId: account.ownerUserId,
      createdBy: state.ctx.userId,
    });
    importedRows += 1;
  }

  const batchId = crypto.randomUUID();
  state.dataset.importBatches.push({
    id: batchId,
    householdId: state.dataset.householdId,
    accountId: account.id,
    fileName: input.fileName,
    fileHash: preview.fileHash,
    status: preview.counts.ambiguous > approvedSet.size ? "partial" : "completed",
    totalRows: preview.counts.total,
    importedRows,
    skippedDuplicates: preview.counts.duplicateExact,
    ambiguousRows: preview.counts.ambiguous,
    createdBy: state.ctx.userId,
    visibility: account.visibility,
    ownerUserId: account.ownerUserId,
    createdAt: new Date().toISOString(),
  });

  saveLocalDataset(state.dataset);
  return {
    deduplicatedBatch: false,
    importedRows,
    skippedDuplicates: preview.counts.duplicateExact,
    batchId,
  };
}

export function closeMonthlyCycleService(input: {
  cycleYear: number;
  cycleMonth: number;
  sessionUserId?: string | null;
}) {
  const state = buildPlanningContext(input.sessionUserId);
  if (!canWriteRole(state.ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const ym = `${String(input.cycleYear).padStart(4, "0")}-${String(input.cycleMonth).padStart(2, "0")}`;
  const start = `${ym}-01`;
  const lastDay = new Date(Date.UTC(input.cycleYear, input.cycleMonth, 0)).getUTCDate();
  const end = `${ym}-${String(lastDay).padStart(2, "0")}`;

  const views = computeThreeFinancialViews({
    monthStart: start,
    monthEnd: end,
    transactions: state.visibleTransactions,
    installments: state.dataset.installments,
    recurrences: state.visibleRecurrences,
  });

  const wee = computeWealthEvolution({
    accounts: state.accountsWithBalances,
    reserves: state.visibleReserves,
    assets: state.visibleAssets,
    debts: state.visibleDebts,
    statements: state.visibleStatements,
    periodTransactions: state.visibleTransactions,
  });

  const totalReconciliationDiffCents = state.accountsWithBalances.reduce(
    (acc, a) => acc + (a.calculatedBalanceCents - a.reconciledBalanceCents),
    0n,
  );
  const approvedBudget = state.visibleBudgets.find(
    (b) => b.status === "approved" && b.periodYear === input.cycleYear && b.periodMonth === input.cycleMonth,
  );

  const built = buildMonthlyClosureSnapshot({
    cycleYear: input.cycleYear,
    cycleMonth: input.cycleMonth,
    totalReconciliationDiffCents,
    v1ConsumptionCents: views.data.v1Consumption.netConsumptionCents,
    v2CommitmentsCents: views.data.v2MonthlyCommitments.totalCommitmentsCents,
    v3InflowsCents: views.data.v3RealizedCashFlow.cashInflowsCents,
    v3OutflowsCents: views.data.v3RealizedCashFlow.cashOutflowsCents,
    netWorthCents: wee.data.netWorthCents,
    totalDebtBalanceCents: wee.data.debtLiabilitiesCents,
    totalReservesCents: wee.data.reserveAssetsCents,
    checklist: {
      hasIncomeMappedOrConfirmed: state.visibleIncomeSources.length > 0 || views.data.v3RealizedCashFlow.cashInflowsCents > 0n,
      hasZeroReconciliationDiff: totalReconciliationDiffCents === 0n,
      pendingAccountsCount: state.visibleTransactions.filter((t) => t.status === "planned").length,
      overdueStatementsCount: state.visibleStatements.filter((s) => s.status === "overdue").length,
      budgetApprovedForMonth: Boolean(approvedBudget),
    },
  });

  const existingVersions = state.dataset.monthlyClosures.filter(
    (c) => c.cycleYear === input.cycleYear && c.cycleMonth === input.cycleMonth,
  );
  const nextVersion = existingVersions.reduce((m, c) => Math.max(m, c.version), 0) + 1;

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  state.dataset.monthlyClosures.push({
    id,
    householdId: state.dataset.householdId,
    cycleYear: input.cycleYear,
    cycleMonth: input.cycleMonth,
    version: nextVersion,
    status: "closed",
    reconciliationDiffCents: built.data.reconciliationDiffCents,
    isReconciled: built.data.isReconciled,
    snapshot: built.data.snapshot as unknown as Record<string, unknown>,
    closedBy: state.ctx.userId,
    closedAt: nowIso,
    visibility: "shared",
    ownerUserId: state.ctx.userId,
    createdAt: nowIso,
  });

  // Preparação Ciclo C: grava snapshot histórico previsto vs realizado
  state.dataset.financialSnapshots.push({
    id: crypto.randomUUID(),
    householdId: state.dataset.householdId,
    snapshotDate: state.today,
    periodYear: input.cycleYear,
    periodMonth: input.cycleMonth,
    engineVersion: "cycle-b-v1",
    plannedVsRealized: {
      v1ConsumptionCents: built.data.snapshot.v1ConsumptionCents,
      v2CommitmentsCents: built.data.snapshot.v2CommitmentsCents,
      v3NetCashFlowCents: built.data.snapshot.v3NetCashFlowCents,
    },
    visibility: "shared",
    ownerUserId: state.ctx.userId,
  });

  saveLocalDataset(state.dataset);
  return {
    closureId: id,
    version: nextVersion,
    isReconciled: built.data.isReconciled,
    reconciliationDiffCents: centsToJsonString(built.data.reconciliationDiffCents),
  };
}

export function reopenMonthlyClosureService(input: {
  closureId: string;
  reason: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");

  const target = dataset.monthlyClosures.find((c) => c.id === input.closureId);
  if (!target) throw new Error("Fechamento não encontrado.");

  const reopened = reopenMonthlyClosure({
    existing: target,
    reopenedBy: ctx.userId,
    reason: input.reason,
    nowIso: new Date().toISOString(),
  });
  Object.assign(target, reopened);

  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: dataset.householdId,
    actorUserId: ctx.userId,
    action: "closure.reopen",
    entityType: "monthly_closure",
    entityId: target.id,
    reason: input.reason.trim(),
    createdAt: new Date().toISOString(),
  });

  saveLocalDataset(dataset);
  return { ok: true, status: target.status };
}
