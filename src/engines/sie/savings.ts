import { divideAndRound, maxCents, sumCents, type Cents } from "@/domain/money";
import type {
  Budget,
  Category,
  CostCreepFinding,
  DataQualityReport,
  DetectedRecurrence,
  FinancialPreference,
  FinancialTransaction,
  SavingsClassification,
  SavingsOpportunity,
  SavingsVerificationResult,
  Visibility,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import { normalizeMerchantName } from "@/engines/fie/intelligence";

export const SIE_VERSION = "sie-v1.0.0";

export interface OverlapGroupSummary {
  overlapGroupId: string;
  opportunityIds: string[];
  rawSumMonthlyCents: Cents;
  consolidatedMonthlyCents: Cents;
  overlapEliminatedCents: Cents;
  reason: string;
}

export interface SavingsIntelligenceReport {
  opportunities: SavingsOpportunity[];
  overlapGroups: OverlapGroupSummary[];
  rawMonthlyTotalCents: Cents;
  consolidatedMonthlyPotentialCents: Cents;
  consolidatedAnnualPotentialCents: Cents;
  overlapAvoidedMonthlyCents: Cents;
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function isCategoryProtected(
  categoryId: string | null | undefined,
  categoriesById: Map<string, Category>,
  preferences: readonly FinancialPreference[],
): boolean {
  if (!categoryId) return false;
  const cat = categoriesById.get(categoryId);
  if (cat?.isProtected || cat?.managementClass === "essential") return true;
  return preferences.some(
    (p) =>
      (p.preferenceKey === `protected_category:${categoryId}` || p.preferenceKey === "protected_categories") &&
      (p.preferenceValue.includes("true") || p.preferenceValue.includes(categoryId)),
  );
}

/**
 * Consolida grupos com interseção de transações ou mesmo overlapGroupId sem dupla contagem (C05).
 */
export function consolidateOverlappingOpportunities(opportunities: readonly SavingsOpportunity[]): {
  overlapGroups: OverlapGroupSummary[];
  rawMonthlyTotalCents: Cents;
  consolidatedMonthlyPotentialCents: Cents;
  consolidatedAnnualPotentialCents: Cents;
  overlapAvoidedMonthlyCents: Cents;
} {
  const activeOpps = opportunities.filter(
    (o) => o.status !== "rejected" && o.status !== "expired",
  );
  const rawMonthlyTotalCents = sumCents(activeOpps.map((o) => o.monthlyPotentialCents));

  const byGroup = new Map<string, SavingsOpportunity[]>();
  for (const opp of activeOpps) {
    const arr = byGroup.get(opp.overlapGroupId) ?? [];
    arr.push(opp);
    byGroup.set(opp.overlapGroupId, arr);
  }

  let consolidatedMonthly = 0n;
  let consolidatedAnnual = 0n;
  const overlapGroups: OverlapGroupSummary[] = [];

  for (const [groupId, items] of byGroup.entries()) {
    const sorted = items
      .slice()
      .sort((a, b) =>
        b.monthlyPotentialCents > a.monthlyPotentialCents
          ? 1
          : b.monthlyPotentialCents < a.monthlyPotentialCents
            ? -1
            : 0,
      );

    const rawGroup = sumCents(sorted.map((i) => i.monthlyPotentialCents));
    const seenTxs = new Set<string>();
    let groupMonthly = 0n;
    let groupAnnual = 0n;

    for (const opp of sorted) {
      if (opp.coveredTransactionIds.length === 0) {
        if (sorted.length === 1 || groupMonthly === 0n) {
          groupMonthly += opp.monthlyPotentialCents;
          groupAnnual += opp.annualPotentialCents;
        }
        continue;
      }

      const uncoveredCount = opp.coveredTransactionIds.filter((id) => !seenTxs.has(id)).length;
      if (uncoveredCount === 0) {
        continue;
      }

      const ratioBps = BigInt(
        Math.round((uncoveredCount / opp.coveredTransactionIds.length) * 10_000),
      );
      const marginalMonthly = divideAndRound(opp.monthlyPotentialCents * ratioBps, 10_000n, "HALF_EVEN");
      const marginalAnnual = divideAndRound(opp.annualPotentialCents * ratioBps, 10_000n, "HALF_EVEN");

      groupMonthly += marginalMonthly;
      groupAnnual += marginalAnnual;
      for (const txId of opp.coveredTransactionIds) {
        seenTxs.add(txId);
      }
    }

    consolidatedMonthly += groupMonthly;
    consolidatedAnnual += groupAnnual;

    if (items.length > 1 && rawGroup > groupMonthly) {
      overlapGroups.push({
        overlapGroupId: groupId,
        opportunityIds: sorted.map((i) => i.id),
        rawSumMonthlyCents: rawGroup,
        consolidatedMonthlyCents: groupMonthly,
        overlapEliminatedCents: rawGroup - groupMonthly,
        reason: "Oportunidades incidem parcial ou totalmente sobre as mesmas transações; duplicidade removida na soma consolidada.",
      });
    }
  }

  return {
    overlapGroups,
    rawMonthlyTotalCents,
    consolidatedMonthlyPotentialCents: consolidatedMonthly,
    consolidatedAnnualPotentialCents: consolidatedAnnual,
    overlapAvoidedMonthlyCents: maxCents(0n, rawMonthlyTotalCents - consolidatedMonthly),
  };
}

/**
 * Calcula economia anual sem multiplicar cegamente economia pontual por 12.
 */
export function computeAnnualPotentialCents(params: {
  monthlyPotentialCents: Cents;
  isRecurring: boolean;
  durationMonths?: number;
  executionCostCents?: Cents;
}): Cents {
  const { monthlyPotentialCents, isRecurring, durationMonths = 12, executionCostCents = 0n } = params;
  const gross = isRecurring
    ? monthlyPotentialCents * BigInt(Math.max(1, Math.min(12, durationMonths)))
    : monthlyPotentialCents;
  return maxCents(0n, gross - executionCostCents);
}

/**
 * Motor 04 — Savings Intelligence Engine (sie-v1.0.0).
 */
export function runSavingsIntelligenceEngine(params: {
  today: string;
  householdId: string;
  ownerUserId: string;
  visibility: Visibility;
  transactions: readonly FinancialTransaction[];
  categories: readonly Category[];
  budgets: readonly Budget[];
  detectedRecurrences: readonly DetectedRecurrence[];
  costCreepFindings: readonly CostCreepFinding[];
  dataQuality: DataQualityReport;
  preferences?: readonly FinancialPreference[];
  existingOpportunities?: readonly SavingsOpportunity[];
  traceId?: string;
}): EngineResult<SavingsIntelligenceReport> {
  const {
    today,
    householdId,
    ownerUserId,
    visibility,
    transactions,
    categories,
    budgets,
    detectedRecurrences,
    costCreepFindings,
    dataQuality,
    preferences = [],
    existingOpportunities = [],
    traceId = "sie-eval",
  } = params;

  const activeExpenses = transactions.filter(
    (t) =>
      t.status === "posted" &&
      (t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest"),
  );

  if (activeExpenses.length === 0) {
    return {
      meta: {
        engineId: "sie",
        version: SIE_VERSION,
        computedAt: today,
        dataNature: "unavailable",
        coverageRatio: dataQuality.coverageRatio,
        assumptions: ["Sem despesas efetivadas; nenhuma economia potencial fictícia gerada."],
        limitations: dataQuality.criticalGaps,
        traceId,
      },
      data: {
        opportunities: [],
        overlapGroups: [],
        rawMonthlyTotalCents: 0n,
        consolidatedMonthlyPotentialCents: 0n,
        consolidatedAnnualPotentialCents: 0n,
        overlapAvoidedMonthlyCents: 0n,
      },
    };
  }

  const catById = new Map(categories.map((c) => [c.id, c]));
  const existingStatusByKey = new Map(existingOpportunities.map((o) => [o.idempotencyKey, o.status]));
  const validUntil = addDaysIso(today, 30);
  const periodStart = dataQuality.periodStart;
  const periodEnd = dataQuality.periodEnd;
  const opportunities: SavingsOpportunity[] = [];

  const pushOpp = (opp: Omit<SavingsOpportunity, "id" | "householdId" | "visibility" | "ownerUserId" | "engineVersion" | "status">) => {
    const prevStatus = existingStatusByKey.get(opp.idempotencyKey) ?? "open";
    opportunities.push({
      ...opp,
      id: `opp-${opp.idempotencyKey}`,
      householdId,
      engineVersion: SIE_VERSION,
      status: prevStatus,
      visibility,
      ownerUserId,
    });
  };

  // 1. Tarifas bancárias, multas e juros (economia potencial recorrente se frequente, ou pontual se única)
  const feeTxs = activeExpenses.filter((t) => t.kind === "fee_or_interest");
  if (feeTxs.length > 0) {
    const feeTotal = sumCents(feeTxs.map((t) => t.amountCents));
    const isRecurringFees = feeTxs.length >= 2;
    const monthsCount = Math.max(1, new Set(feeTxs.map((t) => t.purchaseDate.slice(0, 7))).size);
    const monthly = divideAndRound(feeTotal, BigInt(monthsCount), "HALF_EVEN");
    pushOpp({
      ruleId: "SIE_FEES_AND_INTEREST",
      categoryId: feeTxs[0]?.categoryId ?? null,
      overlapGroupId: "grp-fees-interest",
      coveredTransactionIds: feeTxs.map((t) => t.id),
      title: "Eliminar ou renegociar tarifas, multas e juros",
      periodStart,
      periodEnd,
      historicalCents: feeTotal,
      referenceCents: 0n,
      monthlyPotentialCents: monthly,
      annualPotentialCents: computeAnnualPotentialCents({
        monthlyPotentialCents: monthly,
        isRecurring: isRecurringFees,
        durationMonths: 12,
      }),
      isRecurring: isRecurringFees,
      executionCostCents: 0n,
      confidence: isRecurringFees ? "high" : "medium",
      difficulty: "low",
      qolImpact: "minimal",
      suggestedAction: "Ativar débito automático/alertas de vencimento ou migrar para pacote sem tarifa.",
      assumptions: [
        isRecurringFees
          ? "Encargos ocorreram em múltiplos registros e podem ser evitados continuamente."
          : "Encargo pontual contabilizado sem multiplicação artificial por 12 meses.",
      ],
      risks: ["Eventual tarifa contratual pode exigir portabilidade ou alteração de conta."],
      evidence: [`${feeTxs.length} lançamento(s) de tarifas/juros somando R$ ${(Number(feeTotal) / 100).toFixed(2)}.`],
      validUntil,
      idempotencyKey: "sie-fees-and-interest",
      respectsProtectedCategory: true,
    });
  }

  // 2. Compras potencialmente duplicadas (mesma data, mesmo estabelecimento e valor — pontual!)
  const dupBuckets = new Map<string, FinancialTransaction[]>();
  for (const tx of activeExpenses) {
    const key = `${tx.purchaseDate}|${tx.amountCents.toString()}|${normalizeMerchantName(tx.description)}`;
    const arr = dupBuckets.get(key) ?? [];
    arr.push(tx);
    dupBuckets.set(key, arr);
  }
  for (const [key, txs] of dupBuckets.entries()) {
    if (txs.length <= 1) continue;
    const duplicateAmount = txs[0]!.amountCents * BigInt(txs.length - 1);
    pushOpp({
      ruleId: "SIE_POSSIBLE_DUPLICATE",
      categoryId: txs[0]!.categoryId ?? null,
      overlapGroupId: `grp-dup-${key}`,
      coveredTransactionIds: txs.slice(1).map((t) => t.id),
      title: `Conferir possível cobrança duplicada: ${txs[0]!.description}`,
      periodStart: txs[0]!.purchaseDate,
      periodEnd: txs[0]!.purchaseDate,
      historicalCents: txs[0]!.amountCents * BigInt(txs.length),
      referenceCents: txs[0]!.amountCents,
      monthlyPotentialCents: duplicateAmount,
      // Economia pontual: NÃO multiplicar por 12!
      annualPotentialCents: computeAnnualPotentialCents({
        monthlyPotentialCents: duplicateAmount,
        isRecurring: false,
      }),
      isRecurring: false,
      executionCostCents: 0n,
      confidence: "high",
      difficulty: "low",
      qolImpact: "minimal",
      suggestedAction: "Verificar extrato/fatura e solicitar estorno caso a segunda cobrança não tenha sido intencional.",
      assumptions: ["Economia única (não recorrente) referente à cobrança excedente identificada."],
      risks: ["Pode tratar-se de duas compras legítimas no mesmo dia."],
      evidence: [`${txs.length} lançamentos idênticos em ${txs[0]!.purchaseDate}.`],
      validUntil,
      idempotencyKey: `sie-dup-${normalizeMerchantName(txs[0]!.description).toLowerCase().replace(/\s+/g, "-")}-${txs[0]!.purchaseDate}`,
      respectsProtectedCategory: true,
    });
  }

  // 3. Assinaturas / Despesas recorrentes (C03 & C07 — não afirma inutilização; respeita protegidas)
  for (const rec of detectedRecurrences) {
    if (rec.kind !== "expense" || rec.confirmationStatus === "rejected") continue;
    if (isCategoryProtected(rec.categoryId, catById, preferences)) continue;
    const matchingTxs = activeExpenses.filter(
      (t) => normalizeMerchantName(t.description) === rec.normalizedMerchant,
    );
    const monthlyEquivalent =
      rec.frequency === "weekly"
        ? rec.averageCents * 4n
        : rec.frequency === "biweekly"
          ? rec.averageCents * 2n
          : rec.frequency === "monthly"
            ? rec.averageCents
            : rec.frequency === "quarterly"
              ? divideAndRound(rec.averageCents, 3n, "HALF_EVEN")
              : divideAndRound(rec.averageCents, 12n, "HALF_EVEN");

    if (monthlyEquivalent < 1500n) continue;

    pushOpp({
      ruleId: "SIE_RECURRING_REVIEW",
      categoryId: rec.categoryId,
      overlapGroupId: `grp-cat-${rec.categoryId ?? rec.normalizedMerchant}`,
      coveredTransactionIds: matchingTxs.map((t) => t.id),
      title: `Revisar assinatura/recorrência: ${rec.normalizedMerchant}`,
      periodStart,
      periodEnd,
      historicalCents: monthlyEquivalent,
      referenceCents: 0n,
      monthlyPotentialCents: monthlyEquivalent,
      annualPotentialCents: computeAnnualPotentialCents({
        monthlyPotentialCents: monthlyEquivalent,
        isRecurring: true,
        durationMonths: 12,
      }),
      isRecurring: true,
      executionCostCents: 0n,
      confidence: rec.confirmationStatus === "confirmed" ? "high" : "medium",
      difficulty: "low",
      qolImpact: "moderate",
      suggestedAction: "Confirmar se o plano atual ainda atende à família ou se há plano mais adequado.",
      assumptions: ["Valor recorrente passível de revisão; não pressupõe assinatura esquecida ou inutilizada."],
      risks: ["Cancelamento pode remover serviço ainda utilizado pela família."],
      evidence: rec.evidence,
      validUntil,
      idempotencyKey: `sie-rec-${rec.idempotencyKey}`,
      respectsProtectedCategory: true,
    });
  }

  // 4. Cost creep em despesas não protegidas
  for (const creep of costCreepFindings) {
    if (isCategoryProtected(creep.categoryId, catById, preferences)) continue;
    const matchingTxs = activeExpenses.filter(
      (t) => normalizeMerchantName(t.description) === creep.normalizedMerchant,
    );
    pushOpp({
      ruleId: "SIE_COST_CREEP",
      categoryId: creep.categoryId,
      overlapGroupId: `grp-cat-${creep.categoryId ?? creep.normalizedMerchant}`,
      coveredTransactionIds: matchingTxs.map((t) => t.id),
      title: `Conter aumento observado em ${creep.normalizedMerchant}`,
      periodStart,
      periodEnd,
      historicalCents: creep.recentAverageCents,
      referenceCents: creep.previousAverageCents,
      monthlyPotentialCents: creep.deltaCents,
      annualPotentialCents: computeAnnualPotentialCents({
        monthlyPotentialCents: creep.deltaCents,
        isRecurring: true,
        durationMonths: 12,
      }),
      isRecurring: true,
      executionCostCents: 0n,
      confidence: "medium",
      difficulty: "medium",
      qolImpact: "minimal",
      suggestedAction: "Renegociar valor ou retornar ao patamar anterior observado.",
      assumptions: ["Baseado na diferença entre média recente e média anterior equivalente."],
      risks: ["Aumento pode refletir mudança contratual necessária."],
      evidence: creep.evidence,
      validUntil,
      idempotencyKey: `sie-creep-${creep.normalizedMerchant.toLowerCase().replace(/\s+/g, "-")}`,
      respectsProtectedCategory: true,
    });
  }

  // 5. Gastos flexíveis acima do orçamento aprovado (usa apenas meses completos para não confundir mês parcial!)
  const latestBudget = budgets
    .filter((b) => b.status === "approved")
    .sort((a, b) => b.version - a.version)[0];
  const refMonth = dataQuality.validFullMonths[dataQuality.validFullMonths.length - 1] ?? today.slice(0, 7);
  const monthTxs = activeExpenses.filter((t) => t.purchaseDate.slice(0, 7) === refMonth);

  if (latestBudget && monthTxs.length > 0 && dataQuality.validFullMonths.includes(refMonth)) {
    for (const item of latestBudget.categories) {
      if (isCategoryProtected(item.categoryId, catById, preferences)) continue;
      const catTxs = monthTxs.filter((t) => t.categoryId === item.categoryId);
      const spent = sumCents(catTxs.map((t) => t.amountCents));
      if (spent > item.plannedCents && spent - item.plannedCents >= 2500n) {
        const excess = spent - item.plannedCents;
        pushOpp({
          ruleId: "SIE_BUDGET_OVERRUN",
          categoryId: item.categoryId,
          overlapGroupId: `grp-cat-${item.categoryId}`,
          coveredTransactionIds: catTxs.map((t) => t.id),
          title: `Reequilibrar envelope ${item.envelopeName}`,
          periodStart: `${refMonth}-01`,
          periodEnd: `${refMonth}-28`,
          historicalCents: spent,
          referenceCents: item.plannedCents,
          monthlyPotentialCents: excess,
          annualPotentialCents: computeAnnualPotentialCents({
            monthlyPotentialCents: excess,
            isRecurring: true,
            durationMonths: 6,
          }),
          isRecurring: true,
          executionCostCents: 0n,
          confidence: "high",
          difficulty: "medium",
          qolImpact: "moderate",
          suggestedAction: `Ajustar compras na categoria ${item.envelopeName} para retornar ao teto planejado.`,
          assumptions: ["Horizonte conservador de 6 meses para projeção anualizada do ajuste orçamentário."],
          risks: ["Corte rígido pode gerar compensação em outra categoria se não houver alternativa."],
          evidence: [
            `Realizado em ${refMonth}: R$ ${(Number(spent) / 100).toFixed(2)} vs planejado R$ ${(Number(item.plannedCents) / 100).toFixed(2)}.`,
          ],
          validUntil,
          idempotencyKey: `sie-budget-${item.categoryId}-${refMonth}`,
          respectsProtectedCategory: true,
        });
      }
    }
  }

  // 6. Alta frequência em categorias flexíveis (se >= 4 transações no mês completo e nenhuma protegida)
  if (monthTxs.length >= 4) {
    const flexByCat = new Map<string, FinancialTransaction[]>();
    for (const tx of monthTxs) {
      if (!tx.categoryId) continue;
      const cat = catById.get(tx.categoryId);
      if (!cat || cat.managementClass !== "flexible" || isCategoryProtected(tx.categoryId, catById, preferences)) {
        continue;
      }
      const arr = flexByCat.get(tx.categoryId) ?? [];
      arr.push(tx);
      flexByCat.set(tx.categoryId, arr);
    }

    for (const [catId, catTxs] of flexByCat.entries()) {
      if (catTxs.length < 4) continue;
      const spent = sumCents(catTxs.map((t) => t.amountCents));
      const suggestedTrim = divideAndRound(spent * 2000n, 10_000n, "HALF_EVEN"); // 20%
      if (suggestedTrim < 2500n) continue;
      const catName = catById.get(catId)?.name ?? "Categoria flexível";
      pushOpp({
        ruleId: "SIE_FLEXIBLE_FREQUENCY",
        categoryId: catId,
        overlapGroupId: `grp-cat-${catId}`,
        coveredTransactionIds: catTxs.map((t) => t.id),
        title: `Reorganizar frequência em ${catName} (-20%)`,
        periodStart: `${refMonth}-01`,
        periodEnd: `${refMonth}-28`,
        historicalCents: spent,
        referenceCents: spent - suggestedTrim,
        monthlyPotentialCents: suggestedTrim,
        annualPotentialCents: computeAnnualPotentialCents({
          monthlyPotentialCents: suggestedTrim,
          isRecurring: true,
          durationMonths: 12,
        }),
        isRecurring: true,
        executionCostCents: 0n,
        confidence: "medium",
        difficulty: "medium",
        qolImpact: "moderate",
        suggestedAction: `Reduzir em ~20% a frequência de pedidos em ${catName} preservando momentos escolhidos.`,
        assumptions: ["Estimativa de 20% sobre gasto flexível mensal com preservação de prioridade."],
        risks: ["Redução excessiva pode migrar o gasto para categoria vizinha."],
        evidence: [`${catTxs.length} transações flexíveis somando R$ ${(Number(spent) / 100).toFixed(2)} em ${refMonth}.`],
        validUntil,
        idempotencyKey: `sie-flex-${catId}`,
        respectsProtectedCategory: true,
      });
    }
  }

  const consolidated = consolidateOverlappingOpportunities(opportunities);

  return {
    meta: {
      engineId: "sie",
      version: SIE_VERSION,
      computedAt: today,
      dataNature: dataQuality.validFullMonths.length > 0 ? "realized" : "estimated",
      coverageRatio: dataQuality.coverageRatio,
      assumptions: [
        "Categorias protegidas ou essenciais (saúde, educação, moradia, alimentação essencial) são preservadas de cortes arbitrários.",
        "Sobreposições entre oportunidades no mesmo grupo de transações nunca são somadas em duplicidade.",
      ],
      limitations: dataQuality.limitations,
      traceId,
    },
    data: {
      opportunities,
      ...consolidated,
    },
  };
}

/**
 * Savings Verification (Seção 09 — Casos C02, C06, C14).
 * Compara período de referência vs período pós-ação comparável, avaliando cobertura de dados
 * e possível compensação por aumento de gastos em outras categorias.
 */
export function verifySavingsResult(params: {
  id: string;
  householdId: string;
  opportunity: SavingsOpportunity;
  missionId?: string | null;
  baselinePeriodStart: string;
  baselinePeriodEnd: string;
  evaluationPeriodStart: string;
  evaluationPeriodEnd: string;
  evaluationPeriodComplete: boolean;
  evaluationCoverageRatio: number;
  transactions: readonly FinancialTransaction[];
  externalFactors?: string[];
  consecutiveProvenPeriods?: number;
  nowIso: string;
}): SavingsVerificationResult {
  const {
    id,
    householdId,
    opportunity,
    missionId = null,
    baselinePeriodStart,
    baselinePeriodEnd,
    evaluationPeriodStart,
    evaluationPeriodEnd,
    evaluationPeriodComplete,
    evaluationCoverageRatio,
    transactions,
    externalFactors = [],
    consecutiveProvenPeriods = 1,
    nowIso,
  } = params;

  const validExpenses = transactions.filter(
    (t) =>
      t.status === "posted" &&
      (t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest"),
  );

  const inRange = (d: string, s: string, e: string) => d >= s && d <= e;
  const matchesScope = (t: FinancialTransaction) =>
    opportunity.categoryId ? t.categoryId === opportunity.categoryId : opportunity.coveredTransactionIds.includes(t.id);

  const baseTargetSpend = sumCents(
    validExpenses
      .filter((t) => inRange(t.purchaseDate, baselinePeriodStart, baselinePeriodEnd) && matchesScope(t))
      .map((t) => t.amountCents),
  );
  const evalTargetSpend = sumCents(
    validExpenses
      .filter((t) => inRange(t.purchaseDate, evaluationPeriodStart, evaluationPeriodEnd) && matchesScope(t))
      .map((t) => t.amountCents),
  );

  // Avaliar compensação em outras categorias no mesmo intervalo
  const baseOtherSpend = sumCents(
    validExpenses
      .filter((t) => inRange(t.purchaseDate, baselinePeriodStart, baselinePeriodEnd) && !matchesScope(t))
      .map((t) => t.amountCents),
  );
  const evalOtherSpend = sumCents(
    validExpenses
      .filter((t) => inRange(t.purchaseDate, evaluationPeriodStart, evaluationPeriodEnd) && !matchesScope(t))
      .map((t) => t.amountCents),
  );

  const compensationDeltaCents = maxCents(0n, evalOtherSpend - baseOtherSpend);
  const rawReductionCents = baseTargetSpend - evalTargetSpend;

  // C02 & C06: Mês parcial ou cobertura insuficiente nunca comprova economia!
  if (!evaluationPeriodComplete || evaluationCoverageRatio < 0.5 || rawReductionCents <= 0n) {
    return {
      id,
      householdId,
      opportunityId: opportunity.id,
      missionId,
      classification: "unproven",
      potentialCents: opportunity.monthlyPotentialCents,
      observedCents: 0n,
      differenceCents: opportunity.monthlyPotentialCents,
      compensatedByOtherCategories: false,
      compensationDeltaCents,
      periodStart: evaluationPeriodStart,
      periodEnd: evaluationPeriodEnd,
      coverageRatio: evaluationCoverageRatio,
      externalFactors: [
        ...externalFactors,
        ...(!evaluationPeriodComplete ? ["Período avaliado incompleto/parcial: redução não comprovada."] : []),
      ],
      summary: !evaluationPeriodComplete
        ? "Economia ainda não comprovada: período em aberto/parcial."
        : "Economia não comprovada: os gastos da categoria não diminuíram no período comparado.",
      visibility: opportunity.visibility,
      ownerUserId: opportunity.ownerUserId,
      createdAt: nowIso,
    };
  }

  const compensatedByOtherCategories =
    compensationDeltaCents > 0n && compensationDeltaCents * 2n >= rawReductionCents;
  const differenceCents = opportunity.monthlyPotentialCents - rawReductionCents;

  let classification: SavingsClassification = "observed";
  if (compensatedByOtherCategories && compensationDeltaCents >= rawReductionCents) {
    classification = "unproven";
  } else if (consecutiveProvenPeriods >= 2 && !compensatedByOtherCategories) {
    classification = "validated_recurring";
  }

  return {
    id,
    householdId,
    opportunityId: opportunity.id,
    missionId,
    classification,
    potentialCents: opportunity.monthlyPotentialCents,
    observedCents: rawReductionCents,
    differenceCents,
    compensatedByOtherCategories,
    compensationDeltaCents,
    periodStart: evaluationPeriodStart,
    periodEnd: evaluationPeriodEnd,
    coverageRatio: evaluationCoverageRatio,
    externalFactors,
    summary: compensatedByOtherCategories
      ? `Redução bruta observada de R$ ${(Number(rawReductionCents) / 100).toFixed(2)}, porém houve aumento de R$ ${(Number(compensationDeltaCents) / 100).toFixed(2)} em outras categorias.`
      : `Potencial R$ ${(Number(opportunity.monthlyPotentialCents) / 100).toFixed(2)} · Observado R$ ${(Number(rawReductionCents) / 100).toFixed(2)}.`,
    visibility: opportunity.visibility,
    ownerUserId: opportunity.ownerUserId,
    createdAt: nowIso,
  };
}
