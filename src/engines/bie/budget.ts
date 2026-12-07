import { divideAndRound, maxCents, sumCents, type Cents } from "@/domain/money";
import type {
  Budget,
  Category,
  FinancialTransaction,
  Installment,
  RecurringTransaction,
  SeasonalEvent,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import { expandRecurrencesInWindow } from "@/engines/fce/recurrence";

export const BIE_VERSION = "bie-v1.0.0";

export type EnvelopeStatus = "healthy" | "attention" | "exceeded" | "zero_budget";

export interface EnvelopeEvaluation {
  categoryId: string;
  envelopeName: string;
  managementClass: Category["managementClass"];
  isProtected: boolean;
  isSeasonalProvision: boolean;
  plannedCents: Cents;
  realizedCents: Cents;
  committedCents: Cents;
  remainingCents: Cents;
  overspentCents: Cents;
  utilizationPercent: number | null;
  projectedEndCents: Cents;
  status: EnvelopeStatus;
}

export interface BudgetEvaluationReport {
  budgetId: string | null;
  periodType: Budget["periodType"];
  periodStart: string;
  periodEnd: string;
  isApproved: boolean;
  plannedIncomeCents: Cents;
  totalPlannedExpensesCents: Cents;
  seasonalProvisionTotalCents: Cents;
  totalRealizedExpensesCents: Cents;
  totalCommittedFutureCents: Cents;
  totalProjectedEndCents: Cents;
  plannedSurplusOrDeficitCents: Cents;
  /** Folga orçamentária líquida para alimentar o SafeToSpend V2 (desconta estouros e déficit global) */
  approvedBudgetSlackCents: Cents | null;
  envelopes: EnvelopeEvaluation[];
  rebalanceSuggestions: string[];
}

export interface EvaluateBudgetInput {
  today: string;
  periodStart: string;
  periodEnd: string;
  budget: Budget | null;
  categories: readonly Category[];
  transactions: readonly FinancialTransaction[];
  installments: readonly Installment[];
  recurrences: readonly RecurringTransaction[];
  seasonalEvents: readonly SeasonalEvent[];
  traceId?: string;
}

function inRange(d: string | null | undefined, start: string, end: string): boolean {
  if (!d) return false;
  return d >= start && d <= end;
}

function daysBetweenInclusive(start: string, end: string): number {
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  return Math.max(1, Math.floor((e - s) / 86_400_000) + 1);
}

/**
 * Avalia um orçamento (mensal, trimestral ou anual) por envelopes, calculando ritmo de consumo,
 * projeção de encerramento sem dupla contagem e folga orçamentária para o SafeToSpend.
 */
export function evaluateBudget(input: EvaluateBudgetInput): EngineResult<BudgetEvaluationReport> {
  const {
    today,
    periodStart,
    periodEnd,
    budget,
    categories,
    transactions,
    installments,
    recurrences,
    seasonalEvents,
    traceId = `bie-${periodStart}`,
  } = input;

  const activeTx = transactions.filter((t) => t.status !== "cancelled" && t.status !== "reversed" && t.status !== "draft");
  const totalDays = daysBetweenInclusive(periodStart, periodEnd);
  const effectiveToday = today < periodStart ? periodStart : today > periodEnd ? periodEnd : today;
  const elapsedDays = daysBetweenInclusive(periodStart, effectiveToday);
  const remainingDays = Math.max(0, totalDays - elapsedDays);

  // Mapear realizados e comprometidos por categoria
  const realizedByCat = new Map<string, Cents>();
  const committedByCat = new Map<string, Cents>();
  const txCategoryById = new Map<string, string>();

  for (const t of activeTx) {
    if (t.categoryId) txCategoryById.set(t.id, t.categoryId);
    const catId = t.categoryId ?? "cat-outros";
    const refDate = t.dueDate ?? t.purchaseDate;

    if (t.status === "posted" && inRange(t.purchaseDate, periodStart, periodEnd)) {
      if (t.kind === "expense" || t.kind === "fee_or_interest") {
        realizedByCat.set(catId, (realizedByCat.get(catId) ?? 0n) + t.amountCents);
      } else if (t.kind === "refund" || t.kind === "chargeback" || t.kind === "cancellation") {
        realizedByCat.set(catId, (realizedByCat.get(catId) ?? 0n) - t.amountCents);
      }
    } else if (t.status === "planned" && inRange(refDate, periodStart, periodEnd)) {
      if (t.kind === "expense" || t.kind === "fee_or_interest" || t.kind === "debt_principal") {
        committedByCat.set(catId, (committedByCat.get(catId) ?? 0n) + t.amountCents);
      }
    }
  }

  // Parcelas de cartão no período entram na categoria da compra original sem duplicar
  for (const inst of installments) {
    if (inst.status === "reversed" || !inRange(inst.dueDate, periodStart, periodEnd)) continue;
    const catId = txCategoryById.get(inst.transactionId) ?? "cat-outros";
    if (inst.status === "paid") {
      realizedByCat.set(catId, (realizedByCat.get(catId) ?? 0n) + inst.amountCents);
    } else {
      committedByCat.set(catId, (committedByCat.get(catId) ?? 0n) + inst.amountCents);
    }
  }

  // Recorrências não materializadas dentro do período
  const materializedRecIds = new Set(
    activeTx.filter((t) => t.recurringId && inRange(t.dueDate ?? t.purchaseDate, periodStart, periodEnd)).map((t) => t.recurringId!),
  );
  for (const occ of expandRecurrencesInWindow(recurrences, periodStart, periodEnd)) {
    if (materializedRecIds.has(occ.recurringId) || occ.kind !== "expense") continue;
    const catId = occ.categoryId ?? "cat-outros";
    committedByCat.set(catId, (committedByCat.get(catId) ?? 0n) + occ.amountCents);
  }

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const seasonalProvisionTotalCents = sumCents(
    seasonalEvents.filter((s) => s.isActive).map((s) => s.monthlyProvisionCents),
  );

  const envelopeDefs = budget?.categories.length
    ? budget.categories
    : Array.from(new Set([...realizedByCat.keys(), ...committedByCat.keys()])).map((catId) => {
        const cat = categoryMap.get(catId);
        return {
          id: `auto-${catId}`,
          categoryId: catId,
          envelopeName: cat?.name ?? "Outros",
          plannedCents: 0n,
          isSeasonalProvision: false,
          isContinuous: cat?.managementClass === "flexible" || cat?.managementClass === "adjustable",
        };
      });

  const envelopes: EnvelopeEvaluation[] = envelopeDefs.map((env) => {
    const cat = categoryMap.get(env.categoryId);
    const realizedCents = maxCents(0n, realizedByCat.get(env.categoryId) ?? 0n);
    const committedCents = committedByCat.get(env.categoryId) ?? 0n;
    const consumedTotal = realizedCents + committedCents;
    const remainingCents = env.plannedCents - consumedTotal;
    const overspentCents = remainingCents < 0n ? -remainingCents : 0n;

    // Burn rate conforme natureza da categoria (evita extrapolação irreal em início de mês ou despesa pontual)
    let projectedEndCents = consumedTotal;
    if (env.isContinuous && remainingDays > 0 && elapsedDays >= 3 && realizedCents > 0n) {
      const extrapolatedVariable = divideAndRound(
        realizedCents * BigInt(totalDays),
        BigInt(elapsedDays),
        "HALF_UP",
      );
      projectedEndCents = maxCents(consumedTotal, extrapolatedVariable + committedCents);
    }

    const utilizationPercent =
      env.plannedCents > 0n
        ? Number((consumedTotal * 10_000n) / env.plannedCents) / 100
        : null;

    let status: EnvelopeStatus = "healthy";
    if (env.plannedCents === 0n) {
      status = consumedTotal > 0n ? "exceeded" : "zero_budget";
    } else if (overspentCents > 0n) {
      status = "exceeded";
    } else if (
      (utilizationPercent !== null && utilizationPercent >= 80) ||
      projectedEndCents > env.plannedCents
    ) {
      status = "attention";
    }

    return {
      categoryId: env.categoryId,
      envelopeName: env.envelopeName,
      managementClass: cat?.managementClass ?? "flexible",
      isProtected: cat?.isProtected ?? false,
      isSeasonalProvision: env.isSeasonalProvision,
      plannedCents: env.plannedCents,
      realizedCents,
      committedCents,
      remainingCents,
      overspentCents,
      utilizationPercent,
      projectedEndCents,
      status,
    };
  });

  const totalPlannedExpensesCents = sumCents(envelopes.map((e) => e.plannedCents));
  const totalRealizedExpensesCents = sumCents(envelopes.map((e) => e.realizedCents));
  const totalCommittedFutureCents = sumCents(envelopes.map((e) => e.committedCents));
  const totalProjectedEndCents = sumCents(envelopes.map((e) => e.projectedEndCents));

  const plannedIncomeCents = budget?.plannedIncomeCents ?? 0n;
  const safetyMarginCents = budget?.safetyMarginCents ?? 0n;
  const plannedSurplusOrDeficitCents =
    plannedIncomeCents - totalPlannedExpensesCents - safetyMarginCents;

  // Folga orçamentária só existe quando o orçamento está aprovado
  let approvedBudgetSlackCents: Cents | null = null;
  if (budget && budget.status === "approved") {
    const remainingAcrossEnvelopes = sumCents(envelopes.map((e) => e.remainingCents));
    // Se orçamento planejou déficit, restringe imediatamente a folga; estouros em uma categoria reduzem a folga global
    const deficitAdjustment = plannedSurplusOrDeficitCents < 0n ? plannedSurplusOrDeficitCents : 0n;
    approvedBudgetSlackCents = maxCents(0n, remainingAcrossEnvelopes + deficitAdjustment);
  }

  const rebalanceSuggestions: string[] = [];
  if (plannedSurplusOrDeficitCents < 0n) {
    const flexTotal = sumCents(
      envelopes.filter((e) => !e.isProtected && e.managementClass === "flexible").map((e) => e.plannedCents),
    );
    rebalanceSuggestions.push(
      `Déficit planejado identificado. Há categorias flexíveis somando ${flexTotal.toString()} centavos que podem ser revisadas sem cortar itens protegidos.`,
    );
  }
  for (const env of envelopes) {
    if (env.status === "exceeded" && env.plannedCents > 0n) {
      rebalanceSuggestions.push(
        `Envelope "${env.envelopeName}" ultrapassou o limite planejado; considere remanejar de categorias flexíveis com saldo restante.`,
      );
    }
  }

  return {
    meta: {
      engineId: "bie.budget",
      version: BIE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: budget?.status === "approved" ? "planned" : "estimated",
      coverageRatio: budget ? 1 : 0.4,
      assumptions: [
        "Despesas contínuas utilizam projeção por ritmo após 3 dias decorridos; despesas pontuais usam comprometimento explícito.",
        "Provisões sazonais representam reservas mensais planejadas e não despesas pagas no caixa.",
        "Propostas de rebalanceamento nunca são aplicadas automaticamente.",
      ],
      limitations: [
        !budget ? "Nenhum orçamento cadastrado para o período; exibindo realizado e comprometido sem limites definidos." : "",
      ].filter(Boolean),
      traceId,
    },
    data: {
      budgetId: budget?.id ?? null,
      periodType: budget?.periodType ?? "monthly",
      periodStart,
      periodEnd,
      isApproved: budget?.status === "approved",
      plannedIncomeCents,
      totalPlannedExpensesCents,
      seasonalProvisionTotalCents,
      totalRealizedExpensesCents,
      totalCommittedFutureCents,
      totalProjectedEndCents,
      plannedSurplusOrDeficitCents,
      approvedBudgetSlackCents,
      envelopes,
      rebalanceSuggestions,
    },
  };
}

/**
 * Gera proposta inicial de orçamento adaptada à realidade registrada (sem impor regra fixa 50/30/20).
 */
export function generateAdaptiveBudgetProposal(params: {
  expectedMonthlyIncomeCents: Cents;
  categories: readonly Category[];
  historicalMonthlyAverageByCat: Record<string, Cents>;
  seasonalEvents: readonly SeasonalEvent[];
  safetyMarginPercentBps?: bigint; // default 500 bps = 5%
}): {
  plannedIncomeCents: Cents;
  safetyMarginCents: Cents;
  suggestedEnvelopes: Array<{
    categoryId: string;
    envelopeName: string;
    plannedCents: Cents;
    isSeasonalProvision: boolean;
    isContinuous: boolean;
  }>;
  hasStructuralDeficit: boolean;
} {
  const {
    expectedMonthlyIncomeCents,
    categories,
    historicalMonthlyAverageByCat,
    seasonalEvents,
    safetyMarginPercentBps = 500n,
  } = params;

  const safetyMarginCents = divideAndRound(
    expectedMonthlyIncomeCents * safetyMarginPercentBps,
    10_000n,
    "HALF_EVEN",
  );
  const seasonalByCat = new Map<string, Cents>();
  for (const s of seasonalEvents) {
    if (!s.isActive) continue;
    const key = s.categoryId ?? "cat-outros";
    seasonalByCat.set(key, (seasonalByCat.get(key) ?? 0n) + s.monthlyProvisionCents);
  }

  const expenseCats = categories.filter((c) => c.kind === "expense");
  const rawEnvelopes = expenseCats.map((c) => {
    const hist = historicalMonthlyAverageByCat[c.id] ?? 0n;
    const seasonal = seasonalByCat.get(c.id) ?? 0n;
    return {
      categoryId: c.id,
      envelopeName: c.name,
      plannedCents: hist + seasonal,
      isSeasonalProvision: seasonal > 0n,
      isContinuous: c.managementClass === "flexible" || c.managementClass === "adjustable",
    };
  });

  const nonZero = rawEnvelopes.filter((e) => e.plannedCents > 0n);
  const totalRequested = sumCents(nonZero.map((e) => e.plannedCents));
  const spendable = maxCents(0n, expectedMonthlyIncomeCents - safetyMarginCents);

  return {
    plannedIncomeCents: expectedMonthlyIncomeCents,
    safetyMarginCents,
    suggestedEnvelopes: nonZero.length > 0 ? nonZero : rawEnvelopes.slice(0, 6),
    hasStructuralDeficit: totalRequested > spendable,
  };
}
