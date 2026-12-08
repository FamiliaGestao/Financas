import crypto from "node:crypto";
import { centsToJsonString, sumCents } from "@/domain/money";
import type {
  FinancialPattern,
  FinancialPreference,
  MerchantCategoryMapping,
  RecommendationItem,
  SavingsOpportunity,
  Visibility,
} from "@/domain/types";
import { evaluateBudget } from "@/engines/bie/budget";
import { runWalkForwardBacktest } from "@/engines/backtesting/forecast-eval";
import { buildStructuredCopilotPayload } from "@/engines/copilot-prep/contracts";
import { evaluateDataQuality } from "@/engines/data-quality/quality";
import { evaluateDebts } from "@/engines/dme/debt";
import { buildContextualEducationCards } from "@/engines/education/contextual-education";
import { completeMissionRecord, createMissionFromRecommendation, MAX_ACTIVE_MISSIONS, selectDashboardPriorityMission } from "@/engines/fae/missions";
import { computeLedgerBalances } from "@/engines/fce/ledger";
import { computeFinancialHealthScore, compareHistoricalFhs } from "@/engines/fhe/health";
import { normalizeMerchantName, runFinancialIntelligenceEngine } from "@/engines/fie/intelligence";
import { evaluateGoals } from "@/engines/gpe/goals";
import { runRecommendationEngine } from "@/engines/re/recommendations";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";
import { runSavingsIntelligenceEngine, verifySavingsResult } from "@/engines/sie/savings";
import type { DashboardIntelligenceHighlight, SerializedIntelligenceOverview } from "@/lib/intelligence-types";
import { loadLocalDataset, saveLocalDataset } from "@/repositories/local-store";
import type { HouseholdDataset } from "@/repositories/types";
import { canWriteRole, type ScopedRecord, type SecurityContext } from "@/security/auth";
import { getMonthBounds, getTodayIso, resolveDatasetSecurityContext } from "./service-context";

function filterByIntelligenceScope<T extends ScopedRecord>(
  ctx: SecurityContext,
  scope: "shared" | "personal",
  records: readonly T[],
): T[] {
  if (scope === "shared") {
    // Isolamento estrito: espaço compartilhado jamais lê registros private de qualquer integrante (C12 & C20)
    return records.filter((r) => r.householdId === ctx.householdId && r.visibility === "shared");
  }
  return records.filter(
    (r) => r.householdId === ctx.householdId && r.visibility === "private" && r.ownerUserId === ctx.userId,
  );
}

function computeIntelligenceFingerprint(params: {
  scope: "shared" | "personal";
  today: string;
  txIdsAndAmounts: string[];
  accountBalances: string[];
  budgetIds: string[];
  goalIds: string[];
  debtIds: string[];
  prefKeys: string[];
}): string {
  const raw = JSON.stringify(params);
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
}

function upsertByKey<T extends { id: string }>(
  existing: T[],
  incoming: readonly T[],
  getKey: (item: T) => string,
  belongsToScope: (item: T) => boolean,
): T[] {
  const outsideScope = existing.filter((e) => !belongsToScope(e));
  const existingScopedMap = new Map<string, T>();
  for (const e of existing) {
    if (belongsToScope(e)) {
      existingScopedMap.set(getKey(e), e);
    }
  }
  const map = new Map<string, T>();
  for (const item of incoming) {
    const key = getKey(item);
    const prev = existingScopedMap.get(key);
    map.set(key, prev ? { ...item, id: prev.id } : item);
  }
  return [...outsideScope, ...Array.from(map.values())];
}

