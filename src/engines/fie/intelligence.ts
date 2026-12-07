import { divideAndRound, sumCents, type Cents } from "@/domain/money";
import type {
  AnomalyFinding,
  Category,
  CostCreepFinding,
  CreditCard,
  DataQualityReport,
  DetectedRecurrence,
  FinancialPattern,
  FinancialTransaction,
  IncomeSource,
  LifestyleInflationFinding,
  MerchantCategoryMapping,
  Visibility,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";

export const FIE_VERSION = "fie-v1.0.0";

export interface BehavioralProfileSummary {
  topMerchants: Array<{ merchant: string; count: number; totalCents: Cents }>;
  weekendSpendCents: Cents;
  weekdaySpendCents: Cents;
  postSalary7DaySharePercent: number | null;
  topCategoryConcentrationPercent: number | null;
  topCategoryId: string | null;
  creditDependencyPercent: number | null;
  futureInstallmentsTotalCents: Cents;
}

export interface FinancialIntelligenceReport {
  behavioralSummary: BehavioralProfileSummary;
  detectedRecurrences: DetectedRecurrence[];
  anomalies: AnomalyFinding[];
  costCreepFindings: CostCreepFinding[];
  lifestyleInflation: LifestyleInflationFinding;
  patterns: FinancialPattern[];
  learnedMappings: MerchantCategoryMapping[];
}

export interface AdaptiveCategorySuggestion {
  categoryId: string | null;
  confidence: "high" | "medium" | "low";
  source: "explicit_correction" | "merchant_history" | "keyword_fallback" | "none";
  sampleCount: number;
  allowOverride: true;
}

export function normalizeMerchantName(description: string): string {
  const cleaned = description
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/^(PIX\s*\*?|PAG\s*\*?|IFD\*|MP\s*\*|CARTAO\s+|COMPRA\s+)/, "")
    .replace(/\bPARC(?:ELA)?\s*\d+\/\d+\b/g, "")
    .replace(/\(\s*\d+\/\d+\s*\)/g, "")
    .replace(/\s*-?\s*\d{1,2}\/\d{1,2}\b/g, "")
    .replace(/[#*_-]+\d+\b/g, "")
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned.length > 0 ? cleaned : "MOVIMENTACAO";
}

function medianCents(sortedAsc: readonly Cents[]): Cents {
  const len = sortedAsc.length;
  if (len === 0) return 0n;
  const mid = Math.floor(len / 2);
  if (len % 2 === 1) {
    return sortedAsc[mid]!;
  }
  return divideAndRound(sortedAsc[mid - 1]! + sortedAsc[mid]!, 2n, "HALF_EVEN");
}

function daysBetweenIso(aIso: string, bIso: string): number {
  return Math.round((Date.parse(`${bIso}T00:00:00Z`) - Date.parse(`${aIso}T00:00:00Z`)) / 86_400_000);
}

function classifyFrequencyFromIntervals(
  avgIntervalDays: number,
  count: number,
): DetectedRecurrence["frequency"] | null {
  if (avgIntervalDays >= 5 && avgIntervalDays <= 9 && count >= 3) return "weekly";
  if (avgIntervalDays >= 11 && avgIntervalDays <= 18 && count >= 3) return "biweekly";
  if (avgIntervalDays >= 24 && avgIntervalDays <= 38 && count >= 2) return "monthly";
  if (avgIntervalDays >= 80 && avgIntervalDays <= 105 && count >= 2) return "quarterly";
  if (avgIntervalDays >= 350 && avgIntervalDays <= 380 && count >= 2) return "annual";
  return null;
}

/**
 * Categorização adaptativa aprendida a partir de correções explícitas e histórico do estabelecimento.
 * Sempre permite substituição manual pelo usuário e nunca assume cegamente mesma finalidade única.
 */
export function suggestAdaptiveCategory(params: {
  description: string;
  categories: readonly Category[];
  mappings: readonly MerchantCategoryMapping[];
  history: readonly FinancialTransaction[];
}): AdaptiveCategorySuggestion {
  const normalized = normalizeMerchantName(params.description);
  const validIds = new Set(params.categories.map((c) => c.id));

  // 1. Correção ou preferência explícita aprendida anteriormente
  const learned = params.mappings.find(
    (m) => m.normalizedMerchant === normalized && validIds.has(m.categoryId),
  );
  if (learned) {
    return {
      categoryId: learned.categoryId,
      confidence: learned.source === "correction" || learned.source === "explicit" ? "high" : "medium",
      source: "explicit_correction",
      sampleCount: Math.max(1, learned.correctionCount),
      allowOverride: true,
    };
  }

  // 2. Histórico consistente para o mesmo estabelecimento normalizado
  const counts = new Map<string, number>();
  for (const tx of params.history) {
    if (!tx.categoryId || !validIds.has(tx.categoryId)) continue;
    if (tx.status === "reversed" || tx.status === "cancelled") continue;
    if (normalizeMerchantName(tx.description) === normalized) {
      counts.set(tx.categoryId, (counts.get(tx.categoryId) ?? 0) + 1);
    }
  }

  let bestCat: string | null = null;
  let bestCount = 0;
  let totalForMerchant = 0;
  for (const [catId, count] of counts.entries()) {
    totalForMerchant += count;
    if (count > bestCount) {
      bestCount = count;
      bestCat = catId;
    }
  }

  if (bestCat && bestCount >= 2 && bestCount * 2 >= totalForMerchant) {
    return {
      categoryId: bestCat,
      confidence: bestCount >= 3 ? "high" : "medium",
      source: "merchant_history",
      sampleCount: totalForMerchant,
      allowOverride: true,
    };
  }

  return {
    categoryId: null,
    confidence: "low",
    source: "none",
    sampleCount: totalForMerchant,
    allowOverride: true,
  };
}

/**
 * Motor 03 — Financial Intelligence Engine (fie-v1.0.0).
 * Reconhecimento comportamental com evidências, recorrências inteligentes com confirmação manual,
 * anomalias (mediana + MAD com mínimo de 6 observações e tratamento de MAD=0), cost creep e inflação de estilo de vida.
 */
export function runFinancialIntelligenceEngine(params: {
  today: string;
  householdId: string;
  ownerUserId: string;
  visibility: Visibility;
  transactions: readonly FinancialTransaction[];
  categories: readonly Category[];
  incomeSources: readonly IncomeSource[];
  creditCards: readonly CreditCard[];
  dataQuality: DataQualityReport;
  existingPatterns?: readonly FinancialPattern[];
  existingMappings?: readonly MerchantCategoryMapping[];
  traceId?: string;
}): EngineResult<FinancialIntelligenceReport> {
  const {
    today,
    householdId,
    ownerUserId,
    visibility,
    transactions,
    categories,
    incomeSources,
    dataQuality,
    existingPatterns = [],
    existingMappings = [],
    traceId = "fie-eval",
  } = params;

  const activeTxs = transactions.filter(
    (t) =>
      t.status === "posted" &&
      t.kind !== "transfer" &&
      t.kind !== "reserve_contribution" &&
      t.kind !== "reserve_withdrawal" &&
      t.kind !== "opening_balance" &&
      t.kind !== "card_payment" &&
      t.kind !== "refund" &&
      t.kind !== "cancellation" &&
      t.kind !== "chargeback",
  );

  const expenses = activeTxs.filter(
    (t) => t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest",
  );
  const incomes = activeTxs.filter((t) => t.kind === "income");

  if (activeTxs.length === 0) {
    return {
      meta: {
        engineId: "fie",
        version: FIE_VERSION,
        computedAt: today,
        dataNature: "unavailable",
        coverageRatio: dataQuality.coverageRatio,
        assumptions: ["Sem movimentações efetivadas; padrões não são simulados nem inventados."],
        limitations: dataQuality.criticalGaps,
        traceId,
      },
      data: {
        behavioralSummary: {
          topMerchants: [],
          weekendSpendCents: 0n,
          weekdaySpendCents: 0n,
          postSalary7DaySharePercent: null,
          topCategoryConcentrationPercent: null,
          topCategoryId: null,
          creditDependencyPercent: null,
          futureInstallmentsTotalCents: 0n,
        },
        detectedRecurrences: [],
        anomalies: [],
        costCreepFindings: [],
        lifestyleInflation: {
          detected: false,
          monthsAnalyzed: 0,
          incomeGrowthPercent: null,
          recurringExpenseGrowthPercent: null,
          essentialExpenseGrowthPercent: null,
          flexibleExpenseGrowthPercent: null,
          summary: "Base vazia: não há histórico suficiente para avaliar evolução de padrão de vida.",
          evidence: [],
          caveat: "Aguardando lançamentos reais.",
        },
        patterns: [],
        learnedMappings: [...existingMappings],
      },
    };
  }

  // 1. Perfil comportamental (sem inferências psicológicas)
  const merchantTotals = new Map<string, { count: number; totalCents: Cents; catCounts: Map<string, number> }>();
  const categoryTotals = new Map<string, Cents>();
  let weekendSpendCents = 0n;
  let weekdaySpendCents = 0n;
  let creditCardSpendCents = 0n;
  let postSalarySpendCents = 0n;
  const totalExpenseCents = sumCents(expenses.map((e) => e.amountCents));

  const salaryDays = incomeSources
    .filter((s) => s.isActive && s.expectedDay !== null)
    .map((s) => s.expectedDay as number);

  for (const tx of expenses) {
    const merchant = normalizeMerchantName(tx.description);
    const entry = merchantTotals.get(merchant) ?? { count: 0, totalCents: 0n, catCounts: new Map() };
    entry.count += 1;
    entry.totalCents += tx.amountCents;
    if (tx.categoryId) {
      entry.catCounts.set(tx.categoryId, (entry.catCounts.get(tx.categoryId) ?? 0) + 1);
      categoryTotals.set(tx.categoryId, (categoryTotals.get(tx.categoryId) ?? 0n) + tx.amountCents);
    }
    merchantTotals.set(merchant, entry);

    const dow = new Date(`${tx.purchaseDate}T00:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) {
      weekendSpendCents += tx.amountCents;
    } else {
      weekdaySpendCents += tx.amountCents;
    }

    if (tx.kind === "card_purchase" || tx.paymentMethod === "credit_card") {
      creditCardSpendCents += tx.amountCents;
    }

    const dom = Number(tx.purchaseDate.slice(8, 10));
    if (salaryDays.some((sd) => dom >= sd && dom <= sd + 7)) {
      postSalarySpendCents += tx.amountCents;
    }
  }

  const topMerchants = Array.from(merchantTotals.entries())
    .map(([merchant, stats]) => ({ merchant, count: stats.count, totalCents: stats.totalCents }))
    .sort((a, b) => (b.totalCents > a.totalCents ? 1 : b.totalCents < a.totalCents ? -1 : 0))
    .slice(0, 5);

  let topCategoryId: string | null = null;
  let topCatCents = 0n;
  for (const [catId, val] of categoryTotals.entries()) {
    if (val > topCatCents) {
      topCatCents = val;
      topCategoryId = catId;
    }
  }

  const topCategoryConcentrationPercent =
    totalExpenseCents > 0n && topCategoryId
      ? Number(((topCatCents * 1000n) / totalExpenseCents)) / 10
      : null;

  const creditDependencyPercent =
    totalExpenseCents > 0n ? Number(((creditCardSpendCents * 1000n) / totalExpenseCents)) / 10 : null;

  const postSalary7DaySharePercent =
    totalExpenseCents > 0n && salaryDays.length > 0
      ? Number(((postSalarySpendCents * 1000n) / totalExpenseCents)) / 10
      : null;

  const futureInstallmentsTotalCents = sumCents(
    transactions
      .filter((t) => t.status === "planned" && t.kind === "card_purchase")
      .map((t) => t.amountCents),
  );

  // 2. Categorização adaptativa derivada de histórico consistente
  const existingMapByMerchant = new Map(existingMappings.map((m) => [m.normalizedMerchant, m]));
  const learnedMappings: MerchantCategoryMapping[] = [...existingMappings];

  for (const [merchant, stats] of merchantTotals.entries()) {
    if (existingMapByMerchant.has(merchant)) continue;
    let bestCat: string | null = null;
    let bestCount = 0;
    for (const [catId, c] of stats.catCounts.entries()) {
      if (c > bestCount) {
        bestCount = c;
        bestCat = catId;
      }
    }
    if (bestCat && bestCount >= 2) {
      learnedMappings.push({
        id: `map-${merchant.toLowerCase().replace(/\s+/g, "-")}`,
        householdId,
        normalizedMerchant: merchant,
        categoryId: bestCat,
        source: "history",
        confidenceScore: Math.min(0.95, Number((bestCount / stats.count).toFixed(2))),
        correctionCount: 0,
        visibility,
        ownerUserId,
        updatedAt: today,
      });
    }
  }

  // 3. Recorrências inteligentes (C03 — nunca auto-confirma obrigação)
  const existingRecurrenceStatus = new Map(
    existingPatterns.map((p) => [p.idempotencyKey, p.confirmationStatus]),
  );

  const groupedForRecurrence = new Map<string, FinancialTransaction[]>();
  for (const tx of [...expenses, ...incomes]) {
    const kindBucket = tx.kind === "income" ? "income" : "expense";
    const key = `${kindBucket}|${normalizeMerchantName(tx.description)}`;
    const arr = groupedForRecurrence.get(key) ?? [];
    arr.push(tx);
    groupedForRecurrence.set(key, arr);
  }

  const detectedRecurrences: DetectedRecurrence[] = [];
  for (const [groupKey, group] of groupedForRecurrence.entries()) {
    if (group.length < 2) continue;
    const sorted = group.slice().sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate));
    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = daysBetweenIso(sorted[i - 1]!.purchaseDate, sorted[i]!.purchaseDate);
      if (gap > 0) intervals.push(gap);
    }
    if (intervals.length === 0) continue;

    const avgGap = intervals.reduce((acc, v) => acc + v, 0) / intervals.length;
    const frequency = classifyFrequencyFromIntervals(avgGap, sorted.length);
    if (!frequency) continue;

    const sortedAmounts = sorted.map((t) => t.amountCents).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const med = medianCents(sortedAmounts);
    const minVal = sortedAmounts[0]!;
    const maxVal = sortedAmounts[sortedAmounts.length - 1]!;
    // Tolerância de 45% permite detectar assinaturas/contas que sofreram reajuste (cost creep)
    if (med > 0n && ((maxVal - minVal) * 100n) / med > 60n) {
      continue;
    }

    const latest = sorted[sorted.length - 1]!;
    const merchant = normalizeMerchantName(latest.description);
    const idempotencyKey = `rec-${groupKey.replace(/[^a-z0-9|]+/gi, "-").toLowerCase()}-${frequency}`;
    const confirmationStatus = existingRecurrenceStatus.get(idempotencyKey) ?? "detected";
    const avgCents = divideAndRound(sumCents(sorted.map((s) => s.amountCents)), BigInt(sorted.length), "HALF_EVEN");

    detectedRecurrences.push({
      id: `pat-${idempotencyKey}`,
      idempotencyKey,
      normalizedMerchant: merchant,
      description: latest.description,
      kind: latest.kind === "income" ? "income" : "expense",
      categoryId: latest.categoryId ?? null,
      paymentMethod: latest.paymentMethod,
      frequency,
      averageCents: avgCents,
      occurrenceCount: sorted.length,
      lastDate: latest.purchaseDate,
      confirmationStatus,
      autoConfirmed: false,
      evidence: [
        `${sorted.length} lançamentos semelhantes (~${Math.round(avgGap)} dias de intervalo).`,
        `Último lançamento em ${latest.purchaseDate}.`,
      ],
      disclaimer:
        "Recorrência detectada pelo padrão de cobrança; não implica assinatura inutilizada nem cria obrigação automática sem confirmação.",
    });
  }

  // 4. Detecção de anomalias (Mediana + MAD >= 6 observações, tratamento de MAD=0, fallback < 6)
  const anomalies: AnomalyFinding[] = [];
  const categoryBuckets = new Map<string, FinancialTransaction[]>();
  for (const tx of expenses) {
    const key = tx.categoryId ? `cat:${tx.categoryId}` : `mer:${normalizeMerchantName(tx.description)}`;
    const arr = categoryBuckets.get(key) ?? [];
    arr.push(tx);
    categoryBuckets.set(key, arr);
  }

  for (const [, txs] of categoryBuckets.entries()) {
    if (txs.length < 3) continue;
    const sortedVals = txs.map((t) => t.amountCents).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const med = medianCents(sortedVals);
    if (med <= 0n) continue;

    const absDevs = sortedVals
      .map((v) => (v >= med ? v - med : med - v))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const mad = medianCents(absDevs);

    for (const tx of txs) {
      if (tx.amountCents <= med) continue;
      const absDelta = tx.amountCents - med;
      const pct = Number((absDelta * 1000n) / med) / 10;

      let method: AnomalyFinding["method"] | null = null;
      if (txs.length >= 6 && mad > 0n) {
        if (tx.amountCents > med + mad * 3n && absDelta >= 2500n) {
          method = "median_mad";
        }
      } else if (txs.length >= 6 && mad === 0n) {
        if (tx.amountCents > (med * 3n) / 2n && absDelta >= 5000n) {
          method = "mad_zero_rule";
        }
      } else {
        // Amostra < 6: regra simples explícita para desvios severos (≥ 2x mediana e ≥ R$ 100,00)
        if (tx.amountCents >= med * 2n && absDelta >= 10000n) {
          method = "simple_low_sample_rule";
        }
      }

      if (method) {
        anomalies.push({
          id: `anom-${tx.id}`,
          transactionId: tx.id,
          normalizedMerchant: normalizeMerchantName(tx.description),
          categoryId: tx.categoryId ?? null,
          amountCents: tx.amountCents,
          baselineMedianCents: med,
          madCents: mad,
          absoluteDeltaCents: absDelta,
          percentageDelta: pct,
          method,
          sampleSize: txs.length,
          date: tx.purchaseDate,
          explanation: `Despesa ${pct.toFixed(1)}% acima da mediana contextual (${txs.length} observações).`,
          disclaimer:
            "Uma anomalia estatística indica apenas afastamento do padrão observado, não constitui fraude nem desperdício automático.",
        });
      }
    }
  }

  // 5. Cost creep (C04 — comparar períodos anteriores vs recentes sem inventar preço unitário)
  const costCreepFindings: CostCreepFinding[] = [];
  for (const [groupKey, group] of groupedForRecurrence.entries()) {
    if (!groupKey.startsWith("expense|") || group.length < 2) continue;
    const sorted = group.slice().sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate));
    const splitIdx = Math.floor(sorted.length / 2);
    const earlier = sorted.slice(0, splitIdx);
    const recent = sorted.slice(splitIdx);
    if (earlier.length === 0 || recent.length === 0) continue;

    const prevAvg = divideAndRound(sumCents(earlier.map((e) => e.amountCents)), BigInt(earlier.length), "HALF_EVEN");
    const recAvg = divideAndRound(sumCents(recent.map((e) => e.amountCents)), BigInt(recent.length), "HALF_EVEN");
    if (prevAvg <= 0n || recAvg <= prevAvg) continue;

    const delta = recAvg - prevAvg;
    const pct = Number((delta * 1000n) / prevAvg) / 10;
    if (pct >= 10 && delta >= 1000n) {
      const merchant = normalizeMerchantName(recent[recent.length - 1]!.description);
      const distinctMonthsEarly = new Set(earlier.map((e) => e.purchaseDate.slice(0, 7))).size;
      const distinctMonthsRecent = new Set(recent.map((e) => e.purchaseDate.slice(0, 7))).size;
      const freqEarly = distinctMonthsEarly > 0 ? earlier.length / distinctMonthsEarly : 1;
      const freqRecent = distinctMonthsRecent > 0 ? recent.length / distinctMonthsRecent : 1;

      const changeKind: CostCreepFinding["changeKind"] =
        freqRecent >= freqEarly * 1.5 ? "frequency_increase" : "total_value_increase";

      costCreepFindings.push({
        id: `creep-${merchant.toLowerCase().replace(/\s+/g, "-")}`,
        normalizedMerchant: merchant,
        categoryId: recent[recent.length - 1]!.categoryId ?? null,
        previousAverageCents: prevAvg,
        recentAverageCents: recAvg,
        deltaCents: delta,
        percentageIncrease: pct,
        changeKind,
        periodLabel: `${earlier[0]!.purchaseDate.slice(0, 7)} → ${recent[recent.length - 1]!.purchaseDate.slice(0, 7)}`,
        evidence: [
          `Valor médio anterior: ${(Number(prevAvg) / 100).toFixed(2)} (${earlier.length} reg.).`,
          `Valor médio recente: ${(Number(recAvg) / 100).toFixed(2)} (${recent.length} reg.).`,
        ],
        disclaimer:
          "Aumento observado no valor total/frequência do lançamento; sem dados de quantidade unitária, a causa (reajuste, plano ou volume) não é presumida.",
      });
    }
  }

  // 6. Inflação do estilo de vida (exige >= 2 meses completos válidos)
  let lifestyleInflation: LifestyleInflationFinding = {
    detected: false,
    monthsAnalyzed: dataQuality.validFullMonths.length,
    incomeGrowthPercent: null,
    recurringExpenseGrowthPercent: null,
    essentialExpenseGrowthPercent: null,
    flexibleExpenseGrowthPercent: null,
    summary: "Histórico insuficiente para comparar evolução longitudinal de renda e padrão de vida.",
    evidence: [],
    caveat: "Requer ao menos 3 meses completos comparáveis.",
  };

  if (dataQuality.validFullMonths.length >= 3) {
    const fullSet = dataQuality.validFullMonths;
    const mid = Math.floor(fullSet.length / 2);
    const earlyMonths = new Set(fullSet.slice(0, mid));
    const recentMonths = new Set(fullSet.slice(mid));
    const catById = new Map(categories.map((c) => [c.id, c]));

    const sumWindow = (months: Set<string>) => {
      const txs = activeTxs.filter((t) => months.has(t.purchaseDate.slice(0, 7)));
      const inc = sumCents(txs.filter((t) => t.kind === "income").map((t) => t.amountCents));
      const expTxs = txs.filter(
        (t) => t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest",
      );
      const exp = sumCents(expTxs.map((t) => t.amountCents));
      const ess = sumCents(
        expTxs
          .filter((t) => (t.categoryId ? catById.get(t.categoryId)?.managementClass === "essential" : false))
          .map((t) => t.amountCents),
      );
      const flex = exp - ess;
      return {
        avgInc: divideAndRound(inc, BigInt(months.size), "HALF_EVEN"),
        avgExp: divideAndRound(exp, BigInt(months.size), "HALF_EVEN"),
        avgEss: divideAndRound(ess, BigInt(months.size), "HALF_EVEN"),
        avgFlex: divideAndRound(flex, BigInt(months.size), "HALF_EVEN"),
      };
    };

    const w1 = sumWindow(earlyMonths);
    const w2 = sumWindow(recentMonths);
    const pctChange = (prev: Cents, curr: Cents): number | null =>
      prev > 0n ? Number(((curr - prev) * 1000n) / prev) / 10 : null;

    const incGrowth = pctChange(w1.avgInc, w2.avgInc);
    const expGrowth = pctChange(w1.avgExp, w2.avgExp);
    const essGrowth = pctChange(w1.avgEss, w2.avgEss);
    const flexGrowth = pctChange(w1.avgFlex, w2.avgFlex);

    const detected =
      expGrowth !== null &&
      expGrowth >= 10 &&
      (incGrowth === null || expGrowth > incGrowth + 3);

    lifestyleInflation = {
      detected,
      monthsAnalyzed: fullSet.length,
      incomeGrowthPercent: incGrowth,
      recurringExpenseGrowthPercent: expGrowth,
      essentialExpenseGrowthPercent: essGrowth,
      flexibleExpenseGrowthPercent: flexGrowth,
      summary: detected
        ? "As despesas mensais cresceram acima do ritmo da renda nos meses completos analisados."
        : "Não há sinal relevante de expansão de despesas acima da renda no período analisado.",
      evidence: [
        `Janela analisada: ${fullSet[0]} a ${fullSet[fullSet.length - 1]} (${fullSet.length} meses completos).`,
      ],
      caveat:
        "Aumento legítimo de despesas essenciais familiares não deve ser interpretado como desperdício.",
    };
  }

  // Consolidar lista idempotente de padrões
  const patterns: FinancialPattern[] = [
    ...detectedRecurrences.map((r) => ({
      id: r.id,
      householdId,
      patternType: (r.kind === "income" ? "recurring_income" : "recurring_expense") as FinancialPattern["patternType"],
      normalizedMerchant: r.normalizedMerchant,
      categoryId: r.categoryId,
      frequency: r.frequency,
      averageCents: r.averageCents,
      confirmationStatus: r.confirmationStatus,
      engineVersion: FIE_VERSION,
      idempotencyKey: r.idempotencyKey,
      summary: `${r.normalizedMerchant} (${r.frequency})`,
      evidence: r.evidence,
      visibility,
      ownerUserId,
    })),
    ...costCreepFindings.map((c) => ({
      id: c.id,
      householdId,
      patternType: "cost_creep" as const,
      normalizedMerchant: c.normalizedMerchant,
      categoryId: c.categoryId,
      frequency: null,
      averageCents: c.recentAverageCents,
      confirmationStatus: "detected" as const,
      engineVersion: FIE_VERSION,
      idempotencyKey: `creep-${c.normalizedMerchant.toLowerCase().replace(/\s+/g, "-")}`,
      summary: `Aumento observado de ${c.percentageIncrease.toFixed(1)}% em ${c.normalizedMerchant}`,
      evidence: c.evidence,
      visibility,
      ownerUserId,
    })),
    ...anomalies.slice(0, 10).map((a) => ({
      id: a.id,
      householdId,
      patternType: "anomaly" as const,
      normalizedMerchant: a.normalizedMerchant,
      categoryId: a.categoryId,
      frequency: null,
      averageCents: a.amountCents,
      confirmationStatus: "detected" as const,
      engineVersion: FIE_VERSION,
      idempotencyKey: `anom-${a.transactionId}`,
      summary: a.explanation,
      evidence: [a.disclaimer],
      visibility,
      ownerUserId,
    })),
  ];

  return {
    meta: {
      engineId: "fie",
      version: FIE_VERSION,
      computedAt: today,
      dataNature: dataQuality.grade === "high" ? "realized" : "estimated",
      coverageRatio: dataQuality.coverageRatio,
      assumptions: [
        "Normalização agrupa descrições equivalentes sem misturar estornos ou transferências internas.",
        "Mediana + MAD aplicada quando n >= 6; regra simples explícita quando 3 <= n < 6.",
      ],
      limitations: dataQuality.limitations,
      traceId,
    },
    data: {
      behavioralSummary: {
        topMerchants,
        weekendSpendCents,
        weekdaySpendCents,
        postSalary7DaySharePercent,
        topCategoryConcentrationPercent,
        topCategoryId,
        creditDependencyPercent,
        futureInstallmentsTotalCents,
      },
      detectedRecurrences,
      anomalies,
      costCreepFindings,
      lifestyleInflation,
      patterns,
      learnedMappings,
    },
  };
}
