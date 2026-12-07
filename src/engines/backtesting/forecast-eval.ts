import { divideAndRound, sumCents, type Cents } from "@/domain/money";
import type {
  BacktestEvaluationReport,
  BacktestMethodMetrics,
  BacktestMethodName,
  MonthlyCoverageSummary,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";

export const BACKTEST_VERSION = "bt-v1.0.0";

function absCents(v: Cents): Cents {
  return v < 0n ? -v : v;
}

function medianCents(vals: readonly Cents[]): Cents {
  if (vals.length === 0) return 0n;
  const sorted = vals.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : divideAndRound(sorted[mid - 1]! + sorted[mid]!, 2n, "HALF_EVEN");
}

function predictFromHistory(method: BacktestMethodName, history: readonly Cents[]): Cents {
  if (history.length === 0) return 0n;
  switch (method) {
    case "last_valid":
      return history[history.length - 1]!;
    case "mean":
      return divideAndRound(sumCents(history), BigInt(history.length), "HALF_EVEN");
    case "median":
      return medianCents(history);
    case "moving_average": {
      const window = history.slice(-3);
      return divideAndRound(sumCents(window), BigInt(window.length), "HALF_EVEN");
    }
    case "ewma": {
      // alpha = 0.35 (3500 / 10000) calculado estritamente em inteiros bigint
      let smoothed = history[0]!;
      for (let i = 1; i < history.length; i += 1) {
        smoothed = divideAndRound(
          history[i]! * 3500n + smoothed * 6500n,
          10_000n,
          "HALF_EVEN",
        );
      }
      return smoothed;
    }
  }
}

const METHOD_LABELS: Record<BacktestMethodName, string> = {
  last_valid: "Último período válido",
  mean: "Média histórica",
  median: "Mediana histórica",
  moving_average: "Média móvel (3 meses)",
  ewma: "EWMA (α = 0,35)",
};

const METHODS: BacktestMethodName[] = [
  "last_valid",
  "mean",
  "median",
  "moving_average",
  "ewma",
];

/**
 * Avaliação temporal Walk-Forward fora da amostra (Seção 16 — Caso C15).
 * Nunca utiliza meses parciais nem informações futuras ao avaliar previsões passadas.
 * Trata denominadores próximos/iguais a zero com segurança e não depende apenas de MAPE.
 */
export function runWalkForwardBacktest(params: {
  today: string;
  monthlySeries: readonly MonthlyCoverageSummary[];
  targetMetric?: "expense" | "income";
  minTrainSize?: number;
  traceId?: string;
}): EngineResult<BacktestEvaluationReport> {
  const {
    today,
    monthlySeries,
    targetMetric = "expense",
    minTrainSize = 3,
    traceId = "bt-walk-forward",
  } = params;

  const completeSeries = monthlySeries
    .filter((m) => m.isCompleteMonth && m.observationCount > 0)
    .slice()
    .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth));

  const limitations: string[] = [
    "Dados sintéticos ou históricos curtos validam a implementação do backtesting, mas não garantem acurácia longitudinal futura.",
  ];

  if (completeSeries.length <= minTrainSize) {
    limitations.push(
      `Necessários ao menos ${minTrainSize + 1} meses completos para gerar passos fora da amostra (disponível: ${completeSeries.length}).`,
    );
    return {
      meta: {
        engineId: "backtesting",
        version: BACKTEST_VERSION,
        computedAt: today,
        dataNature: "unavailable",
        coverageRatio: 0,
        assumptions: ["Avaliação walk-forward estrita sem vazamento futuro."],
        limitations,
        traceId,
      },
      data: {
        engineVersion: BACKTEST_VERSION,
        eligibleMonthsCount: completeSeries.length,
        evaluatedStepsCount: 0,
        recommendedMethod: null,
        methods: [],
        stepsTrace: [],
        limitations,
      },
    };
  }

  const metricValue = (m: MonthlyCoverageSummary): Cents =>
    targetMetric === "income" ? m.totalIncomeCents : m.totalExpenseCents;

  const absErrorsByMethod = new Map<BacktestMethodName, Cents[]>();
  const signedErrorsByMethod = new Map<BacktestMethodName, Cents[]>();
  for (const method of METHODS) {
    absErrorsByMethod.set(method, []);
    signedErrorsByMethod.set(method, []);
  }

  const actualsEvaluated: Cents[] = [];
  const stepsTrace: BacktestEvaluationReport["stepsTrace"] = [];

  for (let t = minTrainSize; t < completeSeries.length; t += 1) {
    // Estrito: history contém apenas índices [0 .. t - 1] anteriores ao alvo t (C15)
    const history = completeSeries.slice(0, t).map(metricValue);
    const targetPoint = completeSeries[t]!;
    const actualCents = metricValue(targetPoint);
    actualsEvaluated.push(actualCents);

    const stepPredictions = {} as Record<BacktestMethodName, Cents>;
    for (const method of METHODS) {
      const pred = predictFromHistory(method, history);
      stepPredictions[method] = pred;
      const err = pred - actualCents;
      absErrorsByMethod.get(method)!.push(absCents(err));
      signedErrorsByMethod.get(method)!.push(err);
    }

    stepsTrace.push({
      targetPeriod: targetPoint.yearMonth,
      usedHistoryEndPeriod: completeSeries[t - 1]!.yearMonth,
      actualCents,
      predictions: stepPredictions,
    });
  }

  const totalActualAbs = sumCents(actualsEvaluated.map(absCents));
  if (totalActualAbs < 100n) {
    limitations.push("Soma dos valores realizados é próxima/igual a zero; WAPE suprimido para evitar divisão instável.");
  }

  const methods: BacktestMethodMetrics[] = METHODS.map((method) => {
    const absErrs = absErrorsByMethod.get(method)!;
    const signedErrs = signedErrorsByMethod.get(method)!;
    const n = BigInt(absErrs.length);
    const totalAbsErr = sumCents(absErrs);
    const maeCents = divideAndRound(totalAbsErr, n, "HALF_EVEN");
    const biasCents = divideAndRound(sumCents(signedErrs), n, "HALF_EVEN");
    const wapePercent =
      totalActualAbs >= 100n
        ? Number(((totalAbsErr * 10_000n) / totalActualAbs)) / 100
        : null;

    return {
      method,
      label: METHOD_LABELS[method],
      sampleCount: absErrs.length,
      maeCents,
      biasCents,
      wapePercent,
    };
  });

  // Ordenar por menor MAE preservando métodos simples em empate
  const ranked = methods
    .slice()
    .sort((a, b) => (a.maeCents < b.maeCents ? -1 : a.maeCents > b.maeCents ? 1 : 0));

  return {
    meta: {
      engineId: "backtesting",
      version: BACKTEST_VERSION,
      computedAt: today,
      dataNature: "realized",
      coverageRatio: Math.min(1, completeSeries.length / 12),
      assumptions: [
        "Cada previsão utiliza apenas observações completas estritamente anteriores à data-alvo.",
        "Erro avaliado primariamente por MAE em centavos inteiros e viés médio.",
      ],
      limitations,
      traceId,
    },
    data: {
      engineVersion: BACKTEST_VERSION,
      eligibleMonthsCount: completeSeries.length,
      evaluatedStepsCount: stepsTrace.length,
      recommendedMethod: ranked[0]?.method ?? null,
      methods,
      stepsTrace,
      limitations,
    },
  };
}
