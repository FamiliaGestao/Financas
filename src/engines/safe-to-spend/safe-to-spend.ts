import { maxCents, minCents, sumCents, type Cents } from "@/domain/money";
import type {
  Account,
  CreditCardStatement,
  Debt,
  FinancialGoal,
  FinancialReserve,
  FinancialTransaction,
  IncomeSource,
  RecurringTransaction,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import { expandRecurrencesInWindow } from "@/engines/fce/recurrence";

export const STS_VERSION = "sts-v2.0.0";

export type SafeToSpendStatus = "regular" | "preliminary" | "limited" | "unavailable";

export interface AccountWithBalance extends Account {
  calculatedBalanceCents: Cents;
}

export interface SafeToSpendInput {
  today: string; // YYYY-MM-DD
  accounts: readonly AccountWithBalance[];
  reserves: readonly FinancialReserve[];
  goals: readonly FinancialGoal[];
  statements: readonly CreditCardStatement[];
  transactions: readonly FinancialTransaction[];
  incomeSources: readonly IncomeSource[];
  recurrences: readonly RecurringTransaction[];
  /** Dívidas ativas com parcela mensal informada (Ciclo B) */
  debts?: readonly Debt[];
  /** Margem de segurança mínima configurável */
  safetyMarginCents?: Cents;
  /** Necessidades essenciais ainda previstas no horizonte */
  essentialNeedsPendingCents?: Cents;
  /** Folga orçamentária aprovada vinda do BIE (Ciclo B; null quando não há orçamento aprovado) */
  approvedBudgetSlackCents?: Cents | null;
  /** Dias mínimos da janela conservadora quando não houver próximo recebimento confirmado */
  conservativeMinDays?: number;
  traceId?: string;
}

export interface SafeToSpendBreakdownItem {
  label: string;
  amountCents: Cents;
  kind: "liquidity" | "deduction" | "commitment" | "inflow" | "risk";
}

export interface SafeToSpendHorizon {
  horizonType: "until_next_income" | "until_end_of_month";
  horizonEndDate: string;
  hasConfirmedNextIncome: boolean;
  operationalLiquidityCents: Cents;
  minProjectedBalanceCents: Cents;
  cashSlackCents: Cents;
  budgetSlackCents: Cents | null;
  safeToSpendCents: Cents;
  cashDeficitRiskCents: Cents;
  firstRiskDate: string | null;
  breakdown: SafeToSpendBreakdownItem[];
}

export interface SafeToSpendReport {
  status: SafeToSpendStatus;
  consolidatedLiquidBalanceCents: Cents;
  negativeAccountsTotalCents: Cents;
  protectedReservesExcludedCents: Cents;
  unbackedGoalsExcludedCents: Cents;
  overdueObligationsCents: Cents;
  untilNextIncome: SafeToSpendHorizon;
  untilEndOfMonth: SafeToSpendHorizon;
  warnings: string[];
}

interface CashEvent {
  date: string;
  order: number; // 1 = saída (conservador antes de entrada no mesmo dia), 2 = entrada
  label: string;
  deltaCents: Cents;
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function endOfMonth(isoDate: string): string {
  const [y, m] = isoDate.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}

function nextOccurrenceOfDay(today: string, dayOfMonth: number): string {
  const [y, m, d] = today.split("-").map(Number);
  const currentLast = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  const clampedCurrent = Math.min(dayOfMonth, currentLast);
  if (clampedCurrent > d!) {
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(clampedCurrent).padStart(2, "0")}`;
  }
  const nextMonthTotal = y! * 12 + (m! - 1) + 1;
  const ny = Math.floor(nextMonthTotal / 12);
  const nm = (nextMonthTotal % 12) + 1;
  const nextLast = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const clampedNext = Math.min(dayOfMonth, nextLast);
  return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}-${String(clampedNext).padStart(2, "0")}`;
}

/**
 * Calcula o SafeToSpend V2 definitivo (Ciclo B):
 * limitado simultaneamente pela folga de caixa e pela folga orçamentária aprovada.
 */
export function computeSafeToSpend(input: SafeToSpendInput): EngineResult<SafeToSpendReport> {
  const {
    today,
    accounts,
    reserves,
    goals,
    statements,
    transactions,
    incomeSources,
    recurrences,
    debts = [],
    safetyMarginCents = 0n,
    essentialNeedsPendingCents = 0n,
    approvedBudgetSlackCents = null,
    conservativeMinDays = 15,
    traceId = `sts-${today}`,
  } = input;

  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const monthEnd = endOfMonth(today);
  const warnings: string[] = [];

  if (activeAccounts.length === 0) {
    const emptyHorizon = (
      horizonType: SafeToSpendHorizon["horizonType"],
      horizonEndDate: string,
    ): SafeToSpendHorizon => ({
      horizonType,
      horizonEndDate,
      hasConfirmedNextIncome: false,
      operationalLiquidityCents: 0n,
      minProjectedBalanceCents: 0n,
      cashSlackCents: 0n,
      budgetSlackCents: approvedBudgetSlackCents,
      safeToSpendCents: 0n,
      cashDeficitRiskCents: 0n,
      firstRiskDate: null,
      breakdown: [{ label: "Nenhuma conta cadastrada", amountCents: 0n, kind: "liquidity" }],
    });

    return {
      meta: {
        engineId: "safe-to-spend",
        version: STS_VERSION,
        computedAt: new Date().toISOString(),
        dataNature: "unavailable",
        coverageRatio: 0,
        assumptions: ["Nenhuma conta ativa informada para apuração de liquidez."],
        limitations: ["Cadastre ao menos uma conta e seu saldo atual para calcular quanto pode gastar."],
        traceId,
      },
      data: {
        status: "unavailable",
        consolidatedLiquidBalanceCents: 0n,
        negativeAccountsTotalCents: 0n,
        protectedReservesExcludedCents: 0n,
        unbackedGoalsExcludedCents: 0n,
        overdueObligationsCents: 0n,
        untilNextIncome: emptyHorizon("until_next_income", monthEnd),
        untilEndOfMonth: emptyHorizon("until_end_of_month", monthEnd),
        warnings: ["Nenhuma conta financeira cadastrada."],
      },
    };
  }

  // 1. Liquidez consolidada (NÃO zera conta negativa — Caso E)
  let consolidatedLiquidBalanceCents = 0n;
  let negativeAccountsTotalCents = 0n;
  const protectedAccountIds = new Set<string>();

  for (const acc of activeAccounts) {
    const isReserveAccount = acc.accountKind === "reserve" || acc.isProtected;
    if (isReserveAccount) {
      protectedAccountIds.add(acc.id);
      continue;
    }
    consolidatedLiquidBalanceCents += acc.calculatedBalanceCents;
    if (acc.calculatedBalanceCents < 0n) {
      negativeAccountsTotalCents += -acc.calculatedBalanceCents;
    }
  }

  if (negativeAccountsTotalCents > 0n) {
    warnings.push(
      "Há conta com saldo negativo (cheque especial/financiamento). Esse valor reduz a liquidez consolidada e não representa dinheiro próprio.",
    );
  }

  // 2. Reservas protegidas (sem dupla subtração) e metas não respaldadas
  let protectedReservesExcludedCents = 0n;
  for (const r of reserves) {
    const alreadyExcludedByAccount = r.accountId ? protectedAccountIds.has(r.accountId) : false;
    if (r.isProtected && !alreadyExcludedByAccount) {
      protectedReservesExcludedCents += r.balanceCents;
    }
  }

  const totalAllocatedInProtectedReserves = sumCents(
    reserves.filter((r) => r.isProtected).map((r) => r.allocatedCents),
  );
  const totalGoalAllocated = sumCents(
    goals.filter((g) => g.status === "active").map((g) => g.allocatedCents),
  );
  const unbackedGoalsExcludedCents = maxCents(0n, totalGoalAllocated - totalAllocatedInProtectedReserves);

  const operationalLiquidityCents =
    consolidatedLiquidBalanceCents - protectedReservesExcludedCents - unbackedGoalsExcludedCents;

  // 3. Obrigações vencidas, contas pendentes, faturas e parcelas de dívidas
  let overdueObligationsCents = 0n;
  const pendingOutflows: CashEvent[] = [];
  const confirmedInflows: CashEvent[] = [];

  for (const t of transactions) {
    if (t.status === "cancelled" || t.status === "reversed" || t.status === "draft") continue;

    if (t.status === "posted" && (!t.settledDate || t.settledDate <= today)) {
      continue;
    }

    if (t.kind === "card_purchase") continue;

    const eventDate = t.dueDate ?? t.purchaseDate;
    if (t.kind === "expense" || t.kind === "fee_or_interest" || t.kind === "debt_principal") {
      if (eventDate < today) {
        overdueObligationsCents += t.amountCents;
      } else {
        pendingOutflows.push({
          date: eventDate,
          order: 1,
          label: t.description,
          deltaCents: -t.amountCents,
        });
      }
    } else if (t.kind === "income" && t.status === "planned" && t.dataStatus === "confirmed") {
      if (eventDate >= today) {
        confirmedInflows.push({
          date: eventDate,
          order: 2,
          label: t.description,
          deltaCents: t.amountCents,
        });
      }
    }
  }

  for (const st of statements) {
    const remaining = maxCents(0n, st.totalCents - st.paidCents);
    if (remaining === 0n) continue;
    if (st.dueDate < today || st.status === "overdue") {
      overdueObligationsCents += remaining;
    } else {
      pendingOutflows.push({
        date: st.dueDate,
        order: 1,
        label: `Fatura ${String(st.cycleMonth).padStart(2, "0")}/${st.cycleYear}`,
        deltaCents: -remaining,
      });
    }
  }

  // Dívidas ativas com parcela mensal e dia de vencimento (se não houver pagamento já lançado no ciclo)
  for (const debt of debts) {
    if (
      debt.status !== "active" ||
      !debt.installmentAmountCents ||
      debt.installmentAmountCents <= 0n ||
      !debt.dueDay ||
      debt.currentBalanceCents <= 0n
    ) {
      continue;
    }
    const nextDebtDue = nextOccurrenceOfDay(today, debt.dueDay);
    const installmentDue = minCents(debt.installmentAmountCents, debt.currentBalanceCents);
    pendingOutflows.push({
      date: nextDebtDue,
      order: 1,
      label: `Parcela dívida: ${debt.creditor}`,
      deltaCents: -installmentDue,
    });
  }

  const materializedRecIds = new Set(
    transactions.filter((t) => t.recurringId && t.status !== "cancelled" && t.status !== "reversed").map((t) => t.recurringId!),
  );
  const horizonMax = addDays(today, 45) > monthEnd ? addDays(today, 45) : monthEnd;
  for (const occ of expandRecurrencesInWindow(recurrences, today, horizonMax)) {
    if (materializedRecIds.has(occ.recurringId)) continue;
    if (occ.kind === "expense" && !occ.creditCardId) {
      pendingOutflows.push({
        date: occ.dueDate,
        order: 1,
        label: `${occ.description} (recorrente)`,
        deltaCents: -occ.amountCents,
      });
    } else if (occ.kind === "income") {
      confirmedInflows.push({
        date: occ.dueDate,
        order: 2,
        label: `${occ.description} (recorrente)`,
        deltaCents: occ.amountCents,
      });
    }
  }

  for (const src of incomeSources) {
    if (
      !src.isActive ||
      src.classification !== "fixed" ||
      src.predictability !== "high" ||
      src.dataStatus !== "confirmed" ||
      !src.expectedDay ||
      !src.defaultAmountCents ||
      src.defaultAmountCents <= 0n
    ) {
      continue;
    }
    const nextDate = nextOccurrenceOfDay(today, src.expectedDay);
    const alreadyPresent = confirmedInflows.some((ev) => ev.date === nextDate && ev.deltaCents === src.defaultAmountCents);
    if (!alreadyPresent) {
      confirmedInflows.push({
        date: nextDate,
        order: 2,
        label: `${src.name} (previsto)`,
        deltaCents: src.defaultAmountCents,
      });
    }
  }

  if (overdueObligationsCents > 0n) {
    warnings.push("Existem obrigações vencidas que reduzem imediatamente sua disponibilidade segura.");
  }

  confirmedInflows.sort((a, b) => a.date.localeCompare(b.date));
  const nextConfirmedIncome = confirmedInflows.find((ev) => ev.date > today) ?? null;
  const conservativeEnd = maxCents(
    BigInt(Date.parse(monthEnd)),
    BigInt(Date.parse(addDays(today, conservativeMinDays))),
  );
  const conservativeEndDate =
    conservativeEnd === BigInt(Date.parse(monthEnd)) ? monthEnd : addDays(today, conservativeMinDays);

  const nextIncomeHorizonEnd = nextConfirmedIncome
    ? addDays(nextConfirmedIncome.date, -1)
    : conservativeEndDate;

  const projectHorizon = (
    horizonType: SafeToSpendHorizon["horizonType"],
    horizonEndDate: string,
    includeInflowsInsideHorizon: boolean,
  ): SafeToSpendHorizon => {
    const startingAfterOverdueAndMargin =
      operationalLiquidityCents - overdueObligationsCents - essentialNeedsPendingCents - safetyMarginCents;

    const events: CashEvent[] = [
      ...pendingOutflows.filter((e) => e.date >= today && e.date <= horizonEndDate),
      ...(includeInflowsInsideHorizon
        ? confirmedInflows.filter((e) => e.date >= today && e.date <= horizonEndDate)
        : []),
    ];

    events.sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.order - b.order));

    let running = startingAfterOverdueAndMargin;
    let minProjectedBalanceCents = running;
    let firstRiskDate: string | null = running < 0n ? today : null;

    for (const ev of events) {
      running += ev.deltaCents;
      if (running < minProjectedBalanceCents) {
        minProjectedBalanceCents = running;
      }
      if (running < 0n && firstRiskDate === null) {
        firstRiskDate = ev.date;
      }
    }

    const cashSlackCents = maxCents(0n, minProjectedBalanceCents);
    const cashDeficitRiskCents = minProjectedBalanceCents < 0n ? -minProjectedBalanceCents : 0n;

    const safeToSpendCents =
      approvedBudgetSlackCents !== null && approvedBudgetSlackCents !== undefined
        ? maxCents(0n, minCents(cashSlackCents, approvedBudgetSlackCents))
        : cashSlackCents;

    const breakdown: SafeToSpendBreakdownItem[] = [
      { label: "Saldo líquido das contas", amountCents: consolidatedLiquidBalanceCents, kind: "liquidity" },
      ...(protectedReservesExcludedCents > 0n
        ? [{ label: "Reservas protegidas", amountCents: -protectedReservesExcludedCents, kind: "deduction" as const }]
        : []),
      ...(unbackedGoalsExcludedCents > 0n
        ? [{ label: "Recursos alocados a metas", amountCents: -unbackedGoalsExcludedCents, kind: "deduction" as const }]
        : []),
      ...(overdueObligationsCents > 0n
        ? [{ label: "Contas e faturas vencidas", amountCents: -overdueObligationsCents, kind: "commitment" as const }]
        : []),
      ...(essentialNeedsPendingCents > 0n
        ? [{ label: "Necessidades essenciais pendentes", amountCents: -essentialNeedsPendingCents, kind: "deduction" as const }]
        : []),
      ...(safetyMarginCents > 0n
        ? [{ label: "Margem de segurança", amountCents: -safetyMarginCents, kind: "deduction" as const }]
        : []),
      ...events.map((ev) => ({
        label: `${ev.date}: ${ev.label}`,
        amountCents: ev.deltaCents,
        kind: (ev.deltaCents < 0n ? "commitment" : "inflow") as SafeToSpendBreakdownItem["kind"],
      })),
    ];

    if (approvedBudgetSlackCents !== null && approvedBudgetSlackCents !== undefined) {
      breakdown.push({
        label: "Teto da folga orçamentária aprovada",
        amountCents: approvedBudgetSlackCents,
        kind: "deduction",
      });
    }

    if (cashDeficitRiskCents > 0n) {
      breakdown.push({
        label: `Risco de insuficiência de caixa${firstRiskDate ? ` em ${firstRiskDate}` : ""}`,
        amountCents: -cashDeficitRiskCents,
        kind: "risk",
      });
    }

    return {
      horizonType,
      horizonEndDate,
      hasConfirmedNextIncome: Boolean(nextConfirmedIncome),
      operationalLiquidityCents,
      minProjectedBalanceCents,
      cashSlackCents,
      budgetSlackCents: approvedBudgetSlackCents,
      safeToSpendCents,
      cashDeficitRiskCents,
      firstRiskDate,
      breakdown,
    };
  };

  const untilNextIncome = projectHorizon(
    "until_next_income",
    nextIncomeHorizonEnd >= today ? nextIncomeHorizonEnd : today,
    false,
  );
  const untilEndOfMonth = projectHorizon("until_end_of_month", monthEnd, true);

  if (untilEndOfMonth.cashDeficitRiskCents > 0n) {
    warnings.push(
      `Atenção: há risco de saldo insuficiente antes de um recebimento (${untilEndOfMonth.firstRiskDate ?? "no período"}).`,
    );
  }

  const status: SafeToSpendStatus = approvedBudgetSlackCents === null ? "preliminary" : "regular";

  return {
    meta: {
      engineId: "safe-to-spend",
      version: STS_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: status === "regular" ? "projected" : "estimated",
      coverageRatio: approvedBudgetSlackCents === null ? 0.75 : 1,
      assumptions: [
        "Saldos de contas negativas reduzem a liquidez consolidada (não são zerados).",
        "No mesmo dia, compromissos são computados antes de entradas previstas.",
        approvedBudgetSlackCents === null
          ? "Sem orçamento aprovado para o mês: resultado preliminar limitado pela folga de caixa conservadora."
          : "Disponibilidade limitada simultaneamente pela folga de caixa e pela folga orçamentária aprovada: max(0, min(caixa, orçamento)).",
      ],
      limitations: [
        !nextConfirmedIncome
          ? `Nenhum próximo recebimento confirmado encontrado; utilizado horizonte conservador até ${conservativeEndDate}.`
          : `Próximo recebimento considerado a partir de ${nextConfirmedIncome.date}.`,
      ],
      traceId,
    },
    data: {
      status,
      consolidatedLiquidBalanceCents,
      negativeAccountsTotalCents,
      protectedReservesExcludedCents,
      unbackedGoalsExcludedCents,
      overdueObligationsCents,
      untilNextIncome,
      untilEndOfMonth,
      warnings,
    },
  };
}
