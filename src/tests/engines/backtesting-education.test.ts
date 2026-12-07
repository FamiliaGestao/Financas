import { describe, expect, it } from "vitest";
import type { MonthlyCoverageSummary } from "@/domain/types";
import { runWalkForwardBacktest } from "@/engines/backtesting/forecast-eval";
import {
  buildStructuredCopilotPayload,
  VITA_COPILOT_TOOL_CONTRACTS,
} from "@/engines/copilot-prep/contracts";
import { evaluateDataQuality } from "@/engines/data-quality/quality";
import { evaluateDebts } from "@/engines/dme/debt";
import { buildContextualEducationCards } from "@/engines/education/contextual-education";
import { computeFinancialHealthScore } from "@/engines/fhe/health";
import { evaluateGoals } from "@/engines/gpe/goals";
import { computeSafeToSpend } from "@/engines/safe-to-spend/safe-to-spend";

describe("Backtesting Walk-Forward, Contextual Education & Copilot Prep (C15)", () => {
  it("C15 — Executa avaliação walk-forward estrita sem vazamento futuro e trata série curta/denominador zero", () => {
    const short = runWalkForwardBacktest({
      today: "2026-12-01",
      monthlySeries: [
        { yearMonth: "2026-09", observationCount: 3, isCompleteMonth: true, isPartialMonth: false, observationNature: "reconciled", totalExpenseCents: 300000n, totalIncomeCents: 500000n },
        { yearMonth: "2026-10", observationCount: 3, isCompleteMonth: true, isPartialMonth: false, observationNature: "reconciled", totalExpenseCents: 310000n, totalIncomeCents: 500000n },
      ],
    });
    expect(short.data.evaluatedStepsCount).toBe(0);
    expect(short.data.recommendedMethod).toBeNull();

    const series: MonthlyCoverageSummary[] = [
      { yearMonth: "2026-06", observationCount: 5, isCompleteMonth: true, isPartialMonth: false, observationNature: "reconciled", totalExpenseCents: 300000n, totalIncomeCents: 600000n },
      { yearMonth: "2026-07", observationCount: 5, isCompleteMonth: true, isPartialMonth: false, observationNature: "reconciled", totalExpenseCents: 320000n, totalIncomeCents: 600000n },
      { yearMonth: "2026-08", observationCount: 5, isCompleteMonth: true, isPartialMonth: false, observationNature: "reconciled", totalExpenseCents: 310000n, totalIncomeCents: 600000n },
      { yearMonth: "2026-09", observationCount: 5, isCompleteMonth: true, isPartialMonth: false, observationNature: "reconciled", totalExpenseCents: 330000n, totalIncomeCents: 600000n },
      { yearMonth: "2026-10", observationCount: 5, isCompleteMonth: true, isPartialMonth: false, observationNature: "reconciled", totalExpenseCents: 340000n, totalIncomeCents: 600000n },
      // Mês parcial não entra no backtesting!
      { yearMonth: "2026-11", observationCount: 1, isCompleteMonth: false, isPartialMonth: true, observationNature: "estimated", totalExpenseCents: 50000n, totalIncomeCents: 0n },
    ];

    const res = runWalkForwardBacktest({
      today: "2026-12-01",
      monthlySeries: series,
      minTrainSize: 3,
    });

    expect(res.data.eligibleMonthsCount).toBe(5);
    expect(res.data.evaluatedStepsCount).toBe(2);
    expect(res.data.methods).toHaveLength(5);
    expect(res.data.recommendedMethod).not.toBeNull();

    // Garante ausência de vazamento futuro em cada passo
    for (const step of res.data.stepsTrace) {
      expect(step.usedHistoryEndPeriod < step.targetPeriod).toBe(true);
    }

    // Denominador zero: despesas todas 0n -> WAPE deve ser null sem NaN nem Infinity
    const zeroSeries: MonthlyCoverageSummary[] = [
      { yearMonth: "2026-06", observationCount: 1, isCompleteMonth: true, isPartialMonth: false, observationNature: "confirmed_zero_spend", totalExpenseCents: 0n, totalIncomeCents: 0n },
      { yearMonth: "2026-07", observationCount: 1, isCompleteMonth: true, isPartialMonth: false, observationNature: "confirmed_zero_spend", totalExpenseCents: 0n, totalIncomeCents: 0n },
      { yearMonth: "2026-08", observationCount: 1, isCompleteMonth: true, isPartialMonth: false, observationNature: "confirmed_zero_spend", totalExpenseCents: 0n, totalIncomeCents: 0n },
      { yearMonth: "2026-09", observationCount: 1, isCompleteMonth: true, isPartialMonth: false, observationNature: "confirmed_zero_spend", totalExpenseCents: 0n, totalIncomeCents: 0n },
    ];
    const zeroBt = runWalkForwardBacktest({ today: "2026-10-01", monthlySeries: zeroSeries });
    expect(zeroBt.data.methods.every((m) => m.wapePercent === null && m.maeCents === 0n)).toBe(true);
  });

  it("gera educação contextual determinística e aplica contratos e sanitização Ciclo D", () => {
    const sts = computeSafeToSpend({
      today: "2026-11-30",
      accounts: [
        {
          id: "a1",
          householdId: "hh1",
          name: "Conta",
          accountKind: "checking",
          ledgerAccountId: "la1",
          reconciledBalanceCents: 100000n,
          overdraftLimitCents: 0n,
          isProtected: false,
          visibility: "shared",
          ownerUserId: "u1",
          isArchived: false,
          calculatedBalanceCents: 100000n,
        },
      ],
      reserves: [],
      goals: [
        {
          id: "g1",
          householdId: "hh1",
          name: "Casa",
          targetCents: 10000000n,
          allocatedCents: 0n,
          plannedMonthlyContributionCents: 50000n,
          deadlineDate: "2027-06-01",
          priority: 1,
          status: "active",
          visibility: "shared",
          ownerUserId: "u1",
        },
      ],
      statements: [],
      transactions: [
        {
          id: "t1",
          householdId: "hh1",
          kind: "expense",
          status: "planned",
          description: "Conta alta",
          amountCents: 250000n,
          purchaseDate: "2026-11-28",
          dueDate: "2026-11-30",
          paymentMethod: "boleto",
          accountId: "a1",
          installmentCount: 1,
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: "u1",
          createdBy: "u1",
        },
      ],
      incomeSources: [],
      recurrences: [],
    });

    const debtReport = evaluateDebts({ debts: [] });
    const goalReport = evaluateGoals({
      today: "2026-11-30",
      goals: [
        {
          id: "g1",
          householdId: "hh1",
          name: "Casa",
          targetCents: 10000000n,
          allocatedCents: 0n,
          plannedMonthlyContributionCents: 50000n,
          deadlineDate: "2027-06-01",
          priority: 1,
          status: "active",
          visibility: "shared",
          ownerUserId: "u1",
        },
      ],
      reserves: [],
      availableMonthlySavingsCapacityCents: 50000n,
    });

    const cards = buildContextualEducationCards({
      safeToSpend: sts.data,
      budgetReport: {
        budgetId: "b1",
        periodType: "monthly",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        isApproved: true,
        plannedIncomeCents: 500000n,
        totalPlannedExpensesCents: 300000n,
        seasonalProvisionTotalCents: 0n,
        totalRealizedExpensesCents: 350000n,
        totalCommittedFutureCents: 0n,
        totalProjectedEndCents: 350000n,
        plannedSurplusOrDeficitCents: 150000n,
        approvedBudgetSlackCents: 0n,
        envelopes: [
          {
            categoryId: "c1",
            envelopeName: "Lazer",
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
      goalReport: goalReport.data,
      reserves: [],
      costCreepFindings: [
        {
          id: "cr1",
          normalizedMerchant: "INTERNET",
          categoryId: null,
          previousAverageCents: 10000n,
          recentAverageCents: 15000n,
          deltaCents: 5000n,
          percentageIncrease: 50,
          changeKind: "total_value_increase",
          periodLabel: "2026-10 -> 2026-11",
          evidence: [],
          disclaimer: "",
        },
      ],
      savingsResults: [
        {
          id: "sv1",
          householdId: "hh1",
          opportunityId: "op1",
          missionId: null,
          classification: "observed",
          potentialCents: 20000n,
          observedCents: 15000n,
          differenceCents: 5000n,
          compensatedByOtherCategories: false,
          compensationDeltaCents: 0n,
          periodStart: "2026-10-01",
          periodEnd: "2026-10-31",
          coverageRatio: 0.9,
          externalFactors: [],
          summary: "Economia comprovada de R$ 150",
          visibility: "shared",
          ownerUserId: "u1",
          createdAt: "2026-11-30",
        },
      ],
      futureInstallmentsCents: 200000n,
      monthlyIncomeCents: 500000n,
    });

    expect(cards.length).toBe(8);
    expect(VITA_COPILOT_TOOL_CONTRACTS.every((c) => c.readOnly && c.requiresAiConsent)).toBe(true);

    const dq = evaluateDataQuality({ today: "2026-11-30", accounts: [], incomeSources: [], transactions: [] });
    const fhe = computeFinancialHealthScore({
      id: "f1",
      householdId: "hh1",
      ownerUserId: "u1",
      visibility: "shared",
      today: "2026-11-30",
      periodYear: 2026,
      periodMonth: 11,
      accounts: [],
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

    // Consentimento desligado bloqueia payload estruturado
    const blocked = buildStructuredCopilotPayload({
      aiConsentEnabled: false,
      scope: "shared",
      safeToSpend: sts.data,
      fhs: fhe.data,
      stage: fhe.stageResult,
      dataQuality: dq.data,
      consolidatedMonthlyPotentialCents: 0n,
      recommendations: [],
      engineVersions: { fhe: "fhe-v1.0.0" },
    });
    expect(blocked.consentGranted).toBe(false);
    expect(blocked.redactedReason).toContain("AI_CONSENT_DISABLED");

    // Consentimento ligado sanitiza CPF/e-mail
    const granted = buildStructuredCopilotPayload({
      aiConsentEnabled: true,
      scope: "shared",
      safeToSpend: sts.data,
      fhs: fhe.data,
      stage: fhe.stageResult,
      dataQuality: dq.data,
      consolidatedMonthlyPotentialCents: 15000n,
      recommendations: [
        {
          id: "rec-1",
          householdId: "hh1",
          engineVersion: "re-v1.0.0",
          sourceEngine: "sie",
          priorityTier: "intermediate",
          priorityScore: 700,
          dedupKey: "k1",
          title: "Revisar boleto 123.456.789-00 user@test.com",
          summary: "ok",
          suggestedAction: "ok",
          potentialMonthlyCents: 15000n,
          confidence: "medium",
          status: "open",
          validUntil: "2026-12-30",
          goalImpact: null,
          evidence: [],
          limitations: [],
          dataFingerprint: "fp",
          visibility: "shared",
          ownerUserId: "u1",
        },
      ],
      engineVersions: { fhe: "fhe-v1.0.0" },
    });
    expect(granted.consentGranted).toBe(true);
    expect(granted.recommendations[0]!.title).toContain("[CPF_OCULTO]");
    expect(granted.recommendations[0]!.title).toContain("[EMAIL_OCULTO]");
  });
});
