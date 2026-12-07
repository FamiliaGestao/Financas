import { maxCents, sumCents, type Cents } from "@/domain/money";
import type {
  CostCreepFinding,
  DataQualityReport,
  DetectedRecurrence,
  FinancialGoal,
  FinancialHealthScoreResult,
  FinancialReserve,
  GoalImpactSimulation,
  RecommendationFeedbackRecord,
  RecommendationItem,
  RecommendationPriorityTier,
  RecommendationStatus,
  SavingsOpportunity,
  Visibility,
} from "@/domain/types";
import type { BudgetEvaluationReport } from "@/engines/bie/budget";
import type { EngineResult } from "@/engines/contracts";
import type { DebtManagementReport } from "@/engines/dme/debt";
import type { SafeToSpendReport } from "@/engines/safe-to-spend/safe-to-spend";

export const RE_VERSION = "re-v1.0.0";

export interface RecommendationReport {
  recommendations: RecommendationItem[];
  activeRecommendations: RecommendationItem[];
  suppressedRejectedCount: number;
  goalAllocationsSummary: Array<{
    goalId: string;
    goalName: string;
    allocatedMonthlySavingCents: Cents;
    simulatedMonthsSaved: number | null;
  }>;
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

const TIER_RANK: Record<RecommendationPriorityTier, number> = {
  critical: 1,
  intermediate: 2,
  strategic: 3,
};

/**
 * Simula o impacto das oportunidades consolidadas sobre metas ativas em ordem de prioridade,
 * deduzindo o pool já alocado para nunca contabilizar a mesma economia em múltiplas metas (C13).
 */
export function simulateGoalImpactsWithoutDoubleCounting(params: {
  goals: readonly FinancialGoal[];
  consolidatedMonthlySavingCents: Cents;
}): {
  impactByGoalId: Map<string, GoalImpactSimulation>;
  allocationsSummary: Array<{
    goalId: string;
    goalName: string;
    allocatedMonthlySavingCents: Cents;
    simulatedMonthsSaved: number | null;
  }>;
} {
  const impactByGoalId = new Map<string, GoalImpactSimulation>();
  const allocationsSummary: Array<{
    goalId: string;
    goalName: string;
    allocatedMonthlySavingCents: Cents;
    simulatedMonthsSaved: number | null;
  }> = [];

  let remainingPoolCents = maxCents(0n, params.consolidatedMonthlySavingCents);
  const activeGoals = params.goals
    .filter((g) => g.status === "active")
    .slice()
    .sort((a, b) => a.priority - b.priority);

  for (const goal of activeGoals) {
    const remainingTarget = maxCents(0n, goal.targetCents - goal.allocatedCents);
    if (remainingTarget <= 0n || remainingPoolCents <= 0n) {
      continue;
    }

    const currentMonthly = goal.plannedMonthlyContributionCents ?? 0n;
    // Aloca no máximo o que falta ou a parcela disponível do pool sem duplicar para outra meta
    const allocationCap = remainingTarget;
    const allocatedSaving = remainingPoolCents < allocationCap ? remainingPoolCents : allocationCap;
    if (allocatedSaving <= 0n) continue;

    remainingPoolCents -= allocatedSaving;

    const currentMonthsRemaining =
      currentMonthly > 0n
        ? Number((remainingTarget + currentMonthly - 1n) / currentMonthly)
        : null;
    const newMonthly = currentMonthly + allocatedSaving;
    const simulatedMonthsRemaining =
      newMonthly > 0n ? Number((remainingTarget + newMonthly - 1n) / newMonthly) : null;
    const monthsSaved =
      currentMonthsRemaining !== null && simulatedMonthsRemaining !== null
        ? Math.max(0, currentMonthsRemaining - simulatedMonthsRemaining)
        : null;

    const sim: GoalImpactSimulation = {
      goalId: goal.id,
      goalName: goal.name,
      allocatedMonthlySavingCents: allocatedSaving,
      currentMonthsRemaining,
      simulatedMonthsRemaining,
      monthsSaved,
      isSimulatedOnly: true,
    };
    impactByGoalId.set(goal.id, sim);
    allocationsSummary.push({
      goalId: goal.id,
      goalName: goal.name,
      allocatedMonthlySavingCents: allocatedSaving,
      simulatedMonthsSaved: monthsSaved,
    });
  }

  return { impactByGoalId, allocationsSummary };
}

/**
 * Motor 09 — Recommendation Engine (re-v1.0.0).
 * Centraliza e prioriza recomendações de todos os motores (risco/caixa > ajuste intermediário > estratégico),
 * aplica deduplicação por dedupKey, respeita feedback e rejeições até mudança relevante de dados (C11, C13, C17).
 */
export function runRecommendationEngine(params: {
  today: string;
  householdId: string;
  ownerUserId: string;
  visibility: Visibility;
  dataFingerprint: string;
  dataQuality: DataQualityReport;
  safeToSpend: SafeToSpendReport;
  safeToSpendLimitations?: string[];
  budgetReport: BudgetEvaluationReport | null;
  debtReport: DebtManagementReport;
  hasHighCostDebt?: boolean;
  fhs: FinancialHealthScoreResult;
  opportunities: readonly SavingsOpportunity[];
  consolidatedMonthlyPotentialCents: Cents;
  detectedRecurrences: readonly DetectedRecurrence[];
  costCreepFindings: readonly CostCreepFinding[];
  goals: readonly FinancialGoal[];
  reserves: readonly FinancialReserve[];
  feedbackHistory?: readonly RecommendationFeedbackRecord[];
  existingRecommendations?: readonly RecommendationItem[];
  traceId?: string;
}): EngineResult<RecommendationReport> {
  const {
    today,
    householdId,
    ownerUserId,
    visibility,
    dataFingerprint,
    dataQuality,
    safeToSpend,
    safeToSpendLimitations = [],
    budgetReport,
    debtReport,
    hasHighCostDebt = false,
    fhs,
    opportunities,
    consolidatedMonthlyPotentialCents,
    detectedRecurrences,
    costCreepFindings,
    goals,
    reserves,
    feedbackHistory = [],
    existingRecommendations = [],
    traceId = "re-eval",
  } = params;

  const validUntil = addDaysIso(today, 30);
  const candidateMap = new Map<string, Omit<RecommendationItem, "status" | "snoozeUntil">>();

  const { impactByGoalId, allocationsSummary } = simulateGoalImpactsWithoutDoubleCounting({
    goals,
    consolidatedMonthlySavingCents: consolidatedMonthlyPotentialCents,
  });
  const topGoalSim = allocationsSummary.length > 0 ? impactByGoalId.get(allocationsSummary[0]!.goalId) ?? null : null;

  const addCandidate = (
    item: Omit<RecommendationItem, "id" | "householdId" | "engineVersion" | "status" | "snoozeUntil" | "dataFingerprint" | "visibility" | "ownerUserId">,
  ) => {
    const existing = candidateMap.get(item.dedupKey);
    if (existing && existing.priorityScore >= item.priorityScore) {
      return;
    }
    candidateMap.set(item.dedupKey, {
      ...item,
      id: `rec-${item.dedupKey}`,
      householdId,
      engineVersion: RE_VERSION,
      dataFingerprint,
      visibility,
      ownerUserId,
    });
  };

  // --- PRIORIDADE MÁXIMA (critical) ---
  if (safeToSpend.overdueObligationsCents > 0n) {
    addCandidate({
      sourceEngine: "fce",
      priorityTier: "critical",
      priorityScore: 990,
      dedupKey: "crit-overdue-obligations",
      title: "Regularizar obrigações vencidas prioritárias",
      summary: `Há R$ ${(Number(safeToSpend.overdueObligationsCents) / 100).toFixed(2)} em compromissos vencidos impactando o cálculo seguro.`,
      suggestedAction: "Quitar ou renegociar os vencimentos em aberto antes de assumir novos gastos.",
      potentialMonthlyCents: 0n,
      confidence: "high",
      validUntil,
      linkedOpportunityId: null,
      goalImpact: null,
      evidence: [`Obrigações vencidas acumuladas: R$ ${(Number(safeToSpend.overdueObligationsCents) / 100).toFixed(2)}.`],
      limitations: [],
    });
  }

  const cashRisk = maxCents(
    safeToSpend.untilNextIncome.cashDeficitRiskCents,
    safeToSpend.untilEndOfMonth.cashDeficitRiskCents,
  );
  if (cashRisk > 0n) {
    addCandidate({
      sourceEngine: "cffe",
      priorityTier: "critical",
      priorityScore: 960,
      dedupKey: "crit-cash-deficit-risk",
      title: "Proteger o caixa contra saldo negativo projetado",
      summary: `Projeção indica risco de déficit de até R$ ${(Number(cashRisk) / 100).toFixed(2)} no horizonte atual.`,
      suggestedAction: "Segurar gastos flexíveis até a próxima receita confirmada e revisar saídas programadas.",
      potentialMonthlyCents: cashRisk,
      confidence: "high",
      validUntil,
      linkedOpportunityId: null,
      goalImpact: null,
      evidence: [
        `Menor saldo projetado negativo no período (${safeToSpend.untilEndOfMonth.firstRiskDate ?? "mês atual"}).`,
      ],
      limitations: safeToSpendLimitations,
    });
  }

  if (hasHighCostDebt) {
    addCandidate({
      sourceEngine: "dme",
      priorityTier: "critical",
      priorityScore: 940,
      dedupKey: "crit-high-cost-debt",
      title: "Priorizar saída de dívida cara (rotativo / cheque especial)",
      summary: "Dívida de juros elevados ativa gera risco contínuo de corrosão de renda e trava o FHS em no máximo 55.",
      suggestedAction: "Simular substituição por linha de menor CET ou plano Avalanche no módulo de Dívidas.",
      potentialMonthlyCents: debtReport.totalMonthlyInstallmentsCents,
      confidence: "high",
      validUntil,
      linkedOpportunityId: null,
      goalImpact: null,
      evidence: ["Dívida ativa do tipo rotativo de cartão ou cheque especial identificada."],
      limitations: [],
    });
  }

  // --- PRIORIDADE INTERMEDIÁRIA (intermediate) ---
  for (const opp of opportunities) {
    const isFeeOrOverrun = opp.ruleId === "SIE_FEES_AND_INTEREST" || opp.ruleId === "SIE_BUDGET_OVERRUN";
    const tier: RecommendationPriorityTier =
      isFeeOrOverrun || opp.ruleId === "SIE_POSSIBLE_DUPLICATE" || opp.ruleId === "SIE_COST_CREEP"
        ? "intermediate"
        : "strategic";

    const scoreBase = tier === "intermediate" ? 720 : 420;
    const impactBonus = Math.min(150, Number(opp.monthlyPotentialCents / 1000n));

    addCandidate({
      sourceEngine: "sie",
      priorityTier: tier,
      priorityScore: scoreBase + impactBonus,
      dedupKey: `opp-${opp.idempotencyKey}`,
      title: opp.title,
      summary: `${opp.suggestedAction} Potencial estimado: R$ ${(Number(opp.monthlyPotentialCents) / 100).toFixed(2)}/mês.`,
      suggestedAction: opp.suggestedAction,
      potentialMonthlyCents: opp.monthlyPotentialCents,
      confidence: opp.confidence,
      validUntil: opp.validUntil,
      linkedOpportunityId: opp.id,
      goalImpact: tier === "strategic" ? topGoalSim : null,
      evidence: opp.evidence,
      limitations: opp.assumptions,
    });
  }

  if (budgetReport && budgetReport.envelopes.some((e) => e.status === "exceeded") && opportunities.every((o) => o.ruleId !== "SIE_BUDGET_OVERRUN")) {
    const exceeded = budgetReport.envelopes.filter((e) => e.status === "exceeded");
    addCandidate({
      sourceEngine: "bie",
      priorityTier: "intermediate",
      priorityScore: 680,
      dedupKey: "int-budget-rebalance",
      title: "Reequilibrar envelopes orçamentários excedidos",
      summary: `${exceeded.length} envelope(s) ultrapassaram o limite planejado no ciclo atual.`,
      suggestedAction: "Realocar margem de categorias flexíveis no módulo Planejamento (nunca automático).",
      potentialMonthlyCents: sumCents(exceeded.map((e) => e.overspentCents)),
      confidence: "high",
      validUntil,
      linkedOpportunityId: null,
      goalImpact: null,
      evidence: exceeded.map(
        (e) => `${e.envelopeName}: ${e.utilizationPercent !== null ? `${e.utilizationPercent.toFixed(0)}%` : "acima"} utilizado.`,
      ),
      limitations: [],
    });
  }

  const totalReserves = sumCents(reserves.map((r) => r.balanceCents));
  if (dataQuality.observationCount > 0 && totalReserves === 0n) {
    addCandidate({
      sourceEngine: "fhe",
      priorityTier: "intermediate",
      priorityScore: 660,
      dedupKey: "int-build-initial-reserve",
      title: "Iniciar reserva de segurança protegida",
      summary: "Não há saldo alocado em reserva protegida fora do fluxo diário.",
      suggestedAction: "Criar uma reserva dedicada no módulo Objetivos e iniciar aportes graduais.",
      potentialMonthlyCents: 0n,
      confidence: "high",
      validUntil,
      linkedOpportunityId: null,
      goalImpact: topGoalSim,
      evidence: [`FHS atual: ${fhs.score ?? "Indisponível"} (${fhs.status}).`],
      limitations: [],
    });
  }

  // --- PRIORIDADE ESTRATÉGICA (strategic) ---
  const pendingRecs = detectedRecurrences.filter((r) => r.confirmationStatus === "detected");
  if (pendingRecs.length > 0 && dataQuality.observationCount > 0) {
    addCandidate({
      sourceEngine: "fie",
      priorityTier: "strategic",
      priorityScore: 390,
      dedupKey: "strat-confirm-recurrences",
      title: `Confirmar ${pendingRecs.length} recorrência(s) identificada(s)`,
      summary: "Confirmar ou descartar padrões periódicos melhora a precisão do fluxo futuro e das previsões.",
      suggestedAction: "Revisar os padrões detectados na aba Padrões de consumo.",
      potentialMonthlyCents: 0n,
      confidence: "medium",
      validUntil,
      linkedOpportunityId: null,
      goalImpact: null,
      evidence: pendingRecs.slice(0, 3).map((r) => `${r.normalizedMerchant} (${r.frequency})`),
      limitations: ["Recorrências não são convertidas automaticamente em obrigações."],
    });
  }

  if (costCreepFindings.length > 0 && opportunities.every((o) => o.ruleId !== "SIE_COST_CREEP")) {
    const first = costCreepFindings[0]!;
    addCandidate({
      sourceEngine: "fie",
      priorityTier: "strategic",
      priorityScore: 360,
      dedupKey: `strat-cost-creep-${first.normalizedMerchant.toLowerCase().replace(/\s+/g, "-")}`,
      title: `Acompanhar elevação gradual em ${first.normalizedMerchant}`,
      summary: `Valor médio subiu +${first.percentageIncrease.toFixed(1)}% entre os períodos analisados.`,
      suggestedAction: "Avaliar alternativa ou revisar frequência do serviço.",
      potentialMonthlyCents: first.deltaCents,
      confidence: "medium",
      validUntil,
      linkedOpportunityId: null,
      goalImpact: null,
      evidence: first.evidence,
      limitations: [first.disclaimer],
    });
  }

  if (dataQuality.uncategorizedCount > 0) {
    addCandidate({
      sourceEngine: "data-quality",
      priorityTier: "strategic",
      priorityScore: 320,
      dedupKey: "strat-categorize-gaps",
      title: "Categorizar lançamentos sem classificação",
      summary: `${dataQuality.uncategorizedCount} movimentação(ões) sem categoria reduzem a confiabilidade do FHS e das oportunidades.`,
      suggestedAction: "Atribuir categoria em Movimentações para fortalecer a inteligência adaptativa.",
      potentialMonthlyCents: 0n,
      confidence: "high",
      validUntil,
      linkedOpportunityId: null,
      goalImpact: null,
      evidence: [`Taxa atual de categorização: ${(dataQuality.categorizedRatio * 100).toFixed(0)}%.`],
      limitations: [],
    });
  }

  // Aplicar feedback / ciclo de vida (C11)
  const existingByDedup = new Map(existingRecommendations.map((r) => [r.dedupKey, r]));
  const latestFeedbackByRecId = new Map<string, RecommendationFeedbackRecord>();
  for (const fb of feedbackHistory) {
    const prev = latestFeedbackByRecId.get(fb.recommendationId);
    if (!prev || fb.createdAt >= prev.createdAt) {
      latestFeedbackByRecId.set(fb.recommendationId, fb);
    }
  }

  let suppressedRejectedCount = 0;
  const recommendations: RecommendationItem[] = [];

  for (const cand of candidateMap.values()) {
    const prevRec = existingByDedup.get(cand.dedupKey);
    const latestFb = latestFeedbackByRecId.get(cand.id);
    let status: RecommendationStatus = prevRec?.status ?? "open";
    const snoozeUntil = prevRec?.snoozeUntil ?? null;

    if (latestFb) {
      if (latestFb.action === "rejected" || latestFb.action === "not_applicable") {
        if (latestFb.dataFingerprint === dataFingerprint) {
          status = "rejected";
        } else {
          // Mudança relevante nos dados reabre elegibilidade
          status = "open";
        }
      } else if (latestFb.action === "accepted") {
        if (status === "open" || status === "snoozed" || status === "rejected") {
          status = "accepted";
        }
      } else if (latestFb.action === "snoozed") {
        status = snoozeUntil && today > snoozeUntil ? "open" : "snoozed";
      } else if (latestFb.action === "review_requested") {
        status = "open";
      }
    }

    if (status === "rejected" || status === "snoozed") {
      suppressedRejectedCount += 1;
    }

    recommendations.push({
      ...cand,
      status,
      snoozeUntil,
    });
  }

  recommendations.sort((a, b) => {
    const tierDiff = TIER_RANK[a.priorityTier] - TIER_RANK[b.priorityTier];
    if (tierDiff !== 0) return tierDiff;
    return b.priorityScore - a.priorityScore;
  });

  const activeRecommendations = recommendations.filter(
    (r) => r.status !== "rejected" && r.status !== "expired" && r.status !== "snoozed",
  );

  return {
    meta: {
      engineId: "re",
      version: RE_VERSION,
      computedAt: today,
      dataNature: dataQuality.observationCount === 0 ? "unavailable" : "realized",
      coverageRatio: dataQuality.coverageRatio,
      assumptions: [
        "Riscos críticos de caixa e obrigações vencidas precedem qualquer otimização estratégica.",
        "Recomendações rejeitadas permanecem ocultas até alteração material da base financeira.",
        "Economia potencial é alocada sequencialmente nas metas ativas sem dupla contagem.",
      ],
      limitations: dataQuality.limitations,
      traceId,
    },
    data: {
      recommendations,
      activeRecommendations,
      suppressedRejectedCount,
      goalAllocationsSummary: allocationsSummary,
    },
  };
}
