import { describe, expect, it } from "vitest";
import type {
  Budget,
  Debt,
  FinancialGoal,
  FinancialReserve,
  FinancialTransaction,
  IncomeSource,
  RecommendationFeedbackRecord,
} from "@/domain/types";
import { evaluateBudget } from "@/engines/bie/budget";
import { evaluateDataQuality } from "@/engines/data-quality/quality";
import { evaluateDebts } from "@/engines/dme/debt";
import {
  canActivateMission,
  completeMissionRecord,
  createMissionFromRecommendation,
  MAX_ACTIVE_MISSIONS,
  selectDashboardPriorityMission,
} from "@/engines/fae/missions";
import {
  compareHistoricalFhs,
  computeFinancialHealthScore,
  evaluateStabilizationStage,
} from "@/engines/fhe/health";
import {
  runRecommendationEngine,
  simulateGoalImpactsWithoutDoubleCounting,
} from "@/engines/re/recommendations";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";

const HH = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER = "11111111-1111-4111-8111-111111111111";

const ACC_OK: AccountWithBalance = {
  id: "acc-1",
  householdId: HH,
  name: "Conta Corrente",
  accountKind: "checking",
  ledgerAccountId: "la-1",
  reconciledBalanceCents: 300000n,
  reconciledAt: "2026-11-30",
  overdraftLimitCents: 0n,
  isProtected: false,
  visibility: "shared",
  ownerUserId: OWNER,
  isArchived: false,
  calculatedBalanceCents: 300000n,
};

const INC_OK: IncomeSource = {
  id: "inc-1",
  householdId: HH,
  name: "Salário",
  classification: "fixed",
  predictability: "high",
  expectedDay: 15,
  defaultAmountCents: 1000000n,
  accountId: "acc-1",
  dataStatus: "confirmed",
  visibility: "shared",
  ownerUserId: OWNER,
  isActive: true,
};

