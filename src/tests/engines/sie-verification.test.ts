import { describe, expect, it } from "vitest";
import type {
  Budget,
  Category,
  FinancialPreference,
  FinancialTransaction,
  SavingsOpportunity,
} from "@/domain/types";
import { evaluateDataQuality } from "@/engines/data-quality/quality";
import {
  computeAnnualPotentialCents,
  consolidateOverlappingOpportunities,
  runSavingsIntelligenceEngine,
  verifySavingsResult,
} from "@/engines/sie/savings";

const HH = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER = "11111111-1111-4111-8111-111111111111";

const CATEGORIES: Category[] = [
  { id: "cat-saude", householdId: HH, name: "Saúde", kind: "expense", managementClass: "essential", isProtected: true, isSystem: true },
  { id: "cat-delivery", householdId: HH, name: "Delivery", kind: "expense", managementClass: "flexible", isProtected: false, isSystem: true },
  { id: "cat-restaurantes", householdId: HH, name: "Restaurantes", kind: "expense", managementClass: "flexible", isProtected: false, isSystem: true },
  { id: "cat-assinaturas", householdId: HH, name: "Assinaturas", kind: "expense", managementClass: "flexible", isProtected: false, isSystem: true },
];

function tx(id: string, description: string, amountCents: bigint, date: string, categoryId: string, kind: FinancialTransaction["kind"] = "expense"): FinancialTransaction {
  return {
    id,
    householdId: HH,
    kind,
    status: "posted",
    description,
    amountCents,
    purchaseDate: date,
    paymentMethod: "pix",
    categoryId,
    installmentCount: 1,
    dataStatus: "confirmed",
    visibility: "shared",
    ownerUserId: OWNER,
    createdBy: OWNER,
  };
}