function computeScopedIntelligenceInternal(params: {
  dataset: HouseholdDataset;
  ctx: SecurityContext;
  scope: "shared" | "personal";
  today: string;
  persist: boolean;
  forceRecompute?: boolean;
}) {
  const { dataset, ctx, scope, today, persist, forceRecompute = false } = params;
  const visibility: Visibility = scope === "shared" ? "shared" : "private";
  const [curYear, curMonth] = today.split("-").map(Number);
  const { start: monthStart, end: monthEnd } = getMonthBounds(today);

  const accounts = filterByIntelligenceScope(ctx, scope, dataset.accounts);
  const entries = filterByIntelligenceScope(ctx, scope, dataset.journalEntries);
  const transactions = filterByIntelligenceScope(ctx, scope, dataset.transactions);
  const statements = filterByIntelligenceScope(ctx, scope, dataset.statements);
  const reserves = filterByIntelligenceScope(ctx, scope, dataset.reserves);
  const goals = filterByIntelligenceScope(ctx, scope, dataset.goals);
  const incomeSources = filterByIntelligenceScope(ctx, scope, dataset.incomeSources);
  const recurrences = filterByIntelligenceScope(ctx, scope, dataset.recurrences);
  const budgets = filterByIntelligenceScope(ctx, scope, dataset.budgets);
  const seasonalEvents = filterByIntelligenceScope(ctx, scope, dataset.seasonalEvents);
  const debts = filterByIntelligenceScope(ctx, scope, dataset.debts);
  const creditCards = filterByIntelligenceScope(ctx, scope, dataset.creditCards);
  const closures = filterByIntelligenceScope(ctx, scope, dataset.monthlyClosures);
  const preferences = filterByIntelligenceScope(ctx, scope, dataset.financialPreferences);
  const existingMappings = filterByIntelligenceScope(ctx, scope, dataset.merchantCategoryMappings);
  const existingPatterns = filterByIntelligenceScope(ctx, scope, dataset.financialPatterns);
  const existingOpportunities = filterByIntelligenceScope(ctx, scope, dataset.savingsOpportunities);
  const existingRecommendations = filterByIntelligenceScope(ctx, scope, dataset.recommendations);
  const scopedFeedback = dataset.recommendationFeedback.filter((fb) => fb.householdId === ctx.householdId);
  const scopedMissions = filterByIntelligenceScope(ctx, scope, dataset.financialMissions);
  const scopedSavingsResults = filterByIntelligenceScope(ctx, scope, dataset.savingsResults);
  const scopedFhsHistory = filterByIntelligenceScope(ctx, scope, dataset.financialHealthScores);

  const ledgerBalances = computeLedgerBalances(dataset.ledgerAccounts, entries);
  const accountsWithBalances: AccountWithBalance[] = accounts.map((acc) => ({
    ...acc,
    calculatedBalanceCents: ledgerBalances.data.rawAccountSums[acc.ledgerAccountId] ?? 0n,
  }));

  const fingerprint = computeIntelligenceFingerprint({
    scope,
    today,
    txIdsAndAmounts: transactions.map((t) => `${t.id}:${t.status}:${t.amountCents.toString()}:${t.categoryId ?? ""}`),
    accountBalances: accountsWithBalances.map((a) => `${a.id}:${a.calculatedBalanceCents.toString()}`),
    budgetIds: budgets.map((b) => `${b.id}:${b.status}:${b.version}`),
    goalIds: goals.map((g) => `${g.id}:${g.status}:${g.allocatedCents.toString()}`),
    debtIds: debts.map((d) => `${d.id}:${d.status}:${d.currentBalanceCents.toString()}`),
    prefKeys: preferences.map((p) => `${p.preferenceKey}:${p.preferenceValue}`),
  });

  const cacheKey = `${scope}:${ctx.userId}`;
  const prevCache = dataset.intelligenceCache[cacheKey];
  const cacheHit = Boolean(!forceRecompute && prevCache && prevCache.fingerprint === fingerprint);

  // 1. Camada de Qualidade de Dados & Maturidade
  const dq = evaluateDataQuality({
    today,
    accounts,
    incomeSources,
    transactions,
    closures,
    seasonalEvents,
  });

  // 2. Motores base do escopo
  const approvedBudget =
    budgets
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
    transactions,
    installments: dataset.installments,
    recurrences,
    seasonalEvents,
  });

  const sts = computeSafeToSpend({
    today,
    accounts: accountsWithBalances,
    reserves,
    goals,
    statements,
    transactions,
    incomeSources,
    recurrences,
    debts,
    safetyMarginCents: approvedBudget?.safetyMarginCents ?? 0n,
    approvedBudgetSlackCents: budgetEval.data.approvedBudgetSlackCents,
  });

  const debtReport = evaluateDebts({ debts });

  // 3. M03 — Financial Intelligence Engine (FIE)
  const fie = runFinancialIntelligenceEngine({
    today,
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility,
    transactions,
    categories: dataset.categories,
    incomeSources,
    creditCards,
    dataQuality: dq.data,
    existingPatterns,
    existingMappings,
  });

  // 4. M04 — Savings Intelligence Engine (SIE)
  const sie = runSavingsIntelligenceEngine({
    today,
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility,
    transactions,
    categories: dataset.categories,
    budgets,
    detectedRecurrences: fie.data.detectedRecurrences,
    costCreepFindings: fie.data.costCreepFindings,
    dataQuality: dq.data,
    preferences,
    existingOpportunities,
  });

  // 5. M08 — Financial Health Engine (FHE) + Estágio de Estabilização
  const existingFhsForPeriod =
    scopedFhsHistory.find(
      (f) =>
        f.periodYear === curYear &&
        f.periodMonth === curMonth &&
        f.engineVersion === "fhe-v1.0.0" &&
        f.ownerUserId === ctx.userId,
    ) ??
    scopedFhsHistory.find(
      (f) =>
        f.periodYear === curYear &&
        f.periodMonth === curMonth &&
        f.engineVersion === "fhe-v1.0.0",
    ) ??
    null;

  const prevFhsForPeriod =
    scopedFhsHistory
      .filter((f) => !(f.periodYear === curYear && f.periodMonth === curMonth && f.engineVersion === "fhe-v1.0.0"))
      .sort((a, b) => b.periodYear * 12 + b.periodMonth - (a.periodYear * 12 + a.periodMonth))[0] ?? null;

  const fhe = computeFinancialHealthScore({
    id:
      existingFhsForPeriod?.id ??
      `fhs-${scope}-${curYear}-${String(curMonth).padStart(2, "0")}-v1`,
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility,
    today,
    periodYear: curYear!,
    periodMonth: curMonth!,
    accounts: accountsWithBalances,
    incomeSources,
    transactions,
    debts,
    reserves,
    goals,
    budget: approvedBudget,
    budgetReport: approvedBudget ? budgetEval.data : null,
    safeToSpend: sts.data,
    dataQuality: dq.data,
    hasConfirmedNoDebts: dataset.onboarding.hasConfirmedNoDebts,
    essentialMonthlyEstimateCents: dataset.onboarding.essentialMonthlyEstimateCents,
    previousStage: prevFhsForPeriod?.stabilizationStage ?? null,
  });

  const fhsComparison = compareHistoricalFhs(fhe.data, prevFhsForPeriod);

  // 6. M09 — Recommendation Engine (RE)
  const hasHighCostDebt = debts.some(
    (d) => d.status === "active" && (d.debtType === "card_revolving" || d.debtType === "overdraft"),
  );
  const re = runRecommendationEngine({
    today,
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility,
    dataFingerprint: fingerprint,
    dataQuality: dq.data,
    safeToSpend: sts.data,
    safeToSpendLimitations: sts.meta.limitations,
    budgetReport: approvedBudget ? budgetEval.data : null,
    debtReport: debtReport.data,
    hasHighCostDebt,
    fhs: fhe.data,
    opportunities: sie.data.opportunities,
    consolidatedMonthlyPotentialCents: sie.data.consolidatedMonthlyPotentialCents,
    detectedRecurrences: fie.data.detectedRecurrences,
    costCreepFindings: fie.data.costCreepFindings,
    goals,
    reserves,
    feedbackHistory: scopedFeedback,
    existingRecommendations,
  });

  // 7. Backtesting Walk-Forward
  const backtesting = runWalkForwardBacktest({
    today,
    monthlySeries: dq.data.monthlyCoverage,
    targetMetric: "expense",
  });

  // 8. Metas e Educação Contextual Determinística
  const monthlyIncomeRefCents = sumCents(
    incomeSources.filter((s) => s.isActive && s.defaultAmountCents !== null).map((s) => s.defaultAmountCents!),
  );
  const goalReport = evaluateGoals({
    today,
    goals,
    reserves,
    availableMonthlySavingsCapacityCents: sts.data.untilEndOfMonth.safeToSpendCents,
  });
  const educationCards = buildContextualEducationCards({
    safeToSpend: sts.data,
    budgetReport: approvedBudget ? budgetEval.data : null,
    debtReport: debtReport.data,
    hasHighCostDebt,
    goalReport: goalReport.data,
    reserves,
    costCreepFindings: fie.data.costCreepFindings,
    savingsResults: scopedSavingsResults,
    futureInstallmentsCents: fie.data.behavioralSummary.futureInstallmentsTotalCents,
    monthlyIncomeCents: monthlyIncomeRefCents,
  });

  // 9. Preparação estruturada Ciclo D (Copilot Contracts)
  const copilotPrep = buildStructuredCopilotPayload({
    aiConsentEnabled: ctx.aiConsentEnabled,
    scope,
    safeToSpend: sts.data,
    safeToSpendAssumptions: sts.meta.assumptions,
    fhs: fhe.data,
    stage: fhe.stageResult,
    dataQuality: dq.data,
    consolidatedMonthlyPotentialCents: sie.data.consolidatedMonthlyPotentialCents,
    recommendations: re.data.activeRecommendations,
    engineVersions: {
      dq: dq.meta.version,
      fie: fie.meta.version,
      sie: sie.meta.version,
      fhe: fhe.meta.version,
      re: re.meta.version,
      backtesting: backtesting.meta.version,
    },
  });

  if (persist && canWriteRole(ctx.role) && !cacheHit) {
    const belongsScope = (r: ScopedRecord) =>
      scope === "shared"
        ? r.householdId === ctx.householdId && r.visibility === "shared"
        : r.householdId === ctx.householdId && r.visibility === "private" && r.ownerUserId === ctx.userId;

    dataset.financialPatterns = upsertByKey<FinancialPattern>(
      dataset.financialPatterns,
      fie.data.patterns,
      (p) => `${p.visibility}:${p.ownerUserId}:${p.idempotencyKey}`,
      belongsScope,
    );

    dataset.merchantCategoryMappings = upsertByKey<MerchantCategoryMapping>(
      dataset.merchantCategoryMappings,
      fie.data.learnedMappings,
      (m) => `${m.visibility}:${m.ownerUserId}:${m.normalizedMerchant}`,
      belongsScope,
    );

    dataset.savingsOpportunities = upsertByKey<SavingsOpportunity>(
      dataset.savingsOpportunities,
      sie.data.opportunities,
      (o) => `${o.visibility}:${o.ownerUserId}:${o.idempotencyKey}`,
      belongsScope,
    );

    dataset.recommendations = upsertByKey<RecommendationItem>(
      dataset.recommendations,
      re.data.recommendations,
      (r) => `${r.visibility}:${r.ownerUserId}:${r.dedupKey}`,
      belongsScope,
    );

    // Preserva versões antigas do FHS sem sobrescrever outras engineVersion ou outros períodos (C18)
    const otherFhs = dataset.financialHealthScores.filter(
      (f) =>
        !(
          belongsScope(f) &&
          f.periodYear === fhe.data.periodYear &&
          f.periodMonth === fhe.data.periodMonth &&
          f.engineVersion === fhe.data.engineVersion
        ),
    );
    dataset.financialHealthScores = [...otherFhs, fhe.data];

    // Registrar memória inferida apenas no escopo autorizado (sem vazar private no shared)
    if (fie.data.behavioralSummary.topCategoryId && dq.data.observationCount >= 4) {
      const topCat = dataset.categories.find((c) => c.id === fie.data.behavioralSummary.topCategoryId);
      const inferredKey = `inferred_top_category:${scope}:${ctx.userId}`;
      const existingPrefIdx = dataset.financialPreferences.findIndex(
        (p) => p.preferenceKey === inferredKey && belongsScope(p),
      );
      if (existingPrefIdx === -1 && topCat) {
        const pref: FinancialPreference = {
          id: crypto.randomUUID(),
          householdId: ctx.householdId,
          preferenceKey: inferredKey,
          preferenceValue: `Categoria predominante: ${topCat.name}`,
          source: "feedback",
          scopeType: scope === "shared" ? "household" : "user",
          confidenceStatus: "inferred",
          isInferred: true,
          evidence: [`Observado em ${dq.data.observationCount} movimentações do escopo ${scope}.`],
          visibility,
          ownerUserId: ctx.userId,
          updatedAt: today,
        };
        dataset.financialPreferences.push(pref);
      }
    }

    dataset.intelligenceCache[cacheKey] = {
      fingerprint,
      computedAt: today,
      summaryHash: `${fhe.data.score ?? "na"}:${re.data.recommendations.length}`,
    };

    saveLocalDataset(dataset);
  }

  return {
    today,
    scope,
    fingerprint,
    cacheHit,
    ledgerIntegrityCheckCents: ledgerBalances.data.netLedgerCheckCents,
    dq: dq.data,
    fie: fie.data,
    sie: sie.data,
    fhe: fhe.data,
    fhsComparison,
    stage: fhe.stageResult,
    re: re.data,
    missions: scopedMissions,
    savingsResults: scopedSavingsResults,
    fhsHistory: [
      ...scopedFhsHistory.filter(
        (f) =>
          !(
            f.periodYear === fhe.data.periodYear &&
            f.periodMonth === fhe.data.periodMonth &&
            f.engineVersion === fhe.data.engineVersion
          ),
      ),
      fhe.data,
    ].sort((a, b) => b.periodYear * 12 + b.periodMonth - (a.periodYear * 12 + a.periodMonth)),
    backtesting: backtesting.data,
    educationCards,
    preferences,
    copilotPrep,
  };
}