describe("FHE, RE & FAE (C08, C09, C10, C11, C13, C14, C18)", () => {
  it("C08 — Com menos de 50% de cobertura elegível, o FHS permanece indisponível", () => {
    const dq = evaluateDataQuality({
      today: "2026-11-30",
      accounts: [ACC_OK],
      incomeSources: [],
      transactions: [],
    });
    const sts = computeSafeToSpend({
      today: "2026-11-30",
      accounts: [ACC_OK],
      reserves: [],
      goals: [],
      statements: [],
      transactions: [],
      incomeSources: [],
      recurrences: [],
    });
    const res = computeFinancialHealthScore({
      id: "fhs-1",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      today: "2026-11-30",
      periodYear: 2026,
      periodMonth: 11,
      accounts: [ACC_OK],
      incomeSources: [],
      transactions: [],
      debts: [],
      reserves: [],
      goals: [],
      budget: null,
      budgetReport: null,
      safeToSpend: sts.data,
      dataQuality: dq.data,
      hasConfirmedNoDebts: false,
      essentialMonthlyEstimateCents: null,
    });

    expect(res.data.status).toBe("unavailable");
    expect(res.data.score).toBeNull();
    expect(res.data.coverageRatio).toBeLessThan(0.5);
  });

  it("C09 & C10 — Reserva alta com risco de caixa aplica teto 59; dívida rotativa aplica teto 55; transferência interna não infla poupança", () => {
    const txs: FinancialTransaction[] = [
      { id: "t-inc", householdId: HH, kind: "income", status: "posted", description: "Salário", amountCents: 1000000n, purchaseDate: "2026-11-05", paymentMethod: "transfer", accountId: "acc-1", categoryId: "cat-salario", installmentCount: 1, dataStatus: "confirmed", visibility: "shared", ownerUserId: OWNER, createdBy: OWNER },
      { id: "t-exp", householdId: HH, kind: "expense", status: "posted", description: "Aluguel e contas", amountCents: 950000n, purchaseDate: "2026-11-08", paymentMethod: "pix", accountId: "acc-1", categoryId: "cat-moradia", installmentCount: 1, dataStatus: "confirmed", visibility: "shared", ownerUserId: OWNER, createdBy: OWNER },
      // Transferência interna elevada (R$ 8.000) NÃO pode melhorar capacidade de economia (C10)!
      { id: "t-trf", householdId: HH, kind: "transfer", status: "posted", description: "Movimentação entre contas", amountCents: 800000n, purchaseDate: "2026-11-09", paymentMethod: "transfer", accountId: "acc-1", destinationAccountId: "acc-2", installmentCount: 1, dataStatus: "confirmed", visibility: "shared", ownerUserId: OWNER, createdBy: OWNER },
      // Conta essencial atrasada gerando risco de caixa/obrigação vencida
      { id: "t-due", householdId: HH, kind: "expense", status: "planned", description: "Energia Atrasada", amountCents: 400000n, purchaseDate: "2026-11-01", dueDate: "2026-11-15", paymentMethod: "boleto", accountId: "acc-1", categoryId: "cat-utilidades", installmentCount: 1, dataStatus: "confirmed", visibility: "shared", ownerUserId: OWNER, createdBy: OWNER },
    ];

    const reserves: FinancialReserve[] = [
      { id: "res-1", householdId: HH, name: "Reserva Grande", balanceCents: 6000000n, allocatedCents: 0n, isProtected: true, visibility: "shared", ownerUserId: OWNER },
    ];
    const budget: Budget = {
      id: "bud-1",
      householdId: HH,
      name: "Novembro",
      periodType: "monthly",
      periodYear: 2026,
      periodMonth: 11,
      version: 1,
      status: "approved",
      plannedIncomeCents: 1000000n,
      safetyMarginCents: 50000n,
      categories: [
        { id: "bc1", categoryId: "cat-moradia", envelopeName: "Moradia", plannedCents: 950000n, isSeasonalProvision: false, isContinuous: true },
      ],
      visibility: "shared",
      ownerUserId: OWNER,
      createdBy: OWNER,
      createdAt: "2026-11-01",
    };

    const dq = evaluateDataQuality({ today: "2026-11-30", accounts: [ACC_OK], incomeSources: [INC_OK], transactions: txs });
    const budEval = evaluateBudget({ today: "2026-11-30", periodStart: "2026-11-01", periodEnd: "2026-11-30", budget, categories: [], transactions: txs, installments: [], recurrences: [], seasonalEvents: [] });
    const sts = computeSafeToSpend({ today: "2026-11-30", accounts: [ACC_OK], reserves, goals: [], statements: [], transactions: txs, incomeSources: [INC_OK], recurrences: [] });

    const fhsCashCap = computeFinancialHealthScore({
      id: "fhs-cap59",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      today: "2026-11-30",
      periodYear: 2026,
      periodMonth: 11,
      accounts: [ACC_OK],
      incomeSources: [INC_OK],
      transactions: txs,
      debts: [],
      reserves,
      goals: [],
      budget,
      budgetReport: budEval.data,
      safeToSpend: sts.data,
      dataQuality: dq.data,
      hasConfirmedNoDebts: true,
      essentialMonthlyEstimateCents: 400000n,
    });

    // Economia observada = (10k - 9.5k)/10k = 5%, NÃO 85% por causa da transferência interna!
    const savDim = fhsCashCap.data.dimensions.find((d) => d.key === "capacidade_economia")!;
    expect(savDim.evidence).toContain("5.0%");
    expect(fhsCashCap.data.riskCapApplied).toBe(59);
    expect(fhsCashCap.data.score).toBeLessThanOrEqual(59);
    expect(fhsCashCap.data.dimensions.find((d) => d.key === "evolucao_objetivos")!.availability).toBe("not_applicable");

    // Com dívida rotativa ativa -> teto cai para 55 (menor teto pertinente)
    const revolvingDebt: Debt = {
      id: "d-rot",
      householdId: HH,
      creditor: "Cartão X",
      debtType: "card_revolving",
      originalAmountCents: 500000n,
      currentBalanceCents: 500000n,
      monthlyInterestRateBps: 1200,
      annualCetBps: null,
      totalInstallments: null,
      remainingInstallments: null,
      installmentAmountCents: 450000n,
      dueDay: 20,
      informedPayoffCents: null,
      status: "active",
      dataStatus: "confirmed",
      visibility: "shared",
      ownerUserId: OWNER,
    };

    const fhsCap55 = computeFinancialHealthScore({
      id: "fhs-cap55",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      today: "2026-11-30",
      periodYear: 2026,
      periodMonth: 11,
      accounts: [ACC_OK],
      incomeSources: [INC_OK],
      transactions: txs,
      debts: [revolvingDebt],
      reserves,
      goals: [],
      budget,
      budgetReport: budEval.data,
      safeToSpend: sts.data,
      dataQuality: dq.data,
      hasConfirmedNoDebts: false,
      essentialMonthlyEstimateCents: 400000n,
    });

    expect(fhsCap55.data.riskCapApplied).toBe(55);
    expect(fhsCap55.data.score).toBeLessThanOrEqual(55);
  });

  it("C18 — Mudança de metodologia preserva histórico comparando apenas versões iguais", () => {
    const prev = { engineVersion: "fhe-v0.9.0", score: 68 } as Parameters<typeof compareHistoricalFhs>[1];
    const curr = { engineVersion: "fhe-v1.0.0", score: 74 } as Parameters<typeof compareHistoricalFhs>[0];
    const diffVer = compareHistoricalFhs(curr, prev);
    expect(diffVer.comparable).toBe(false);
    expect(diffVer.note).toContain("fhe-v0.9.0 vs fhe-v1.0.0");

    const sameVer = compareHistoricalFhs(curr, { ...prev, engineVersion: "fhe-v1.0.0" } as Parameters<typeof compareHistoricalFhs>[1]);
    expect(sameVer.comparable).toBe(true);
    expect(sameVer.deltaScore).toBe(6);
  });

  it("C11, C13 & C14 — Respeita rejeição até mudança de dados, evita dupla alocação em metas concorrentes e limita 3 missões sem validar economia ao concluir", () => {
    const goals: FinancialGoal[] = [
      { id: "g1", householdId: HH, name: "Meta A (Prioritária)", targetCents: 100000n, allocatedCents: 50000n, plannedMonthlyContributionCents: 10000n, priority: 1, status: "active", visibility: "shared", ownerUserId: OWNER },
      { id: "g2", householdId: HH, name: "Meta B (Secundária)", targetCents: 200000n, allocatedCents: 0n, plannedMonthlyContributionCents: 10000n, priority: 2, status: "active", visibility: "shared", ownerUserId: OWNER },
    ];

    // C13: Pool de economia de R$ 300/mês não pode ser alocado R$ 300 integral em ambas metas quando Meta A consome os R$ 300 disponíveis (ou restante dela)
    const sim = simulateGoalImpactsWithoutDoubleCounting({
      goals,
      consolidatedMonthlySavingCents: 30000n,
    });
    const totalAllocated = sim.allocationsSummary.reduce((acc, s) => acc + s.allocatedMonthlySavingCents, 0n);
    expect(totalAllocated).toBeLessThanOrEqual(30000n);
    expect(sim.impactByGoalId.get("g1")!.isSimulatedOnly).toBe(true);

    // C11: Feedback rejected oculta recomendação enquanto dataFingerprint não mudar
    const dq = evaluateDataQuality({ today: "2026-11-30", accounts: [ACC_OK], incomeSources: [INC_OK], transactions: [] });
    const sts = computeSafeToSpend({ today: "2026-11-30", accounts: [ACC_OK], reserves: [], goals, statements: [], transactions: [], incomeSources: [INC_OK], recurrences: [] });
    const debtReport = evaluateDebts({ debts: [] });
    const fhs = computeFinancialHealthScore({
      id: "fhs-re",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      today: "2026-11-30",
      periodYear: 2026,
      periodMonth: 11,
      accounts: [ACC_OK],
      incomeSources: [INC_OK],
      transactions: [],
      debts: [],
      reserves: [],
      goals,
      budget: null,
      budgetReport: null,
      safeToSpend: sts.data,
      dataQuality: dq.data,
      hasConfirmedNoDebts: true,
      essentialMonthlyEstimateCents: null,
    });

    // Primeiro roda sem rejeição
    const reInitial = runRecommendationEngine({
      today: "2026-11-30",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      dataFingerprint: "fp-v1",
      dataQuality: { ...dq.data, observationCount: 2 },
      safeToSpend: sts.data,
      budgetReport: null,
      debtReport: debtReport.data,
      fhs: fhs.data,
      opportunities: [],
      consolidatedMonthlyPotentialCents: 0n,
      detectedRecurrences: [],
      costCreepFindings: [],
      goals,
      reserves: [],
    });
    expect(reInitial.data.activeRecommendations.length).toBeGreaterThan(0);
    const targetRec = reInitial.data.activeRecommendations[0]!;

    const feedback: RecommendationFeedbackRecord[] = [
      { id: "fb-1", householdId: HH, recommendationId: targetRec.id, action: "rejected", reason: "Não agora", dataFingerprint: "fp-v1", actorUserId: OWNER, createdAt: "2026-11-30T10:00:00Z" },
    ];
    const reAfterReject = runRecommendationEngine({
      today: "2026-11-30",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      dataFingerprint: "fp-v1",
      dataQuality: { ...dq.data, observationCount: 2 },
      safeToSpend: sts.data,
      budgetReport: null,
      debtReport: debtReport.data,
      fhs: fhs.data,
      opportunities: [],
      consolidatedMonthlyPotentialCents: 0n,
      detectedRecurrences: [],
      costCreepFindings: [],
      goals,
      reserves: [],
      feedbackHistory: feedback,
    });
    expect(reAfterReject.data.activeRecommendations.some((r) => r.id === targetRec.id)).toBe(false);
    expect(reAfterReject.data.suppressedRejectedCount).toBe(1);

    // Mudança relevante de dados (fp-v2) reabre elegibilidade
    const reChangedData = runRecommendationEngine({
      today: "2026-11-30",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      dataFingerprint: "fp-v2",
      dataQuality: { ...dq.data, observationCount: 2 },
      safeToSpend: sts.data,
      budgetReport: null,
      debtReport: debtReport.data,
      fhs: fhs.data,
      opportunities: [],
      consolidatedMonthlyPotentialCents: 0n,
      detectedRecurrences: [],
      costCreepFindings: [],
      goals,
      reserves: [],
      feedbackHistory: feedback,
    });
    expect(reChangedData.data.activeRecommendations.some((r) => r.id === targetRec.id)).toBe(true);

    // Testa consolidação completa no RE: risco alto + orçamento excedido + oportunidade + cost creep + lacunas + feedback accepted/snoozed/review_requested
    const reRich = runRecommendationEngine({
      today: "2026-11-30",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      dataFingerprint: "fp-rich",
      dataQuality: { ...dq.data, observationCount: 10, uncategorizedCount: 2, categorizedRatio: 0.8 },
      safeToSpend: {
        ...sts.data,
        overdueObligationsCents: 15000n,
        untilEndOfMonth: { ...sts.data.untilEndOfMonth, cashDeficitRiskCents: 20000n, firstRiskDate: "2026-11-28" },
      },
      budgetReport: {
        budgetId: "b1",
        periodType: "monthly",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        isApproved: true,
        plannedIncomeCents: 1000000n,
        totalPlannedExpensesCents: 400000n,
        seasonalProvisionTotalCents: 0n,
        totalRealizedExpensesCents: 500000n,
        totalCommittedFutureCents: 0n,
        totalProjectedEndCents: 500000n,
        plannedSurplusOrDeficitCents: 500000n,
        approvedBudgetSlackCents: 0n,
        envelopes: [
          {
            categoryId: "cat-delivery",
            envelopeName: "Delivery",
            managementClass: "flexible",
            isProtected: false,
            isSeasonalProvision: false,
            plannedCents: 50000n,
            realizedCents: 80000n,
            committedCents: 0n,
            remainingCents: 0n,
            overspentCents: 30000n,
            utilizationPercent: 160,
            projectedEndCents: 80000n,
            status: "exceeded",
          },
        ],
        rebalanceSuggestions: [],
      },
      debtReport: debtReport.data,
      hasHighCostDebt: true,
      fhs: fhs.data,
      opportunities: [
        {
          id: "opp-rich-1",
          householdId: HH,
          ruleId: "SIE_FEES_AND_INTEREST",
          engineVersion: "sie-v1.0.0",
          categoryId: null,
          overlapGroupId: "grp-1",
          coveredTransactionIds: [],
          title: "Eliminar juros",
          periodStart: "2026-11-01",
          periodEnd: "2026-11-30",
          historicalCents: 12000n,
          referenceCents: 0n,
          monthlyPotentialCents: 12000n,
          annualPotentialCents: 144000n,
          isRecurring: true,
          executionCostCents: 0n,
          confidence: "high",
          difficulty: "low",
          qolImpact: "minimal",
          suggestedAction: "Ativar débito automático",
          assumptions: [],
          risks: [],
          evidence: [],
          validUntil: "2026-12-30",
          status: "open",
          idempotencyKey: "fees-1",
          respectsProtectedCategory: true,
          visibility: "shared",
          ownerUserId: OWNER,
        },
      ],
      consolidatedMonthlyPotentialCents: 12000n,
      detectedRecurrences: [
        {
          id: "pat-1",
          idempotencyKey: "p1",
          normalizedMerchant: "NET",
          description: "Net",
          kind: "expense",
          categoryId: null,
          paymentMethod: "pix",
          frequency: "monthly",
          averageCents: 12000n,
          occurrenceCount: 3,
          lastDate: "2026-11-10",
          confirmationStatus: "detected",
          autoConfirmed: false,
          evidence: [],
          disclaimer: "",
        },
      ],
      costCreepFindings: [
        {
          id: "cc-1",
          normalizedMerchant: "TV",
          categoryId: null,
          previousAverageCents: 8000n,
          recentAverageCents: 12000n,
          deltaCents: 4000n,
          percentageIncrease: 50,
          changeKind: "total_value_increase",
          periodLabel: "2026-09->2026-11",
          evidence: [],
          disclaimer: "",
        },
      ],
      goals,
      reserves: [],
      feedbackHistory: [
        { id: "f1", householdId: HH, recommendationId: "rec-crit-overdue-obligations", action: "accepted", dataFingerprint: "fp-rich", actorUserId: OWNER, createdAt: "2026-11-30" },
        { id: "f2", householdId: HH, recommendationId: "rec-int-budget-rebalance", action: "snoozed", dataFingerprint: "fp-rich", actorUserId: OWNER, createdAt: "2026-11-30" },
        { id: "f3", householdId: HH, recommendationId: "rec-strat-categorize-gaps", action: "review_requested", dataFingerprint: "fp-rich", actorUserId: OWNER, createdAt: "2026-11-30" },
      ],
    });
    expect(reRich.data.activeRecommendations[0]!.priorityTier).toBe("critical");
    expect(reRich.data.recommendations.some((r) => r.status === "accepted")).toBe(true);
    expect(reRich.data.recommendations.some((r) => r.status === "snoozed")).toBe(true);

    // C14 & Limite de 3 missões ativas
    const m1 = createMissionFromRecommendation({ id: "m1", recommendation: { ...targetRec, id: "r1" }, existingMissions: [], today: "2026-11-30" });
    const m2 = createMissionFromRecommendation({ id: "m2", recommendation: { ...targetRec, id: "r2" }, existingMissions: [m1], today: "2026-11-30" });
    const m3 = createMissionFromRecommendation({ id: "m3", recommendation: { ...targetRec, id: "r3" }, existingMissions: [m1, m2], today: "2026-11-30" });
    expect(canActivateMission([m1, m2, m3])).toBe(false);
    expect(() =>
      createMissionFromRecommendation({
        id: "m4",
        recommendation: { ...targetRec, id: "r4" },
        existingMissions: [m1, m2, m3],
        today: "2026-11-30",
      }),
    ).toThrow(/MISSION_LIMIT_REACHED/);
    expect(MAX_ACTIVE_MISSIONS).toBe(3);
    expect(selectDashboardPriorityMission([m1, m2, m3])).not.toBeNull();

    const completed = completeMissionRecord({
      mission: m1,
      today: "2026-12-01",
      verificationId: "ver-1",
    });
    expect(completed.updatedMission.status).toBe("completed");
    expect(completed.updatedMission.verificationPending).toBe(true);
    expect(completed.initialVerification.classification).toBe("unproven");
  });

  it("avalia os 5 estágios da Jornada de Estabilização incluindo regressão não punitiva", () => {
    const prosp = evaluateStabilizationStage({
      hasBasicVisibility: true,
      monthlyIncomeCents: 1000000n,
      monthlyExpenseCents: 700000n,
      overdueObligationsCents: 0n,
      cashDeficitRiskCents: 0n,
      hasNegativeCheckingBalance: false,
      hasHighCostDebt: false,
      debtCommitmentRatio: 0.05,
      essentialCoverageMonths: 7,
      monthlySavingsRate: 0.25,
      hasActiveViableGoal: true,
      previousStage: "crescimento",
    });
    expect(prosp.stage).toBe("prosperidade_sustentavel");
    expect(prosp.regressedFromPrevious).toBe(false);

    // Regressão não punitiva se surgir risco/dívida cara
    const regressed = evaluateStabilizationStage({
      hasBasicVisibility: true,
      monthlyIncomeCents: 1000000n,
      monthlyExpenseCents: 1100000n,
      overdueObligationsCents: 100000n,
      cashDeficitRiskCents: 50000n,
      hasNegativeCheckingBalance: false,
      hasHighCostDebt: true,
      debtCommitmentRatio: 0.42,
      essentialCoverageMonths: 1,
      monthlySavingsRate: -0.1,
      hasActiveViableGoal: false,
      previousStage: "seguranca",
    });
    expect(regressed.stage).toBe("conhecimento");
    expect(regressed.regressedFromPrevious).toBe(true);
  });
});