describe("Savings Intelligence Engine & Savings Verification (C05, C06, C07)", () => {
  it("C05 — Consolida oportunidades sobrepostas sem somar duas vezes as mesmas transações", () => {
    const oppDelivery: SavingsOpportunity = {
      id: "opp-deliv",
      householdId: HH,
      ruleId: "SIE_FLEXIBLE_FREQUENCY",
      engineVersion: "sie-v1.0.0",
      categoryId: "cat-delivery",
      overlapGroupId: "grp-alimentacao-fora",
      coveredTransactionIds: ["t1", "t2"],
      title: "Reduzir delivery em R$ 150",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      historicalCents: 60000n,
      referenceCents: 45000n,
      monthlyPotentialCents: 15000n,
      annualPotentialCents: 180000n,
      isRecurring: true,
      executionCostCents: 0n,
      confidence: "medium",
      difficulty: "medium",
      qolImpact: "minimal",
      suggestedAction: "Limitar pedidos",
      assumptions: [],
      risks: [],
      evidence: [],
      validUntil: "2026-12-30",
      status: "open",
      idempotencyKey: "k1",
      respectsProtectedCategory: true,
      visibility: "shared",
      ownerUserId: OWNER,
    };

    const oppRestaurants: SavingsOpportunity = {
      ...oppDelivery,
      id: "opp-rest",
      categoryId: "cat-restaurantes",
      // Compartilha exatamente t1 e t2 + apenas t3 adicional (1/3 coberta não sobreposta)
      coveredTransactionIds: ["t1", "t2", "t3"],
      title: "Reduzir restaurantes em R$ 200",
      monthlyPotentialCents: 20000n,
      annualPotentialCents: 240000n,
      idempotencyKey: "k2",
    };

    const res = consolidateOverlappingOpportunities([oppDelivery, oppRestaurants]);
    expect(res.rawMonthlyTotalCents).toBe(35000n);
    // Não pode somar R$ 350,00! Apenas R$ 200,00 (maior oportunidade do grupo) pois t1 e t2 já estão cobertas em oppRestaurants
    expect(res.consolidatedMonthlyPotentialCents).toBe(20000n);
    expect(res.overlapAvoidedMonthlyCents).toBe(15000n);
    expect(res.overlapGroups).toHaveLength(1);
  });

  it("distingue economia pontual de recorrente no cálculo anual e protege categorias essenciais/prioritárias (C07)", () => {
    expect(computeAnnualPotentialCents({ monthlyPotentialCents: 20000n, isRecurring: false })).toBe(20000n);
    expect(
      computeAnnualPotentialCents({
        monthlyPotentialCents: 20000n,
        isRecurring: true,
        durationMonths: 6,
        executionCostCents: 5000n,
      }),
    ).toBe(115000n);

    const txs: FinancialTransaction[] = [
      // Categoria protegida (Saúde) com vários lançamentos -> NÃO deve receber corte flexível
      tx("s1", "Consulta Clínica", 30000n, "2026-11-02", "cat-saude"),
      tx("s2", "Exame Lab", 25000n, "2026-11-05", "cat-saude"),
      tx("s3", "Fisioterapia", 20000n, "2026-11-12", "cat-saude"),
      tx("s4", "Dentista", 40000n, "2026-11-18", "cat-saude"),
      // Categoria marcada como protegida via preferência (Restaurantes)
      tx("r1", "Bistrô", 15000n, "2026-11-03", "cat-restaurantes"),
      tx("r2", "Cantina", 14000n, "2026-11-10", "cat-restaurantes"),
      tx("r3", "Lanchonete", 12000n, "2026-11-17", "cat-restaurantes"),
      tx("r4", "Pizzaria", 13000n, "2026-11-24", "cat-restaurantes"),
      // Categoria flexível comum (Delivery) -> PODE gerar oportunidade
      tx("d1", "App Delivery", 10000n, "2026-11-02", "cat-delivery"),
      tx("d2", "App Delivery", 10000n, "2026-11-09", "cat-delivery"),
      tx("d3", "App Delivery", 10000n, "2026-11-16", "cat-delivery"),
      tx("d4", "App Delivery", 10000n, "2026-11-23", "cat-delivery"),
      // Duplicidade + Juros
      tx("dup1", "Streaming Mix", 5000n, "2026-11-20", "cat-assinaturas"),
      tx("dup2", "Streaming Mix", 5000n, "2026-11-20", "cat-assinaturas"),
      tx("fee1", "Juros Fatura", 4500n, "2026-11-25", "cat-assinaturas", "fee_or_interest"),
    ];

    const prefs: FinancialPreference[] = [
      {
        id: "pref-rest",
        householdId: HH,
        preferenceKey: "protected_category:cat-restaurantes",
        preferenceValue: "true",
        source: "explicit",
        visibility: "shared",
        ownerUserId: OWNER,
        updatedAt: "2026-11-01",
      },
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
      plannedIncomeCents: 800000n,
      safetyMarginCents: 0n,
      categories: [
        { id: "bc-1", categoryId: "cat-delivery", envelopeName: "Delivery", plannedCents: 25000n, isSeasonalProvision: false, isContinuous: true },
      ],
      visibility: "shared",
      ownerUserId: OWNER,
      createdBy: OWNER,
      createdAt: "2026-11-01",
    };

    const dq = evaluateDataQuality({ today: "2026-11-30", accounts: [], incomeSources: [], transactions: txs });
    const sie = runSavingsIntelligenceEngine({
      today: "2026-11-30",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      transactions: txs,
      categories: CATEGORIES,
      budgets: [budget],
      detectedRecurrences: [
        {
          id: "rec-sub",
          idempotencyKey: "rec-sub-1",
          normalizedMerchant: "STREAMING PRO",
          description: "Streaming Pro",
          kind: "expense",
          categoryId: "cat-assinaturas",
          paymentMethod: "credit_card",
          frequency: "monthly",
          averageCents: 4990n,
          occurrenceCount: 3,
          lastDate: "2026-11-20",
          confirmationStatus: "detected",
          autoConfirmed: false,
          evidence: ["3 cobranças mensais"],
          disclaimer: "Não presume inutilização",
        },
      ],
      costCreepFindings: [
        {
          id: "cr-1",
          normalizedMerchant: "INTERNET BANDA",
          categoryId: "cat-assinaturas",
          previousAverageCents: 10000n,
          recentAverageCents: 14000n,
          deltaCents: 4000n,
          percentageIncrease: 40,
          changeKind: "total_value_increase",
          periodLabel: "2026-09 -> 2026-11",
          evidence: ["Subiu R$ 40,00"],
          disclaimer: "Aumento observado",
        },
      ],
      dataQuality: dq.data,
      preferences: prefs,
    });

    expect(sie.data.opportunities.some((o) => o.categoryId === "cat-saude")).toBe(false);
    expect(sie.data.opportunities.some((o) => o.categoryId === "cat-restaurantes")).toBe(false);
    expect(sie.data.opportunities.some((o) => o.categoryId === "cat-delivery")).toBe(true);
    expect(sie.data.opportunities.some((o) => o.ruleId === "SIE_RECURRING_REVIEW")).toBe(true);
    expect(sie.data.opportunities.some((o) => o.ruleId === "SIE_COST_CREEP")).toBe(true);
    const dupOpp = sie.data.opportunities.find((o) => o.ruleId === "SIE_POSSIBLE_DUPLICATE");
    expect(dupOpp).toBeDefined();
    expect(dupOpp!.isRecurring).toBe(false);
    expect(dupOpp!.annualPotentialCents).toBe(dupOpp!.monthlyPotentialCents);
  });

  it("C06 — Oportunidade aceita sem redução real permanece unproven; redução real comprova e checa compensação", () => {
    const opp: SavingsOpportunity = {
      id: "opp-del",
      householdId: HH,
      ruleId: "SIE_FLEXIBLE_FREQUENCY",
      engineVersion: "sie-v1.0.0",
      categoryId: "cat-delivery",
      overlapGroupId: "grp-cat-delivery",
      coveredTransactionIds: ["b1", "b2"],
      title: "Reduzir delivery em R$ 200",
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
      historicalCents: 60000n,
      referenceCents: 40000n,
      monthlyPotentialCents: 20000n,
      annualPotentialCents: 240000n,
      isRecurring: true,
      executionCostCents: 0n,
      confidence: "medium",
      difficulty: "medium",
      qolImpact: "minimal",
      suggestedAction: "Reduzir pedidos",
      assumptions: [],
      risks: [],
      evidence: [],
      validUntil: "2026-12-31",
      status: "accepted",
      idempotencyKey: "k-del",
      respectsProtectedCategory: true,
      visibility: "shared",
      ownerUserId: OWNER,
    };

    // Cenário 1: gastos NÃO diminuíram no mês seguinte -> unproven
    const txsNoDrop = [
      tx("b1", "Delivery", 30000n, "2026-10-10", "cat-delivery"),
      tx("b2", "Delivery", 30000n, "2026-10-20", "cat-delivery"),
      tx("e1", "Delivery", 32000n, "2026-11-10", "cat-delivery"),
      tx("e2", "Delivery", 30000n, "2026-11-20", "cat-delivery"),
    ];
    const unproven = verifySavingsResult({
      id: "v1",
      householdId: HH,
      opportunity: opp,
      baselinePeriodStart: "2026-10-01",
      baselinePeriodEnd: "2026-10-31",
      evaluationPeriodStart: "2026-11-01",
      evaluationPeriodEnd: "2026-11-30",
      evaluationPeriodComplete: true,
      evaluationCoverageRatio: 0.9,
      transactions: txsNoDrop,
      nowIso: "2026-12-01",
    });
    expect(unproven.classification).toBe("unproven");
    expect(unproven.observedCents).toBe(0n);

    // Cenário 2: gastos diminuíram R$ 130 (vs R$ 200 potencial) sem compensação -> observed (diferença R$ 70)
    const txsRealDrop = [
      tx("b1", "Delivery", 60000n, "2026-10-10", "cat-delivery"),
      tx("e1", "Delivery", 47000n, "2026-11-10", "cat-delivery"),
    ];
    const observed = verifySavingsResult({
      id: "v2",
      householdId: HH,
      opportunity: opp,
      baselinePeriodStart: "2026-10-01",
      baselinePeriodEnd: "2026-10-31",
      evaluationPeriodStart: "2026-11-01",
      evaluationPeriodEnd: "2026-11-30",
      evaluationPeriodComplete: true,
      evaluationCoverageRatio: 0.95,
      transactions: txsRealDrop,
      nowIso: "2026-12-01",
    });
    expect(observed.classification).toBe("observed");
    expect(observed.potentialCents).toBe(20000n);
    expect(observed.observedCents).toBe(13000n);
    expect(observed.differenceCents).toBe(7000n);
    expect(observed.compensatedByOtherCategories).toBe(false);

    // Cenário 3: redução compensada 100% por aumento em Restaurantes -> unproven
    const txsCompensated = [
      tx("b1", "Delivery", 60000n, "2026-10-10", "cat-delivery"),
      tx("e1", "Delivery", 40000n, "2026-11-10", "cat-delivery"),
      tx("r1", "Restaurantes", 25000n, "2026-11-12", "cat-restaurantes"),
    ];
    const compensated = verifySavingsResult({
      id: "v3",
      householdId: HH,
      opportunity: opp,
      baselinePeriodStart: "2026-10-01",
      baselinePeriodEnd: "2026-10-31",
      evaluationPeriodStart: "2026-11-01",
      evaluationPeriodEnd: "2026-11-30",
      evaluationPeriodComplete: true,
      evaluationCoverageRatio: 0.95,
      transactions: txsCompensated,
      nowIso: "2026-12-01",
    });
    expect(compensated.compensatedByOtherCategories).toBe(true);
    expect(compensated.classification).toBe("unproven");

    // Cenário 4: >= 2 períodos consecutivos comprovados sem compensação -> validated_recurring
    const recurringValid = verifySavingsResult({
      id: "v4",
      householdId: HH,
      opportunity: opp,
      baselinePeriodStart: "2026-10-01",
      baselinePeriodEnd: "2026-10-31",
      evaluationPeriodStart: "2026-12-01",
      evaluationPeriodEnd: "2026-12-31",
      evaluationPeriodComplete: true,
      evaluationCoverageRatio: 0.95,
      transactions: txsRealDrop.map((t) =>
        t.purchaseDate.startsWith("2026-11") ? { ...t, purchaseDate: "2026-12-10" } : t,
      ),
      consecutiveProvenPeriods: 2,
      nowIso: "2027-01-01",
    });
    expect(recurringValid.classification).toBe("validated_recurring");
  });
});