export function getSerializedIntelligenceOverview(params: {
  scope?: "shared" | "personal";
  sessionUserId?: string | null;
  todayOverride?: string;
  forceRecompute?: boolean;
  persist?: boolean;
} = {}): SerializedIntelligenceOverview {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const scope = params.scope ?? "shared";
  const today = params.todayOverride ?? getTodayIso();

  const res = computeScopedIntelligenceInternal({
    dataset,
    ctx,
    scope,
    today,
    persist: params.persist ?? true,
    forceRecompute: params.forceRecompute ?? false,
  });

  const catNameById = new Map(dataset.categories.map((c) => [c.id, c.name]));

  return {
    today,
    householdId: dataset.householdId,
    householdName: dataset.householdName,
    isDemoData: dataset.isDemoData,
    scope,
    currentUser: dataset.members.find((m) => m.userId === ctx.userId) ?? dataset.members[0]!,
    aiConsentEnabled: dataset.aiConsentEnabled,
    ledgerIntegrityCheckCents: centsToJsonString(res.ledgerIntegrityCheckCents),
    incrementalStatus: {
      cacheHit: res.cacheHit,
      fingerprint: res.fingerprint,
      computedAt: today,
    },
    dataQuality: {
      periodStart: res.dq.periodStart,
      periodEnd: res.dq.periodEnd,
      observationCount: res.dq.observationCount,
      activeAccountsCount: res.dq.activeAccountsCount,
      reconciledAccountsCount: res.dq.reconciledAccountsCount,
      completenessRatio: res.dq.completenessRatio,
      recencyScore: res.dq.recencyScore,
      reconciliationRatio: res.dq.reconciliationRatio,
      categorizedRatio: res.dq.categorizedRatio,
      estimatedRatio: res.dq.estimatedRatio,
      coverageRatio: res.dq.coverageRatio,
      grade: res.dq.grade,
      duplicateCandidateCount: res.dq.duplicateCandidateCount,
      uncategorizedCount: res.dq.uncategorizedCount,
      validFullMonths: res.dq.validFullMonths,
      partialMonths: res.dq.partialMonths,
      unrecordedMonths: res.dq.unrecordedMonths,
      criticalGaps: res.dq.criticalGaps,
      limitations: res.dq.limitations,
      maturityByCapability: res.dq.maturityByCapability,
    },
    fhs: {
      id: res.fhe.id,
      periodYear: res.fhe.periodYear,
      periodMonth: res.fhe.periodMonth,
      engineVersion: res.fhe.engineVersion,
      score: res.fhe.score,
      uncappedScore: res.fhe.uncappedScore,
      status: res.fhe.status,
      coverageRatio: res.fhe.coverageRatio,
      eligibleWeightPercent: res.fhe.eligibleWeightPercent,
      riskCapApplied: res.fhe.riskCapApplied,
      capReasons: res.fhe.capReasons,
      dimensions: res.fhe.dimensions,
      positiveFactors: res.fhe.positiveFactors,
      attentionFactors: res.fhe.attentionFactors,
      improvementOpportunities: res.fhe.improvementOpportunities,
      educationalDisclaimer: res.fhe.educationalDisclaimer,
      comparison: res.fhsComparison,
    },
    fhsHistory: res.fhsHistory.map((h) => ({
      id: h.id,
      periodYear: h.periodYear,
      periodMonth: h.periodMonth,
      engineVersion: h.engineVersion,
      score: h.score,
      status: h.status,
      coverageRatio: h.coverageRatio,
      riskCapApplied: h.riskCapApplied,
      stabilizationStage: h.stabilizationStage,
    })),
    stabilizationStage: res.stage,
    savings: {
      rawMonthlyTotalCents: centsToJsonString(res.sie.rawMonthlyTotalCents),
      consolidatedMonthlyPotentialCents: centsToJsonString(res.sie.consolidatedMonthlyPotentialCents),
      consolidatedAnnualPotentialCents: centsToJsonString(res.sie.consolidatedAnnualPotentialCents),
      overlapAvoidedMonthlyCents: centsToJsonString(res.sie.overlapAvoidedMonthlyCents),
      overlapGroups: res.sie.overlapGroups.map((g) => ({
        ...g,
        rawSumMonthlyCents: centsToJsonString(g.rawSumMonthlyCents),
        consolidatedMonthlyCents: centsToJsonString(g.consolidatedMonthlyCents),
        overlapEliminatedCents: centsToJsonString(g.overlapEliminatedCents),
      })),
      opportunities: res.sie.opportunities.map((o) => ({
        id: o.id,
        ruleId: o.ruleId,
        engineVersion: o.engineVersion,
        categoryId: o.categoryId,
        overlapGroupId: o.overlapGroupId,
        title: o.title,
        periodStart: o.periodStart,
        periodEnd: o.periodEnd,
        historicalCents: centsToJsonString(o.historicalCents),
        referenceCents: centsToJsonString(o.referenceCents),
        monthlyPotentialCents: centsToJsonString(o.monthlyPotentialCents),
        annualPotentialCents: centsToJsonString(o.annualPotentialCents),
        isRecurring: o.isRecurring,
        confidence: o.confidence,
        difficulty: o.difficulty,
        qolImpact: o.qolImpact,
        suggestedAction: o.suggestedAction,
        assumptions: o.assumptions,
        risks: o.risks,
        evidence: o.evidence,
        validUntil: o.validUntil,
        status: o.status,
        respectsProtectedCategory: o.respectsProtectedCategory,
      })),
      verificationResults: res.savingsResults.map((v) => ({
        id: v.id,
        opportunityId: v.opportunityId,
        missionId: v.missionId,
        classification: v.classification,
        potentialCents: centsToJsonString(v.potentialCents),
        observedCents: centsToJsonString(v.observedCents),
        differenceCents: centsToJsonString(v.differenceCents),
        compensatedByOtherCategories: v.compensatedByOtherCategories,
        compensationDeltaCents: centsToJsonString(v.compensationDeltaCents),
        periodStart: v.periodStart,
        periodEnd: v.periodEnd,
        coverageRatio: v.coverageRatio,
        externalFactors: v.externalFactors,
        summary: v.summary,
        createdAt: v.createdAt,
      })),
    },
    patterns: {
      behavioralSummary: {
        topMerchants: res.fie.behavioralSummary.topMerchants.map((m) => ({
          ...m,
          totalCents: centsToJsonString(m.totalCents),
        })),
        weekendSpendCents: centsToJsonString(res.fie.behavioralSummary.weekendSpendCents),
        weekdaySpendCents: centsToJsonString(res.fie.behavioralSummary.weekdaySpendCents),
        postSalary7DaySharePercent: res.fie.behavioralSummary.postSalary7DaySharePercent,
        topCategoryConcentrationPercent: res.fie.behavioralSummary.topCategoryConcentrationPercent,
        topCategoryId: res.fie.behavioralSummary.topCategoryId,
        creditDependencyPercent: res.fie.behavioralSummary.creditDependencyPercent,
        futureInstallmentsTotalCents: centsToJsonString(
          res.fie.behavioralSummary.futureInstallmentsTotalCents,
        ),
      },
      detectedRecurrences: res.fie.detectedRecurrences.map((r) => ({
        ...r,
        averageCents: centsToJsonString(r.averageCents),
      })),
      anomalies: res.fie.anomalies.map((a) => ({
        ...a,
        amountCents: centsToJsonString(a.amountCents),
        baselineMedianCents: centsToJsonString(a.baselineMedianCents),
        madCents: centsToJsonString(a.madCents),
        absoluteDeltaCents: centsToJsonString(a.absoluteDeltaCents),
      })),
      costCreepFindings: res.fie.costCreepFindings.map((c) => ({
        ...c,
        previousAverageCents: centsToJsonString(c.previousAverageCents),
        recentAverageCents: centsToJsonString(c.recentAverageCents),
        deltaCents: centsToJsonString(c.deltaCents),
      })),
      lifestyleInflation: res.fie.lifestyleInflation,
    },
    recommendations: res.re.activeRecommendations.map((r) => ({
      id: r.id,
      engineVersion: r.engineVersion,
      sourceEngine: r.sourceEngine,
      priorityTier: r.priorityTier,
      priorityScore: r.priorityScore,
      dedupKey: r.dedupKey,
      title: r.title,
      summary: r.summary,
      suggestedAction: r.suggestedAction,
      potentialMonthlyCents: centsToJsonString(r.potentialMonthlyCents),
      confidence: r.confidence,
      status: r.status,
      validUntil: r.validUntil,
      linkedOpportunityId: r.linkedOpportunityId ?? null,
      goalImpact: r.goalImpact
        ? {
            ...r.goalImpact,
            allocatedMonthlySavingCents: centsToJsonString(r.goalImpact.allocatedMonthlySavingCents),
          }
        : null,
      evidence: r.evidence,
      limitations: r.limitations,
    })),
    suppressedRejectedCount: res.re.suppressedRejectedCount,
    goalAllocationsSummary: res.re.goalAllocationsSummary.map((g) => ({
      ...g,
      allocatedMonthlySavingCents: centsToJsonString(g.allocatedMonthlySavingCents),
    })),
    missions: res.missions.map((m) => ({
      ...m,
      potentialImpactCents: centsToJsonString(m.potentialImpactCents),
      observedImpactCents: m.observedImpactCents !== null ? centsToJsonString(m.observedImpactCents) : null,
    })),
    maxActiveMissions: MAX_ACTIVE_MISSIONS,
    backtesting: {
      engineVersion: res.backtesting.engineVersion,
      eligibleMonthsCount: res.backtesting.eligibleMonthsCount,
      evaluatedStepsCount: res.backtesting.evaluatedStepsCount,
      recommendedMethod: res.backtesting.recommendedMethod,
      methods: res.backtesting.methods.map((m) => ({
        ...m,
        maeCents: centsToJsonString(m.maeCents),
        biasCents: centsToJsonString(m.biasCents),
      })),
      limitations: res.backtesting.limitations,
    },
    educationCards: res.educationCards,
    memory: {
      preferences: res.preferences.map((p) => ({
        id: p.id,
        preferenceKey: p.preferenceKey,
        preferenceValue: p.preferenceValue,
        source: p.source,
        scopeType: p.scopeType ?? (p.visibility === "shared" ? "household" : "user"),
        confidenceStatus: p.confidenceStatus ?? (p.isInferred ? "inferred" : "explicit"),
        isInferred: Boolean(p.isInferred),
        visibility: p.visibility,
        updatedAt: p.updatedAt,
      })),
      learnedMappings: res.fie.learnedMappings.map((m) => ({
        id: m.id,
        normalizedMerchant: m.normalizedMerchant,
        categoryId: m.categoryId,
        categoryName: catNameById.get(m.categoryId) ?? "Categoria",
        source: m.source,
        confidenceScore: m.confidenceScore,
        correctionCount: m.correctionCount,
        visibility: m.visibility,
        updatedAt: m.updatedAt,
      })),
      categories: dataset.categories
        .filter((c) => c.kind === "expense")
        .map((c) => ({
          id: c.id,
          name: c.name,
          managementClass: c.managementClass,
          isProtected: c.isProtected,
        })),
    },
    copilotPrep: res.copilotPrep,
  };
}

