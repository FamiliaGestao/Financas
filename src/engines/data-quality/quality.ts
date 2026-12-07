import { sumCents, type Cents } from "@/domain/money";
import type {
  Account,
  AnalyticalCapabilityId,
  CapabilityMaturity,
  DataQualityReport,
  FinancialTransaction,
  IncomeSource,
  MaturityLevel,
  MonthlyClosure,
  MonthlyCoverageSummary,
  ObservationNature,
  SeasonalEvent,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";

export const DATA_QUALITY_VERSION = "dq-v1.0.0";

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthRange(startYm: string, endYm: string): string[] {
  const [sy, sm] = startYm.split("-").map(Number);
  const [ey, em] = endYm.split("-").map(Number);
  const out: string[] = [];
  let y = sy!;
  let m = sm!;
  while (y < ey! || (y === ey! && m <= em!)) {
    out.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (out.length >= 48) break;
  }
  return out;
}

function buildCapabilityMaturity(params: {
  capability: AnalyticalCapabilityId;
  label: string;
  evidenceCount: number;
  fullMonthsAvailable: number;
  requiredEvidence: number;
  requiredFullMonths: number;
  reasonReady: string;
  reasonWaiting: string;
  levelWhenWaiting?: MaturityLevel;
  levelWhenReady?: MaturityLevel;
}): CapabilityMaturity {
  const ready =
    params.evidenceCount >= params.requiredEvidence &&
    params.fullMonthsAvailable >= params.requiredFullMonths;

  const level: MaturityLevel = ready
    ? (params.levelWhenReady ?? 3)
    : params.evidenceCount > 0 || params.fullMonthsAvailable > 0
      ? (params.levelWhenWaiting ?? 2)
      : 1;

  const levelLabels: Record<MaturityLevel, CapabilityMaturity["levelLabel"]> = {
    1: "Nível 1 — Conhecimento inicial",
    2: "Nível 2 — Reconhecimento comportamental",
    3: "Nível 3 — Inteligência preditiva",
    4: "Nível 4 — Inteligência estratégica",
  };

  return {
    capability: params.capability,
    label: params.label,
    level,
    levelLabel: levelLabels[level],
    evidenceCount: params.evidenceCount,
    fullMonthsAvailable: params.fullMonthsAvailable,
    readyForInference: ready,
    reason: ready ? params.reasonReady : params.reasonWaiting,
  };
}

/**
 * Financial Data Quality Layer (Seções 05 e 07).
 * Avalia completude, atualidade, conciliação, cobertura temporal, duplicidades e maturidade analítica
 * sem mascarar lacunas críticas ou tratar mês vazio como ausência comprovada de gasto.
 */
export function evaluateDataQuality(params: {
  today: string;
  accounts: readonly Account[];
  incomeSources: readonly IncomeSource[];
  transactions: readonly FinancialTransaction[];
  closures?: readonly MonthlyClosure[];
  seasonalEvents?: readonly SeasonalEvent[];
  traceId?: string;
}): EngineResult<DataQualityReport> {
  const {
    today,
    accounts,
    incomeSources,
    transactions,
    closures = [],
    seasonalEvents = [],
    traceId = "dq-eval",
  } = params;

  const activeTxs = transactions.filter(
    (t) => t.status !== "reversed" && t.status !== "cancelled" && t.kind !== "opening_balance",
  );
  const expenseOrIncomeTxs = activeTxs.filter(
    (t) =>
      t.kind === "expense" ||
      t.kind === "card_purchase" ||
      t.kind === "fee_or_interest" ||
      t.kind === "income",
  );

  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const reconciledAccounts = activeAccounts.filter((a) => Boolean(a.reconciledAt));
  const activeIncomes = incomeSources.filter((s) => s.isActive);

  const sortedDates = activeTxs.map((t) => t.purchaseDate).sort();
  const currentYm = today.slice(0, 7);
  const periodStart = sortedDates[0] ?? today;
  const periodEnd = sortedDates[sortedDates.length - 1] ?? today;

  const [curYear, curMonth, curDay] = today.split("-").map(Number);
  const curMonthTotalDays = daysInMonth(curYear!, curMonth!);
  const isTodayMonthPartial = curDay! < curMonthTotalDays - 2;

  const startYm = periodStart.slice(0, 7);
  const monthsTimeline = monthRange(startYm, currentYm);
  const closedMonths = new Set(
    closures.filter((c) => c.status === "closed").map((c) => `${String(c.cycleYear).padStart(4, "0")}-${String(c.cycleMonth).padStart(2, "0")}`),
  );

  const monthlyCoverage: MonthlyCoverageSummary[] = monthsTimeline.map((ym) => {
    const txsInMonth = activeTxs.filter((t) => t.purchaseDate.slice(0, 7) === ym);
    const expenseSum: Cents = sumCents(
      txsInMonth
        .filter((t) => t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest")
        .map((t) => t.amountCents),
    );
    const incomeSum: Cents = sumCents(
      txsInMonth.filter((t) => t.kind === "income").map((t) => t.amountCents),
    );

    const isClosed = closedMonths.has(ym);
    const isReconciledZeroMonth =
      txsInMonth.length === 0 &&
      (isClosed || reconciledAccounts.some((a) => (a.reconciledAt ?? "").slice(0, 7) === ym));
    const hasEstimated = txsInMonth.some((t) => t.dataStatus === "estimated");
    const isPartial =
      txsInMonth.length > 0 &&
      ym === currentYm &&
      isTodayMonthPartial &&
      !isClosed;
    const isComplete =
      isClosed ||
      (txsInMonth.length > 0 && (ym < currentYm || !isTodayMonthPartial)) ||
      isReconciledZeroMonth;

    let nature: ObservationNature = "missing_info";
    if (txsInMonth.length === 0) {
      nature = isReconciledZeroMonth ? "confirmed_zero_spend" : "unrecorded_period";
    } else if (hasEstimated) {
      nature = "estimated";
    } else if (reconciledAccounts.length > 0 && activeAccounts.length === reconciledAccounts.length) {
      nature = "reconciled";
    } else if (isClosed) {
      nature = "reconciled";
    }

    return {
      yearMonth: ym,
      observationCount: txsInMonth.length,
      isCompleteMonth: isComplete,
      isPartialMonth: isPartial,
      observationNature: nature,
      totalExpenseCents: expenseSum,
      totalIncomeCents: incomeSum,
    };
  });

  const validFullMonths = monthlyCoverage
    .filter((m) => m.isCompleteMonth && m.observationCount > 0)
    .map((m) => m.yearMonth);
  const partialMonths = monthlyCoverage.filter((m) => m.isPartialMonth).map((m) => m.yearMonth);
  const unrecordedMonths = monthlyCoverage
    .filter((m) => m.observationNature === "unrecorded_period")
    .map((m) => m.yearMonth);

  const uncategorizedCount = expenseOrIncomeTxs.filter((t) => !t.categoryId).length;
  const unknownStatusCount = activeTxs.filter((t) => t.dataStatus === "unknown").length;
  const estimatedCount = activeTxs.filter((t) => t.dataStatus === "estimated").length;

  // Duplicidades potenciais: mesma data, valor e descrição normalizada
  const dupBuckets = new Map<string, number>();
  for (const tx of activeTxs) {
    const key = `${tx.purchaseDate}|${tx.kind}|${tx.amountCents.toString()}|${tx.description.trim().toLowerCase()}`;
    dupBuckets.set(key, (dupBuckets.get(key) ?? 0) + 1);
  }
  const duplicateCandidateCount = Array.from(dupBuckets.values()).reduce(
    (acc, count) => acc + (count > 1 ? count - 1 : 0),
    0,
  );

  const reconciliationRatio =
    activeAccounts.length > 0 ? reconciledAccounts.length / activeAccounts.length : 0;
  const categorizedRatio =
    expenseOrIncomeTxs.length > 0
      ? (expenseOrIncomeTxs.length - uncategorizedCount) / expenseOrIncomeTxs.length
      : 0;
  const estimatedRatio = activeTxs.length > 0 ? estimatedCount / activeTxs.length : 0;

  // Atualidade baseada na distância da última movimentação ou conciliação
  const lastActivityIso = [
    periodEnd,
    ...reconciledAccounts.map((a) => (a.reconciledAt ?? "").slice(0, 10)).filter(Boolean),
  ]
    .sort()
    .pop();
  let recencyScore = 0;
  if (activeTxs.length > 0 && lastActivityIso) {
    const diffDays = Math.max(
      0,
      Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastActivityIso}T00:00:00Z`)) / 86_400_000),
    );
    recencyScore = diffDays <= 14 ? 1 : diffDays <= 35 ? 0.75 : diffDays <= 90 ? 0.45 : 0.2;
  }

  // Cobertura ponderada preservando lacunas críticas sem inflar artificialmente
  const structuralPoints =
    (activeAccounts.length > 0 ? 0.25 : 0) +
    (activeIncomes.length > 0 ? 0.25 : 0) +
    (activeTxs.length >= 3 ? 0.25 : activeTxs.length > 0 ? 0.1 : 0) +
    (reconciliationRatio > 0 ? 0.25 * reconciliationRatio : 0);

  const completenessRatio = Math.min(1, Number(structuralPoints.toFixed(4)));
  const coverageRatio =
    activeTxs.length === 0 && activeAccounts.length === 0
      ? 0
      : Math.min(
          1,
          Number(
            (
              completenessRatio * 0.55 +
              categorizedRatio * 0.25 +
              recencyScore * 0.2
            ).toFixed(4),
          ),
        );

  let grade: DataQualityReport["grade"] = "insufficient";
  if (activeTxs.length === 0 || coverageRatio < 0.5) {
    grade = "insufficient";
  } else if (coverageRatio < 0.7) {
    grade = "low";
  } else if (coverageRatio < 0.85 || unrecordedMonths.length > 1) {
    grade = "medium";
  } else {
    grade = "high";
  }

  const criticalGaps: string[] = [];
  const limitations: string[] = [];

  if (activeAccounts.length === 0) {
    criticalGaps.push("Nenhuma conta cadastrada; liquidez e histórico bancário indisponíveis.");
  }
  if (activeIncomes.length === 0) {
    criticalGaps.push("Nenhuma fonte de renda ativa informada para referenciar comprometimento.");
  }
  if (activeTxs.length === 0) {
    criticalGaps.push("Base sem movimentações registradas; análises comportamentais e projeções não são inventadas.");
  }
  if (uncategorizedCount > 0) {
    limitations.push(`${uncategorizedCount} movimentação(ões) sem categoria informada.`);
  }
  if (partialMonths.length > 0) {
    limitations.push(
      `Mês(es) em andamento (${partialMonths.join(", ")}) são parciais e não representam redução comprovada de despesas.`,
    );
  }
  if (unrecordedMonths.length > 0) {
    limitations.push(
      `Período(s) sem registro (${unrecordedMonths.join(", ")}) tratados como lacuna de informação, não como gasto zero.`,
    );
  }
  if (estimatedCount > 0) {
    limitations.push(`${estimatedCount} registro(s) marcados como estimados reduzem a precisão.`);
  }
  if (duplicateCandidateCount > 0) {
    limitations.push(`${duplicateCandidateCount} possível(is) lançamento(s) duplicado(s) para revisão.`);
  }

  const maturityByCapability: CapabilityMaturity[] = [
    buildCapabilityMaturity({
      capability: "recurrence_detection",
      label: "Detecção de recorrências",
      evidenceCount: activeTxs.length,
      fullMonthsAvailable: validFullMonths.length,
      requiredEvidence: 4,
      requiredFullMonths: 1,
      levelWhenWaiting: 1,
      levelWhenReady: 2,
      reasonReady: "Histórico suficiente para identificar cobranças periódicas com confirmação do usuário.",
      reasonWaiting: "Registre pelo menos 4 movimentações ao longo de 1 mês completo para sugerir recorrências.",
    }),
    buildCapabilityMaturity({
      capability: "anomaly_detection",
      label: "Detecção de anomalias (MAD)",
      evidenceCount: expenseOrIncomeTxs.length,
      fullMonthsAvailable: validFullMonths.length,
      requiredEvidence: 6,
      requiredFullMonths: 1,
      levelWhenWaiting: 1,
      levelWhenReady: 2,
      reasonReady: "Amostra mínima (≥ 6 observações por contexto quando aplicável) habilita mediana e MAD.",
      reasonWaiting: "Com menos de 6 observações no mesmo contexto, aplica-se apenas regra simples explícita.",
    }),
    buildCapabilityMaturity({
      capability: "cost_creep",
      label: "Cost creep e inflação de estilo de vida",
      evidenceCount: expenseOrIncomeTxs.length,
      fullMonthsAvailable: validFullMonths.length,
      requiredEvidence: 6,
      requiredFullMonths: 2,
      levelWhenWaiting: 1,
      levelWhenReady: 2,
      reasonReady: "Dois ou mais ciclos comparáveis permitem identificar aumento gradual de recorrências.",
      reasonWaiting: "Necessários ao menos 2 meses completos para comparar evolução equivalente de custos.",
    }),
    buildCapabilityMaturity({
      capability: "annual_seasonality",
      label: "Sazonalidade anual inferida",
      evidenceCount: validFullMonths.length,
      fullMonthsAvailable: validFullMonths.length,
      requiredEvidence: 24,
      requiredFullMonths: 24,
      levelWhenWaiting: seasonalEvents.length > 0 ? 2 : 1,
      levelWhenReady: 4,
      reasonReady: "Dois ciclos anuais completos (≥ 24 meses) permitem inferir sazonalidade anual estatística.",
      reasonWaiting: `Histórico com ${validFullMonths.length}/24 meses completos: sazonalidade anual estatística bloqueada. Eventos manuais (${seasonalEvents.length}) já são utilizáveis desde o 1º dia.`,
    }),
    buildCapabilityMaturity({
      capability: "forecasting",
      label: "Previsão avaliada por backtesting",
      evidenceCount: validFullMonths.length,
      fullMonthsAvailable: validFullMonths.length,
      requiredEvidence: 4,
      requiredFullMonths: 4,
      levelWhenWaiting: 1,
      levelWhenReady: 3,
      reasonReady: "Série temporal suficiente para avaliação walk-forward fora da amostra (MAE e viés).",
      reasonWaiting: "Necessários ao menos 4 meses completos para comparar métodos preditivos sem vazamento futuro.",
    }),
    buildCapabilityMaturity({
      capability: "strategic_optimization",
      label: "Otimização estratégica e resultados verificados",
      evidenceCount: validFullMonths.length + reconciledAccounts.length,
      fullMonthsAvailable: validFullMonths.length,
      requiredEvidence: 4,
      requiredFullMonths: 3,
      levelWhenWaiting: 2,
      levelWhenReady: 4,
      reasonReady: "Base madura para acompanhar impacto longitudinal de recomendações e missões em objetivos.",
      reasonWaiting: "Evoluindo com fechamentos mensais, conciliações e acompanhamento de economia observada.",
    }),
  ];

  return {
    meta: {
      engineId: "data-quality",
      version: DATA_QUALITY_VERSION,
      computedAt: today,
      dataNature:
        activeTxs.length === 0
          ? "unavailable"
          : estimatedRatio > 0.3 || grade === "insufficient"
            ? "estimated"
            : reconciliationRatio === 1
              ? "realized"
              : "unreconciled",
      coverageRatio,
      assumptions: [
        "Mês corrente antes dos 2 últimos dias sem fechamento é tratado como parcial.",
        "Sazonalidade anual inferida exige 24 meses completos; eventos sazonais cadastrados valem desde o 1º dia.",
      ],
      limitations,
      traceId,
    },
    data: {
      periodStart,
      periodEnd,
      observationCount: activeTxs.length,
      activeAccountsCount: activeAccounts.length,
      reconciledAccountsCount: reconciledAccounts.length,
      completenessRatio,
      recencyScore,
      reconciliationRatio,
      categorizedRatio,
      estimatedRatio,
      coverageRatio,
      grade,
      duplicateCandidateCount,
      uncategorizedCount,
      unknownStatusCount,
      validFullMonths,
      partialMonths,
      unrecordedMonths,
      monthlyCoverage,
      criticalGaps,
      limitations,
      maturityByCapability,
    },
  };
}
