import { maxCents, sumCents, type Cents } from "@/domain/money";
import type {
  Budget,
  DataQualityReport,
  Debt,
  FhsDimensionResult,
  FinancialGoal,
  FinancialHealthScoreResult,
  FinancialReserve,
  FinancialTransaction,
  IncomeSource,
  StabilizationStageId,
  StabilizationStageResult,
  Visibility,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import type { BudgetEvaluationReport } from "@/engines/bie/budget";
import type { AccountWithBalance, SafeToSpendReport } from "@/engines/safe-to-spend/safe-to-spend";

export const FHE_VERSION = "fhe-v1.0.0";

export const FHS_EDUCATIONAL_DISCLAIMER =
  "O FHS é um indicador educacional interno, experimental, e não constitui score de crédito ou certificação financeira.";

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function interpolateLinear(
  value: number,
  lowVal: number,
  lowScore: number,
  highVal: number,
  highScore: number,
): number {
  if (highVal === lowVal) return highScore;
  const t = Math.max(0, Math.min(1, (value - lowVal) / (highVal - lowVal)));
  return clampScore(lowScore + t * (highScore - lowScore));
}

export interface StabilizationInputs {
  hasBasicVisibility: boolean;
  monthlyIncomeCents: Cents;
  monthlyExpenseCents: Cents;
  overdueObligationsCents: Cents;
  cashDeficitRiskCents: Cents;
  hasNegativeCheckingBalance: boolean;
  hasHighCostDebt: boolean; // rotativo / cheque especial
  debtCommitmentRatio: number; // 0..1+
  essentialCoverageMonths: number; // reserva / essencial mensal
  monthlySavingsRate: number; // (renda - despesa_real) / renda
  hasActiveViableGoal: boolean;
  previousStage?: StabilizationStageId | null;
}

const STAGE_ORDER: Record<StabilizationStageId, 1 | 2 | 3 | 4 | 5> = {
  conhecimento: 1,
  equilibrio: 2,
  seguranca: 3,
  crescimento: 4,
  prosperidade_sustentavel: 5,
};

/**
 * Avalia os 5 estágios da Jornada de Estabilização Financeira (Seção 11).
 * Baseia-se em condições observadas reais — nunca promove apenas pelo FHS — e permite regressão não punitiva.
 */
export function evaluateStabilizationStage(input: StabilizationInputs): StabilizationStageResult {
  const positiveBalance =
    input.monthlyIncomeCents > 0n &&
    input.monthlyExpenseCents <= input.monthlyIncomeCents &&
    input.overdueObligationsCents === 0n &&
    input.cashDeficitRiskCents === 0n &&
    !input.hasNegativeCheckingBalance;

  const emergencyReserveReady = input.essentialCoverageMonths >= 3;
  const reserveStrong = input.essentialCoverageMonths >= 6;
  const sustainableSavings = input.monthlySavingsRate >= 0.1;
  const controlledDebts = !input.hasHighCostDebt && input.debtCommitmentRatio < 0.3;

  let stage: StabilizationStageId = "conhecimento";
  const metCriteria: string[] = [];
  const pendingCriteria: string[] = [];
  const evidence: string[] = [];
  const nextActions: string[] = [];

  if (input.hasBasicVisibility) {
    metCriteria.push("Visibilidade inicial de contas, renda ou movimentações estabelecida.");
  } else {
    pendingCriteria.push("Registrar contas iniciais, renda de referência e despesas do ciclo.");
    nextActions.push("Cadastrar contas e primeiras movimentações reais.");
  }

  if (positiveBalance && !input.hasHighCostDebt) {
    stage = "equilibrio";
    metCriteria.push("Fluxo mensal equilibrado, sem atrasos essenciais ou déficit iminente.");
  } else {
    if (input.overdueObligationsCents > 0n || input.cashDeficitRiskCents > 0n) {
      pendingCriteria.push("Eliminar obrigações vencidas e risco de caixa negativo no horizonte atual.");
      nextActions.push("Regularizar vencimentos pendentes e proteger o fluxo até a próxima renda.");
    }
    if (input.hasHighCostDebt) {
      pendingCriteria.push("Quitar ou renegociar dívida cara (rotativo de cartão / cheque especial).");
      nextActions.push("Priorizar saída de rotativo/cheque especial no módulo de Dívidas.");
    }
    if (!positiveBalance && input.monthlyIncomeCents > 0n) {
      pendingCriteria.push("Fechar o período com despesas dentro da renda recorrente.");
    }
  }

  if (stage === "equilibrio" && emergencyReserveReady && controlledDebts) {
    stage = "seguranca";
    metCriteria.push(`Reserva de emergência cobre ~${input.essentialCoverageMonths.toFixed(1)} meses essenciais.`);
  } else if (stage === "equilibrio") {
    pendingCriteria.push("Construir reserva de segurança equivalente a pelo menos 3 meses essenciais.");
    nextActions.push("Direcionar excedente mensal para a reserva protegida.");
  }

  if (stage === "seguranca" && sustainableSavings && input.hasActiveViableGoal) {
    stage = "crescimento";
    metCriteria.push("Capacidade recorrente de economia ativa e metas com viabilidade positiva.");
  } else if (stage === "seguranca") {
    pendingCriteria.push("Manter capacidade recorrente de economia >= 10% e metas ativas viáveis.");
    nextActions.push("Definir metas de médio/longo prazo e automatizar aportes planejados.");
  }

  if (
    stage === "crescimento" &&
    reserveStrong &&
    input.monthlySavingsRate >= 0.2 &&
    input.debtCommitmentRatio < 0.15
  ) {
    stage = "prosperidade_sustentavel";
    metCriteria.push("Reserva sólida (>= 6 meses), baixo endividamento e poupança consistente >= 20%.");
  } else if (stage === "crescimento") {
    pendingCriteria.push("Ampliar reserva para >= 6 meses essenciais com comprometimento de dívidas < 15%.");
  }

  const stageNumber = STAGE_ORDER[stage];
  const prevNumber = input.previousStage ? STAGE_ORDER[input.previousStage] : null;
  const regressedFromPrevious = prevNumber !== null && stageNumber < prevNumber;

  const titles: Record<StabilizationStageId, { title: string; summary: string }> = {
    conhecimento: {
      title: "1. Conhecimento",
      summary: "Organizando a fotografia real da família sem pressa nem julgamento.",
    },
    equilibrio: {
      title: "2. Equilíbrio",
      summary: "Contas em dia, fluxo controlado e ausência de déficit imediato.",
    },
    seguranca: {
      title: "3. Segurança",
      summary: "Reserva de proteção formada e dívidas sob controle confortável.",
    },
    crescimento: {
      title: "4. Crescimento",
      summary: "Capacidade consistente de economizar e avançar projetos futuros.",
    },
    prosperidade_sustentavel: {
      title: "5. Prosperidade sustentável",
      summary: "Patrimônio em expansão com alta resiliência financeira familiar.",
    },
  };

  if (regressedFromPrevious) {
    evidence.push(
      `Ajuste de estágio (${input.previousStage} -> ${stage}) refletindo o momento financeiro atual para proteger a liquidez.`,
    );
  }
  evidence.push(`Cobertura de reserva: ${input.essentialCoverageMonths.toFixed(1)} meses essenciais.`);
  evidence.push(`Comprometimento com dívidas: ${(input.debtCommitmentRatio * 100).toFixed(1)}%.`);

  return {
    stage,
    stageNumber,
    title: titles[stage].title,
    summary: titles[stage].summary,
    regressedFromPrevious,
    metCriteria,
    pendingCriteria,
    evidence,
    nextActions:
      nextActions.length > 0
        ? nextActions
        : ["Manter o registro frequente e revisar metas mensalmente."],
  };
}

/**
 * Motor 08 — Financial Health Engine (fhe-v1.0.0).
 * Implementa FHS-v1.0 (0–100) com pesos fixos (25/20/20/15/10/10),
 * diferenciação Known/Unknown/Not Applicable, completude (<50% indisponível, 50-<85% preliminar, >=85% regular),
 * travas de risco (teto 59 e teto 55) e exclusão rigorosa de transferências internas na economia.
 */
export function computeFinancialHealthScore(params: {
  id: string;
  householdId: string;
  ownerUserId: string;
  visibility: Visibility;
  today: string;
  periodYear: number;
  periodMonth: number;
  accounts: readonly AccountWithBalance[];
  incomeSources: readonly IncomeSource[];
  transactions: readonly FinancialTransaction[];
  debts: readonly Debt[];
  reserves: readonly FinancialReserve[];
  goals: readonly FinancialGoal[];
  budget: Budget | null;
  budgetReport: BudgetEvaluationReport | null;
  safeToSpend: SafeToSpendReport;
  dataQuality: DataQualityReport;
  hasConfirmedNoDebts: boolean;
  essentialMonthlyEstimateCents: Cents | null;
  previousStage?: StabilizationStageId | null;
  traceId?: string;
}): EngineResult<FinancialHealthScoreResult> & { stageResult: StabilizationStageResult } {
  const {
    id,
    householdId,
    ownerUserId,
    visibility,
    today,
    periodYear,
    periodMonth,
    accounts,
    incomeSources,
    transactions,
    debts,
    reserves,
    goals,
    budget,
    budgetReport,
    safeToSpend,
    dataQuality,
    hasConfirmedNoDebts,
    essentialMonthlyEstimateCents,
    previousStage = null,
    traceId = "fhe-eval",
  } = params;

  const refYm =
    dataQuality.validFullMonths[dataQuality.validFullMonths.length - 1] ??
    `${String(periodYear).padStart(4, "0")}-${String(periodMonth).padStart(2, "0")}`;

  // Excluir rigorosamente transferências internas e movimentos de reserva (C10)
  const monthRealTxs = transactions.filter(
    (t) =>
      t.status === "posted" &&
      t.purchaseDate.slice(0, 7) === refYm &&
      t.kind !== "transfer" &&
      t.kind !== "reserve_contribution" &&
      t.kind !== "reserve_withdrawal" &&
      t.kind !== "opening_balance" &&
      t.kind !== "card_payment",
  );

  const monthIncomeCents = sumCents(
    monthRealTxs.filter((t) => t.kind === "income").map((t) => t.amountCents),
  );
  const expectedMonthlyIncomeCents = sumCents(
    incomeSources.filter((s) => s.isActive && s.defaultAmountCents !== null).map((s) => s.defaultAmountCents!),
  );
  const referenceIncomeCents = monthIncomeCents > 0n ? monthIncomeCents : expectedMonthlyIncomeCents;

  const monthExpenseCents = sumCents(
    monthRealTxs
      .filter((t) => t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest")
      .map((t) => t.amountCents),
  );
  const monthRefundsCents = sumCents(
    monthRealTxs
      .filter((t) => t.kind === "refund" || t.kind === "cancellation" || t.kind === "chargeback")
      .map((t) => t.amountCents),
  );
  const netMonthExpenseCents = maxCents(0n, monthExpenseCents - monthRefundsCents);

  // 1. Equilíbrio financeiro (25%)
  let eqDim: FhsDimensionResult;
  if (referenceIncomeCents <= 0n || (monthRealTxs.length === 0 && accounts.length === 0)) {
    eqDim = {
      key: "equilibrio_financeiro",
      label: "Equilíbrio financeiro",
      weightPercent: 25,
      availability: "unknown",
      rawScore: null,
      weightedContribution: null,
      evidence: "Renda ou movimentações do período insuficientes.",
    };
  } else {
    const balanceRatio =
      Number(referenceIncomeCents - netMonthExpenseCents) / Number(referenceIncomeCents);
    let raw = interpolateLinear(balanceRatio, -0.25, 10, 0.2, 100);
    if (safeToSpend.untilEndOfMonth.cashDeficitRiskCents > 0n) {
      raw = Math.min(raw, 40);
    }
    eqDim = {
      key: "equilibrio_financeiro",
      label: "Equilíbrio financeiro",
      weightPercent: 25,
      availability: "known",
      rawScore: raw,
      weightedContribution: (raw * 25) / 100,
      evidence: `Relação receitas vs despesas em ${refYm}: ${(balanceRatio * 100).toFixed(1)}%.`,
    };
  }

  // 2. Comprometimento com dívidas (20%)
  const activeDebts = debts.filter((d) => d.status === "active");
  const hasHighCostDebt = activeDebts.some(
    (d) => d.debtType === "card_revolving" || d.debtType === "overdraft",
  );
  const monthlyDebtInstallmentsCents = sumCents(
    activeDebts.map((d) => d.installmentAmountCents ?? 0n),
  );
  const debtCommitmentRatio =
    referenceIncomeCents > 0n
      ? Number(monthlyDebtInstallmentsCents) / Number(referenceIncomeCents)
      : activeDebts.length > 0
        ? 0.5
        : 0;

  let debtDim: FhsDimensionResult;
  if (activeDebts.length === 0 && !hasConfirmedNoDebts) {
    debtDim = {
      key: "comprometimento_dividas",
      label: "Comprometimento com dívidas",
      weightPercent: 20,
      availability: "unknown",
      rawScore: null,
      weightedContribution: null,
      evidence: "Sem dívidas cadastradas e ausência de dívidas ainda não confirmada.",
    };
  } else if (activeDebts.length === 0 && hasConfirmedNoDebts) {
    debtDim = {
      key: "comprometimento_dividas",
      label: "Comprometimento com dívidas",
      weightPercent: 20,
      availability: "known",
      rawScore: 100,
      weightedContribution: 20,
      evidence: "Ausência de dívidas confirmada pela família.",
    };
  } else {
    let raw = interpolateLinear(1 - debtCommitmentRatio, 0.4, 15, 0.95, 100);
    if (hasHighCostDebt) raw = Math.min(raw, 30);
    debtDim = {
      key: "comprometimento_dividas",
      label: "Comprometimento com dívidas",
      weightPercent: 20,
      availability: "known",
      rawScore: raw,
      weightedContribution: (raw * 20) / 100,
      evidence: `Comprometimento mensal estimado: ${(debtCommitmentRatio * 100).toFixed(1)}%.`,
    };
  }

  // 3. Reserva financeira (20%)
  const totalReserveCents = sumCents(reserves.map((r) => r.balanceCents));
  const essentialMonthlyBaseCents =
    essentialMonthlyEstimateCents && essentialMonthlyEstimateCents > 0n
      ? essentialMonthlyEstimateCents
      : netMonthExpenseCents > 0n
        ? netMonthExpenseCents
        : 0n;
  const essentialCoverageMonths =
    essentialMonthlyBaseCents > 0n
      ? Number(totalReserveCents) / Number(essentialMonthlyBaseCents)
      : 0;

  let resDim: FhsDimensionResult;
  if (essentialMonthlyBaseCents <= 0n || (accounts.length === 0 && reserves.length === 0)) {
    resDim = {
      key: "reserva_financeira",
      label: "Reserva financeira",
      weightPercent: 20,
      availability: "unknown",
      rawScore: null,
      weightedContribution: null,
      evidence: "Custo essencial mensal ou saldos de reserva insuficientes para dimensionar cobertura.",
    };
  } else {
    const raw = interpolateLinear(essentialCoverageMonths, 0, 15, 6, 100);
    resDim = {
      key: "reserva_financeira",
      label: "Reserva financeira",
      weightPercent: 20,
      availability: "known",
      rawScore: raw,
      weightedContribution: (raw * 20) / 100,
      evidence: `Reserva atual cobre ~${essentialCoverageMonths.toFixed(1)} mês(es) essenciais.`,
    };
  }

  // 4. Controle orçamentário (15%)
  let budDim: FhsDimensionResult;
  if (!budget || !budgetReport) {
    budDim = {
      key: "controle_orcamentario",
      label: "Controle orçamentário",
      weightPercent: 15,
      availability: "unknown",
      rawScore: null,
      weightedContribution: null,
      evidence: "Nenhum orçamento mensal cadastrado para comparar aderência.",
    };
  } else {
    const overruns = budgetReport.envelopes.filter((e) => e.status === "exceeded").length;
    const warningCount = budgetReport.envelopes.filter((e) => e.status === "attention").length;
    const totalEnv = Math.max(1, budgetReport.envelopes.length);
    const adherence = Math.max(0, 1 - (overruns * 0.35 + warningCount * 0.12) / Math.max(1, totalEnv / 2));
    const raw = clampScore(adherence * 100);
    budDim = {
      key: "controle_orcamentario",
      label: "Controle orçamentário",
      weightPercent: 15,
      availability: "known",
      rawScore: raw,
      weightedContribution: (raw * 15) / 100,
      evidence: `${budgetReport.envelopes.length} envelopes avaliados (${overruns} excedido(s), ${warningCount} em atenção).`,
    };
  }

  // 5. Capacidade de economia (10% — C10: apenas fluxo real novo, sem transferências internas)
  const monthlySavingsRate =
    referenceIncomeCents > 0n && monthRealTxs.length > 0
      ? Number(referenceIncomeCents - netMonthExpenseCents) / Number(referenceIncomeCents)
      : 0;

  let savDim: FhsDimensionResult;
  if (referenceIncomeCents <= 0n || monthRealTxs.length === 0) {
    savDim = {
      key: "capacidade_economia",
      label: "Capacidade de economia",
      weightPercent: 10,
      availability: "unknown",
      rawScore: null,
      weightedContribution: null,
      evidence: "Sem fluxo de receitas/despesas suficiente para medir poupança líquida real.",
    };
  } else {
    const raw = interpolateLinear(monthlySavingsRate, 0, 20, 0.25, 100);
    savDim = {
      key: "capacidade_economia",
      label: "Capacidade de economia",
      weightPercent: 10,
      availability: "known",
      rawScore: raw,
      weightedContribution: (raw * 10) / 100,
      evidence: `Poupança líquida observada (transferências excluídas): ${(monthlySavingsRate * 100).toFixed(1)}% da renda.`,
    };
  }

  // 6. Evolução dos objetivos (10% — Not Applicable quando não há metas ativas)
  const activeGoals = goals.filter((g) => g.status === "active");
  let goalDim: FhsDimensionResult;
  if (activeGoals.length === 0) {
    goalDim = {
      key: "evolucao_objetivos",
      label: "Evolução dos objetivos",
      weightPercent: 10,
      availability: "not_applicable",
      rawScore: null,
      weightedContribution: null,
      evidence: "Sem metas financeiras ativas cadastradas no momento (não penalizado).",
    };
  } else {
    const avgProgress =
      activeGoals.reduce((acc, g) => {
        const pct = g.targetCents > 0n ? Math.min(1, Number(g.allocatedCents) / Number(g.targetCents)) : 1;
        return acc + pct;
      }, 0) / activeGoals.length;
    const raw = clampScore(25 + avgProgress * 75);
    goalDim = {
      key: "evolucao_objetivos",
      label: "Evolução dos objetivos",
      weightPercent: 10,
      availability: "known",
      rawScore: raw,
      weightedContribution: (raw * 10) / 100,
      evidence: `${activeGoals.length} meta(s) ativa(s) com avanço médio de ${(avgProgress * 100).toFixed(0)}%.`,
    };
  }

  const dimensions: FhsDimensionResult[] = [eqDim, debtDim, resDim, budDim, savDim, goalDim];
  const applicableDims = dimensions.filter((d) => d.availability !== "not_applicable");
  const knownDims = applicableDims.filter((d) => d.availability === "known");

  const applicableWeight = applicableDims.reduce((acc, d) => acc + d.weightPercent, 0);
  const knownWeight = knownDims.reduce((acc, d) => acc + d.weightPercent, 0);
  const dimensionCoverage = applicableWeight > 0 ? knownWeight / applicableWeight : 0;
  const effectiveCoverage = Number(Math.min(dimensionCoverage, dataQuality.coverageRatio).toFixed(4));

  const hasNegativeChecking = accounts.some(
    (a) => !a.isArchived && a.accountKind !== "reserve" && a.calculatedBalanceCents < 0n,
  );
  const hasCashRisk =
    safeToSpend.overdueObligationsCents > 0n ||
    safeToSpend.untilEndOfMonth.cashDeficitRiskCents > 0n ||
    safeToSpend.untilNextIncome.cashDeficitRiskCents > 0n;

  const capReasons: string[] = [];
  let riskCapApplied: number | null = null;

  if (hasCashRisk) {
    riskCapApplied = 59;
    capReasons.push("Teto 59 aplicado: obrigação vencida ou risco iminente de caixa negativo.");
  }
  if (debtCommitmentRatio >= 0.4 || hasHighCostDebt || hasNegativeChecking) {
    riskCapApplied = riskCapApplied !== null ? Math.min(riskCapApplied, 55) : 55;
    capReasons.push(
      "Teto 55 aplicado: comprometimento com dívidas >= 40%, rotativo/cheque especial ativo ou conta em descoberto.",
    );
  }

  let status: FinancialHealthScoreResult["status"] = "unavailable";
  let uncappedScore: number | null = null;
  let finalScore: number | null = null;

  if (effectiveCoverage >= 0.5 && knownWeight > 0) {
    status = effectiveCoverage >= 0.85 ? "regular" : "preliminary";
    const weightedSum = knownDims.reduce((acc, d) => acc + (d.weightedContribution ?? 0), 0);
    uncappedScore = clampScore((weightedSum / knownWeight) * 100);
    finalScore = riskCapApplied !== null ? Math.min(uncappedScore, riskCapApplied) : uncappedScore;
  }

  const stageResult = evaluateStabilizationStage({
    hasBasicVisibility: accounts.length > 0 && (monthRealTxs.length > 0 || incomeSources.length > 0),
    monthlyIncomeCents: referenceIncomeCents,
    monthlyExpenseCents: netMonthExpenseCents,
    overdueObligationsCents: safeToSpend.overdueObligationsCents,
    cashDeficitRiskCents: safeToSpend.untilEndOfMonth.cashDeficitRiskCents,
    hasNegativeCheckingBalance: hasNegativeChecking,
    hasHighCostDebt,
    debtCommitmentRatio,
    essentialCoverageMonths,
    monthlySavingsRate,
    hasActiveViableGoal: activeGoals.length > 0 && monthlySavingsRate > 0,
    previousStage,
  });

  const positiveFactors = knownDims
    .filter((d) => (d.rawScore ?? 0) >= 70)
    .map((d) => `${d.label}: ${d.rawScore}/100 (${d.evidence})`);
  const attentionFactors = [
    ...capReasons,
    ...knownDims
      .filter((d) => (d.rawScore ?? 100) < 55)
      .map((d) => `${d.label}: ${d.rawScore}/100 (${d.evidence})`),
  ];
  const improvementOpportunities = dimensions
    .filter((d) => d.availability === "unknown" || (d.rawScore !== null && d.rawScore < 70))
    .map((d) =>
      d.availability === "unknown"
        ? `Completar dados de ${d.label} (${d.weightPercent}%).`
        : `Elevar ${d.label} (peso ${d.weightPercent}%).`,
    );

  const fhsResult: FinancialHealthScoreResult = {
    id,
    householdId,
    periodYear,
    periodMonth,
    engineVersion: FHE_VERSION,
    score: finalScore,
    uncappedScore,
    status,
    coverageRatio: effectiveCoverage,
    eligibleWeightPercent: applicableWeight,
    riskCapApplied,
    capReasons,
    stabilizationStage: stageResult.stage,
    dimensions,
    positiveFactors,
    attentionFactors,
    improvementOpportunities,
    educationalDisclaimer: FHS_EDUCATIONAL_DISCLAIMER,
    visibility,
    ownerUserId,
    createdAt: today,
  };

  return {
    meta: {
      engineId: "fhe",
      version: FHE_VERSION,
      computedAt: today,
      dataNature:
        status === "unavailable"
          ? "unavailable"
          : status === "preliminary"
            ? "estimated"
            : "realized",
      coverageRatio: effectiveCoverage,
      assumptions: [
        "Pesos fixos: Equilíbrio 25%, Dívidas 20%, Reserva 20%, Orçamento 15%, Economia 10%, Objetivos 10%.",
        "Travas de risco (59 e 55) impedem que reservas altas ocultem risco imediato de liquidez.",
      ],
      limitations: [
        ...dataQuality.limitations,
        ...(status === "unavailable"
          ? [`Cobertura de ${(effectiveCoverage * 100).toFixed(0)}% inferior ao mínimo de 50%.`]
          : []),
      ],
      traceId,
    },
    data: fhsResult,
    stageResult,
  };
}

/**
 * Compara dois resultados de FHS preservando integridade histórica entre versões metodológicas (C18).
 */
export function compareHistoricalFhs(
  current: FinancialHealthScoreResult,
  previous: FinancialHealthScoreResult | null,
): {
  comparable: boolean;
  deltaScore: number | null;
  note: string;
} {
  if (!previous || current.score === null || previous.score === null) {
    return {
      comparable: false,
      deltaScore: null,
      note: "Sem período anterior comparável disponível.",
    };
  }
  if (current.engineVersion !== previous.engineVersion) {
    return {
      comparable: false,
      deltaScore: null,
      note: `Metodologia distinta (${previous.engineVersion} vs ${current.engineVersion}): registro histórico preservado sem recálculo silencioso.`,
    };
  }
  const delta = current.score - previous.score;
  return {
    comparable: true,
    deltaScore: delta,
    note:
      delta > 0
        ? `Melhora de +${delta} ponto(s) sob a mesma metodologia (${current.engineVersion}).`
        : delta < 0
          ? `Variação de ${delta} ponto(s) sob a mesma metodologia (${current.engineVersion}).`
          : `Pontuação estável (${current.score}) sob ${current.engineVersion}.`,
  };
}