export function getDashboardIntelligenceHighlight(
  dataset: HouseholdDataset,
  ctx: SecurityContext,
  today: string,
): DashboardIntelligenceHighlight {
  // Dashboard principal usa estritamente escopo shared para não vazar private para outros membros
  const res = computeScopedIntelligenceInternal({
    dataset,
    ctx,
    scope: "shared",
    today,
    persist: false,
  });

  const priorityOpp =
    res.sie.opportunities
      .filter((o) => o.status !== "rejected" && o.status !== "expired")
      .sort((a, b) =>
        b.monthlyPotentialCents > a.monthlyPotentialCents ? 1 : -1,
      )[0] ?? null;

  const priorityMission = selectDashboardPriorityMission(res.missions);
  const riskAlert = res.fhe.capReasons[0] ?? null;
  const hasSufficientHistory = res.dq.observationCount >= 4;

  let smartEmptyStateMessage: string | null = null;
  if (res.dq.observationCount === 0) {
    smartEmptyStateMessage =
      dataset.incomeSources.some((s) => s.visibility === "shared") ||
      dataset.accounts.some((a) => a.visibility === "shared")
        ? "Já conseguimos identificar suas obrigações e contas cadastradas. Continue registrando as movimentações para que o Stravix reconheça seus padrões de consumo."
        : "Base inicial vazia: registre contas, renda e despesas reais para que o Stravix construa sua pontuação de saúde financeira e recomendações sem inventar números.";
  } else if (res.fhe.status === "unavailable") {
    smartEmptyStateMessage =
      "Estamos reunindo suas primeiras movimentações reais. Continue categorizando e conciliando suas contas para liberar o Financial Health Score completo.";
  }

  return {
    fhsScore: res.fhe.score,
    fhsStatus: res.fhe.status,
    fhsCoveragePercent: Math.round(res.fhe.coverageRatio * 100),
    fhsRiskCapApplied: res.fhe.riskCapApplied,
    stabilizationStageTitle: res.stage.title,
    consolidatedMonthlyPotentialCents: centsToJsonString(res.sie.consolidatedMonthlyPotentialCents),
    priorityOpportunityTitle: priorityOpp?.title ?? null,
    priorityOpportunityMonthlyCents: priorityOpp
      ? centsToJsonString(priorityOpp.monthlyPotentialCents)
      : null,
    priorityMission: priorityMission
      ? {
          id: priorityMission.id,
          title: priorityMission.title,
          dueDate: priorityMission.dueDate,
          potentialImpactCents: centsToJsonString(priorityMission.potentialImpactCents),
        }
      : null,
    riskAlert,
    smartEmptyStateMessage,
    hasSufficientHistory,
  };
}

// =============================================================================
// Mutações auditadas (exigem papel de escrita — Viewer bloqueado com 403)
// =============================================================================

export function respondToDetectedRecurrenceService(input: {
  patternId: string;
  action: "confirmed" | "rejected";
  scope?: "shared" | "personal";
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const pattern = dataset.financialPatterns.find(
    (p) =>
      (p.id === input.patternId || p.idempotencyKey === input.patternId) &&
      p.householdId === ctx.householdId &&
      (p.visibility === "shared" || p.ownerUserId === ctx.userId),
  );
  if (!pattern) {
    throw new Error("NOT_FOUND: padrão recorrente não encontrado no escopo autorizado.");
  }

  pattern.confirmationStatus = input.action;
  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: `intelligence.recurrence_${input.action}`,
    entityType: "financial_pattern",
    entityId: pattern.id,
    createdAt: new Date().toISOString(),
  });
  saveLocalDataset(dataset);
  return { ok: true, status: pattern.confirmationStatus };
}

export function submitRecommendationFeedbackService(input: {
  recommendationId: string;
  action: "accepted" | "rejected" | "snoozed" | "not_applicable" | "review_requested";
  reason?: string;
  snoozeDays?: number;
  scope?: "shared" | "personal";
  sessionUserId?: string | null;
  todayOverride?: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const today = input.todayOverride ?? getTodayIso();
  const rec = dataset.recommendations.find(
    (r) =>
      r.id === input.recommendationId &&
      r.householdId === ctx.householdId &&
      (r.visibility === "shared" || r.ownerUserId === ctx.userId),
  );
  if (!rec) {
    throw new Error("NOT_FOUND: recomendação não encontrada no escopo autorizado.");
  }

  dataset.recommendationFeedback.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    recommendationId: rec.id,
    action: input.action,
    reason: input.reason ?? null,
    dataFingerprint: rec.dataFingerprint,
    actorUserId: ctx.userId,
    createdAt: new Date().toISOString(),
  });

  if (input.action === "accepted") {
    rec.status = "accepted";
  } else if (input.action === "rejected" || input.action === "not_applicable") {
    rec.status = "rejected";
  } else if (input.action === "snoozed") {
    rec.status = "snoozed";
    const dt = new Date(`${today}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + (input.snoozeDays ?? 14));
    rec.snoozeUntil = dt.toISOString().slice(0, 10);
  } else {
    rec.status = "open";
  }

  if (rec.linkedOpportunityId) {
    const opp = dataset.savingsOpportunities.find((o) => o.id === rec.linkedOpportunityId);
    if (opp) {
      opp.status =
        input.action === "accepted"
          ? "accepted"
          : input.action === "rejected" || input.action === "not_applicable"
            ? "rejected"
            : input.action === "snoozed"
              ? "snoozed"
              : "open";
    }
  }

  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: `intelligence.recommendation_${input.action}`,
    entityType: "recommendation",
    entityId: rec.id,
    reason: input.reason ?? null,
    createdAt: new Date().toISOString(),
  });
  saveLocalDataset(dataset);
  return { ok: true, status: rec.status };
}

export function activateMissionFromRecommendationService(input: {
  recommendationId: string;
  dueDate?: string;
  sessionUserId?: string | null;
  todayOverride?: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const today = input.todayOverride ?? getTodayIso();
  const rec = dataset.recommendations.find(
    (r) =>
      r.id === input.recommendationId &&
      r.householdId === ctx.householdId &&
      (r.visibility === "shared" || r.ownerUserId === ctx.userId),
  );
  if (!rec) {
    throw new Error("NOT_FOUND: recomendação não encontrada.");
  }

  const contextMissions = dataset.financialMissions.filter(
    (m) =>
      m.householdId === ctx.householdId &&
      m.visibility === rec.visibility &&
      (rec.visibility === "shared" || m.ownerUserId === rec.ownerUserId),
  );

  const mission = createMissionFromRecommendation({
    id: crypto.randomUUID(),
    recommendation: rec,
    existingMissions: contextMissions,
    today,
    dueDate: input.dueDate,
    assignedTo: ctx.userId,
  });

  if (!dataset.financialMissions.some((m) => m.id === mission.id)) {
    dataset.financialMissions.push(mission);
  }
  rec.status = "in_progress";

  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: "intelligence.mission_activated",
    entityType: "financial_mission",
    entityId: mission.id,
    createdAt: new Date().toISOString(),
  });
  saveLocalDataset(dataset);
  return { ok: true, missionId: mission.id };
}

export function completeFinancialMissionService(input: {
  missionId: string;
  sessionUserId?: string | null;
  todayOverride?: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const today = input.todayOverride ?? getTodayIso();
  const idx = dataset.financialMissions.findIndex(
    (m) =>
      m.id === input.missionId &&
      m.householdId === ctx.householdId &&
      (m.visibility === "shared" || m.ownerUserId === ctx.userId),
  );
  if (idx === -1) {
    throw new Error("NOT_FOUND: missão financeira não encontrada.");
  }

  const mission = dataset.financialMissions[idx]!;
  const rec = dataset.recommendations.find((r) => r.id === mission.recommendationId);
  if (rec) {
    rec.status = "completed";
  }

  const { updatedMission, initialVerification } = completeMissionRecord({
    mission,
    today,
    verificationId: crypto.randomUUID(),
    linkedOpportunityId: rec?.linkedOpportunityId ?? null,
  });

  dataset.financialMissions[idx] = updatedMission;
  dataset.savingsResults.push(initialVerification);

  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: "intelligence.mission_completed_pending_verification",
    entityType: "financial_mission",
    entityId: mission.id,
    createdAt: new Date().toISOString(),
  });
  saveLocalDataset(dataset);
  return {
    ok: true,
    verificationPending: true,
    verificationClassification: initialVerification.classification,
  };
}

export function dismissFinancialMissionService(input: {
  missionId: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const mission = dataset.financialMissions.find(
    (m) =>
      m.id === input.missionId &&
      m.householdId === ctx.householdId &&
      (m.visibility === "shared" || m.ownerUserId === ctx.userId),
  );
  if (!mission) {
    throw new Error("NOT_FOUND: missão financeira não encontrada.");
  }

  mission.status = "dismissed";
  saveLocalDataset(dataset);
  return { ok: true };
}

export function runSavingsVerificationService(input: {
  opportunityId: string;
  missionId?: string | null;
  baselinePeriodStart: string;
  baselinePeriodEnd: string;
  evaluationPeriodStart: string;
  evaluationPeriodEnd: string;
  evaluationPeriodComplete: boolean;
  evaluationCoverageRatio?: number;
  sessionUserId?: string | null;
  todayOverride?: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const opp = dataset.savingsOpportunities.find(
    (o) =>
      o.id === input.opportunityId &&
      o.householdId === ctx.householdId &&
      (o.visibility === "shared" || o.ownerUserId === ctx.userId),
  );
  if (!opp) {
    throw new Error("NOT_FOUND: oportunidade não encontrada.");
  }

  const scopedTxs =
    opp.visibility === "shared"
      ? dataset.transactions.filter((t) => t.householdId === ctx.householdId && t.visibility === "shared")
      : dataset.transactions.filter(
          (t) => t.householdId === ctx.householdId && t.visibility === "private" && t.ownerUserId === opp.ownerUserId,
        );

  const priorProvenCount = dataset.savingsResults.filter(
    (s) =>
      s.opportunityId === opp.id &&
      (s.classification === "observed" || s.classification === "validated_recurring"),
  ).length;

  const result = verifySavingsResult({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    opportunity: opp,
    missionId: input.missionId ?? null,
    baselinePeriodStart: input.baselinePeriodStart,
    baselinePeriodEnd: input.baselinePeriodEnd,
    evaluationPeriodStart: input.evaluationPeriodStart,
    evaluationPeriodEnd: input.evaluationPeriodEnd,
    evaluationPeriodComplete: input.evaluationPeriodComplete,
    evaluationCoverageRatio: input.evaluationCoverageRatio ?? (input.evaluationPeriodComplete ? 0.9 : 0.3),
    transactions: scopedTxs,
    consecutiveProvenPeriods: priorProvenCount + 1,
    nowIso: input.todayOverride ?? getTodayIso(),
  });

  dataset.savingsResults.push(result);
  if (result.classification === "observed" || result.classification === "validated_recurring") {
    opp.status = "verified";
    if (input.missionId) {
      const m = dataset.financialMissions.find((item) => item.id === input.missionId);
      if (m) {
        m.observedImpactCents = result.observedCents;
        m.verificationPending = false;
      }
    }
  }

  saveLocalDataset(dataset);
  return {
    ok: true,
    classification: result.classification,
    observedCents: centsToJsonString(result.observedCents),
  };
}

export function saveMerchantCategoryCorrectionService(input: {
  description: string;
  categoryId: string;
  visibility?: Visibility;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const normalized = normalizeMerchantName(input.description);
  const visibility = input.visibility ?? "shared";
  const existing = dataset.merchantCategoryMappings.find(
    (m) =>
      m.householdId === ctx.householdId &&
      m.normalizedMerchant === normalized &&
      m.visibility === visibility &&
      (visibility === "shared" || m.ownerUserId === ctx.userId),
  );

  const now = getTodayIso();
  if (existing) {
    existing.categoryId = input.categoryId;
    existing.source = "correction";
    existing.confidenceScore = 0.98;
    existing.correctionCount += 1;
    existing.updatedAt = now;
  } else {
    dataset.merchantCategoryMappings.push({
      id: crypto.randomUUID(),
      householdId: ctx.householdId,
      normalizedMerchant: normalized,
      categoryId: input.categoryId,
      source: "correction",
      confidenceScore: 0.95,
      correctionCount: 1,
      visibility,
      ownerUserId: ctx.userId,
      updatedAt: now,
    });
  }

  saveLocalDataset(dataset);
  return { ok: true, normalizedMerchant: normalized };
}

export function saveFinancialPreferenceService(input: {
  preferenceKey: string;
  preferenceValue: string;
  visibility?: Visibility;
  isInferred?: boolean;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const visibility = input.visibility ?? "shared";
  const now = getTodayIso();
  const existing = dataset.financialPreferences.find(
    (p) =>
      p.householdId === ctx.householdId &&
      p.preferenceKey === input.preferenceKey &&
      p.visibility === visibility &&
      (visibility === "shared" || p.ownerUserId === ctx.userId),
  );

  if (existing) {
    existing.preferenceValue = input.preferenceValue;
    existing.source = "explicit";
    existing.isInferred = input.isInferred ?? false;
    existing.confidenceStatus = existing.isInferred ? "inferred" : "explicit";
    existing.correctedBy = ctx.userId;
    existing.updatedAt = now;
  } else {
    dataset.financialPreferences.push({
      id: crypto.randomUUID(),
      householdId: ctx.householdId,
      preferenceKey: input.preferenceKey,
      preferenceValue: input.preferenceValue,
      source: "explicit",
      scopeType: visibility === "shared" ? "household" : "user",
      confidenceStatus: input.isInferred ? "inferred" : "explicit",
      isInferred: input.isInferred ?? false,
      visibility,
      ownerUserId: ctx.userId,
      updatedAt: now,
    });
  }

  saveLocalDataset(dataset);
  return { ok: true };
}

export function deleteFinancialPreferenceService(input: {
  preferenceId: string;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const idx = dataset.financialPreferences.findIndex(
    (p) =>
      p.id === input.preferenceId &&
      p.householdId === ctx.householdId &&
      (p.visibility === "shared" || p.ownerUserId === ctx.userId),
  );
  if (idx === -1) {
    throw new Error("NOT_FOUND: preferência/aprendizado não encontrado.");
  }

  dataset.financialPreferences.splice(idx, 1);
  saveLocalDataset(dataset);
  return { ok: true };
}

export function toggleCategoryProtectionService(input: {
  categoryId: string;
  isProtected: boolean;
  sessionUserId?: string | null;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, input.sessionUserId);
  if (!canWriteRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: integrante viewer possui acesso somente leitura.");
  }

  const cat = dataset.categories.find(
    (c) => c.id === input.categoryId && c.householdId === ctx.householdId,
  );
  if (!cat) {
    throw new Error("NOT_FOUND: categoria não encontrada.");
  }
  cat.isProtected = input.isProtected;
  saveLocalDataset(dataset);
  return { ok: true, isProtected: cat.isProtected };
}
