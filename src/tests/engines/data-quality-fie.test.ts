import { describe, expect, it } from "vitest";
import { toCents } from "@/domain/money";
import type {
  Account,
  Category,
  FinancialTransaction,
  IncomeSource,
  MerchantCategoryMapping,
  MonthlyClosure,
  SeasonalEvent,
} from "@/domain/types";
import { evaluateDataQuality } from "@/engines/data-quality/quality";
import {
  normalizeMerchantName,
  runFinancialIntelligenceEngine,
  suggestAdaptiveCategory,
} from "@/engines/fie/intelligence";

const HH = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER = "11111111-1111-4111-8111-111111111111";

const CATEGORIES: Category[] = [
  { id: "cat-moradia", householdId: HH, name: "Moradia", kind: "expense", managementClass: "essential", isProtected: true, isSystem: true },
  { id: "cat-supermercado", householdId: HH, name: "Supermercado", kind: "expense", managementClass: "essential", isProtected: true, isSystem: true },
  { id: "cat-assinaturas", householdId: HH, name: "Assinaturas", kind: "expense", managementClass: "flexible", isProtected: false, isSystem: true },
  { id: "cat-delivery", householdId: HH, name: "Delivery", kind: "expense", managementClass: "flexible", isProtected: false, isSystem: true },
  { id: "cat-salario", householdId: HH, name: "Salário", kind: "income", managementClass: "essential", isProtected: true, isSystem: true },
];

const ACCOUNTS: Account[] = [
  {
    id: "acc-1",
    householdId: HH,
    name: "Conta Corrente",
    accountKind: "checking",
    ledgerAccountId: "la-1",
    reconciledBalanceCents: toCents(300000),
    reconciledAt: "2026-11-30",
    overdraftLimitCents: 0n,
    isProtected: false,
    visibility: "shared",
    ownerUserId: OWNER,
    isArchived: false,
  },
];

const INCOMES: IncomeSource[] = [
  {
    id: "inc-1",
    householdId: HH,
    name: "Salário",
    classification: "fixed",
    predictability: "high",
    expectedDay: 5,
    defaultAmountCents: toCents(800000),
    accountId: "acc-1",
    dataStatus: "confirmed",
    visibility: "shared",
    ownerUserId: OWNER,
    isActive: true,
  },
];

function makeTx(overrides: Partial<FinancialTransaction> & { id: string; description: string; amountCents: bigint; purchaseDate: string }): FinancialTransaction {
  return {
    householdId: HH,
    kind: "expense",
    status: "posted",
    paymentMethod: "pix",
    accountId: "acc-1",
    categoryId: "cat-delivery",
    installmentCount: 1,
    dataStatus: "confirmed",
    visibility: "shared",
    ownerUserId: OWNER,
    createdBy: OWNER,
    ...overrides,
  };
}

describe("Data Quality Layer & FIE (C01, C02, C03, C04, C16)", () => {
  it("C01 — Base vazia não inventa padrões, oportunidades ou previsões", () => {
    const dq = evaluateDataQuality({
      today: "2026-12-07",
      accounts: [],
      incomeSources: [],
      transactions: [],
    });
    expect(dq.data.observationCount).toBe(0);
    expect(dq.data.coverageRatio).toBe(0);
    expect(dq.data.grade).toBe("insufficient");
    expect(dq.data.criticalGaps.length).toBeGreaterThanOrEqual(3);

    const fie = runFinancialIntelligenceEngine({
      today: "2026-12-07",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      transactions: [],
      categories: CATEGORIES,
      incomeSources: [],
      creditCards: [],
      dataQuality: dq.data,
    });
    expect(fie.data.detectedRecurrences).toHaveLength(0);
    expect(fie.data.anomalies).toHaveLength(0);
    expect(fie.data.costCreepFindings).toHaveLength(0);
    expect(fie.data.patterns).toHaveLength(0);
  });

  it("C02 & C16 — Mês parcial não vira redução comprovada e 6 meses não provam sazonalidade anual (mas eventos manuais funcionam)", () => {
    const txs: FinancialTransaction[] = [];
    for (let m = 6; m <= 11; m += 1) {
      const ym = `2026-${String(m).padStart(2, "0")}`;
      txs.push(makeTx({ id: `sal-${m}`, kind: "income", categoryId: "cat-salario", description: "Salário Mensal", amountCents: 800000n, purchaseDate: `${ym}-05` }));
      txs.push(makeTx({ id: `sup-${m}`, categoryId: "cat-supermercado", description: "Supermercado Alfa", amountCents: 120000n, purchaseDate: `${ym}-10` }));
    }
    // Mês corrente parcial em 2026-12-07
    txs.push(makeTx({ id: "dec-1", categoryId: "cat-supermercado", description: "Supermercado Alfa", amountCents: 15000n, purchaseDate: "2026-12-03" }));

    const manualSeasonal: SeasonalEvent[] = [
      { id: "seas-1", householdId: HH, name: "IPTU Anual", categoryId: "cat-moradia", expectedMonth: 1, expectedAmountCents: 240000n, monthlyProvisionCents: 20000n, recurrenceKind: "annual", visibility: "shared", ownerUserId: OWNER, isActive: true },
    ];
    const closures: MonthlyClosure[] = [
      { id: "cl-1", householdId: HH, cycleYear: 2026, cycleMonth: 11, version: 1, status: "closed", reconciliationDiffCents: 0n, isReconciled: true, snapshot: {}, visibility: "shared", ownerUserId: OWNER, createdAt: "2026-11-30" },
    ];

    const dq = evaluateDataQuality({
      today: "2026-12-07",
      accounts: ACCOUNTS,
      incomeSources: INCOMES,
      transactions: txs,
      closures,
      seasonalEvents: manualSeasonal,
    });

    expect(dq.data.partialMonths).toContain("2026-12");
    expect(dq.data.validFullMonths).not.toContain("2026-12");
    expect(dq.data.validFullMonths).toHaveLength(6);

    const annualMat = dq.data.maturityByCapability.find((c) => c.capability === "annual_seasonality")!;
    expect(annualMat.readyForInference).toBe(false);
    expect(annualMat.reason).toContain("6/24 meses completos");
    expect(annualMat.reason).toContain("Eventos manuais (1)");
  });

  it("C03 — Assinatura recorrente é reconhecida sem afirmar que está inutilizada e sem auto-confirmar", () => {
    const txs: FinancialTransaction[] = [
      makeTx({ id: "s1", categoryId: "cat-assinaturas", description: "PIX *STREAMING PLUS 01/12", amountCents: 4990n, purchaseDate: "2026-09-10" }),
      makeTx({ id: "s2", categoryId: "cat-assinaturas", description: "STREAMING PLUS", amountCents: 4990n, purchaseDate: "2026-10-10" }),
      makeTx({ id: "s3", categoryId: "cat-assinaturas", description: "PAG*Streaming Plus", amountCents: 4990n, purchaseDate: "2026-11-10" }),
    ];

    expect(normalizeMerchantName("PIX *STREAMING PLUS 01/12")).toBe("STREAMING PLUS");

    const dq = evaluateDataQuality({ today: "2026-11-30", accounts: ACCOUNTS, incomeSources: INCOMES, transactions: txs });
    const fie = runFinancialIntelligenceEngine({
      today: "2026-11-30",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      transactions: txs,
      categories: CATEGORIES,
      incomeSources: INCOMES,
      creditCards: [],
      dataQuality: dq.data,
    });

    const sub = fie.data.detectedRecurrences.find((r) => r.normalizedMerchant === "STREAMING PLUS");
    expect(sub).toBeDefined();
    expect(sub!.frequency).toBe("monthly");
    expect(sub!.autoConfirmed).toBe(false);
    expect(sub!.confirmationStatus).toBe("detected");
    expect(sub!.disclaimer).toContain("não implica assinatura inutilizada");
  });

  it("C04 — Aumento de R$ 100 para R$ 150 detecta cost creep de +R$ 50 sem inventar preço unitário", () => {
    const txs: FinancialTransaction[] = [
      makeTx({ id: "i1", categoryId: "cat-assinaturas", description: "Internet Fibra", amountCents: 10000n, purchaseDate: "2026-06-15" }),
      makeTx({ id: "i2", categoryId: "cat-assinaturas", description: "Internet Fibra", amountCents: 10000n, purchaseDate: "2026-07-15" }),
      makeTx({ id: "i3", categoryId: "cat-assinaturas", description: "Internet Fibra", amountCents: 15000n, purchaseDate: "2026-08-15" }),
      makeTx({ id: "i4", categoryId: "cat-assinaturas", description: "Internet Fibra", amountCents: 15000n, purchaseDate: "2026-09-15" }),
    ];
    const dq = evaluateDataQuality({ today: "2026-10-30", accounts: ACCOUNTS, incomeSources: INCOMES, transactions: txs });
    const fie = runFinancialIntelligenceEngine({
      today: "2026-10-30",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      transactions: txs,
      categories: CATEGORIES,
      incomeSources: INCOMES,
      creditCards: [],
      dataQuality: dq.data,
    });

    const creep = fie.data.costCreepFindings.find((c) => c.normalizedMerchant === "INTERNET FIBRA");
    expect(creep).toBeDefined();
    expect(creep!.previousAverageCents).toBe(10000n);
    expect(creep!.recentAverageCents).toBe(15000n);
    expect(creep!.deltaCents).toBe(5000n);
    expect(creep!.changeKind).toBe("total_value_increase");
    expect(creep!.disclaimer).toContain("causa (reajuste, plano ou volume) não é presumida");
  });

  it("detecta anomalias com MAD>0, MAD===0 e amostra <6, além de categorização adaptativa e inflação de estilo de vida", () => {
    const txs: FinancialTransaction[] = [
      // Grupo >= 6 com MAD === 0 (valores constantes R$ 50 e um pico de R$ 150)
      makeTx({ id: "z1", description: "Farmacia Vida", amountCents: 5000n, purchaseDate: "2026-06-05", categoryId: "cat-delivery" }),
      makeTx({ id: "z2", description: "Farmacia Vida", amountCents: 5000n, purchaseDate: "2026-07-05", categoryId: "cat-delivery" }),
      makeTx({ id: "z3", description: "Farmacia Vida", amountCents: 5000n, purchaseDate: "2026-08-05", categoryId: "cat-delivery" }),
      makeTx({ id: "z4", description: "Farmacia Vida", amountCents: 5000n, purchaseDate: "2026-09-05", categoryId: "cat-delivery" }),
      makeTx({ id: "z5", description: "Farmacia Vida", amountCents: 5000n, purchaseDate: "2026-10-05", categoryId: "cat-delivery" }),
      makeTx({ id: "z6", description: "Farmacia Vida", amountCents: 18000n, purchaseDate: "2026-11-05", categoryId: "cat-delivery" }),
      // Grupo >= 6 com MAD > 0 e um pico extremo
      makeTx({ id: "m1", description: "Mercado Bairro", amountCents: 10000n, purchaseDate: "2026-06-10", categoryId: "cat-supermercado" }),
      makeTx({ id: "m2", description: "Mercado Bairro", amountCents: 11000n, purchaseDate: "2026-07-10", categoryId: "cat-supermercado" }),
      makeTx({ id: "m3", description: "Mercado Bairro", amountCents: 9500n, purchaseDate: "2026-08-10", categoryId: "cat-supermercado" }),
      makeTx({ id: "m4", description: "Mercado Bairro", amountCents: 10500n, purchaseDate: "2026-09-10", categoryId: "cat-supermercado" }),
      makeTx({ id: "m5", description: "Mercado Bairro", amountCents: 10200n, purchaseDate: "2026-10-10", categoryId: "cat-supermercado" }),
      makeTx({ id: "m6", description: "Mercado Bairro", amountCents: 95000n, purchaseDate: "2026-11-10", categoryId: "cat-supermercado" }),
      // Grupo < 6 (regra simples explícita)
      makeTx({ id: "l1", description: "Cinema Central", amountCents: 6000n, purchaseDate: "2026-09-18", categoryId: "cat-assinaturas" }),
      makeTx({ id: "l2", description: "Cinema Central", amountCents: 6500n, purchaseDate: "2026-10-18", categoryId: "cat-assinaturas" }),
      makeTx({ id: "l3", description: "Cinema Central", amountCents: 35000n, purchaseDate: "2026-11-18", categoryId: "cat-assinaturas" }),
      // Receitas estáveis para testar inflação do estilo de vida
      makeTx({ id: "r1", kind: "income", description: "Salário", amountCents: 500000n, purchaseDate: "2026-06-05", categoryId: "cat-salario" }),
      makeTx({ id: "r2", kind: "income", description: "Salário", amountCents: 500000n, purchaseDate: "2026-07-05", categoryId: "cat-salario" }),
      makeTx({ id: "r3", kind: "income", description: "Salário", amountCents: 500000n, purchaseDate: "2026-08-05", categoryId: "cat-salario" }),
      makeTx({ id: "r4", kind: "income", description: "Salário", amountCents: 500000n, purchaseDate: "2026-09-05", categoryId: "cat-salario" }),
      makeTx({ id: "r5", kind: "income", description: "Salário", amountCents: 500000n, purchaseDate: "2026-10-05", categoryId: "cat-salario" }),
      makeTx({ id: "r6", kind: "income", description: "Salário", amountCents: 500000n, purchaseDate: "2026-11-05", categoryId: "cat-salario" }),
    ];

    const mappings: MerchantCategoryMapping[] = [
      {
        id: "map-1",
        householdId: HH,
        normalizedMerchant: "PADARIA SOL",
        categoryId: "cat-supermercado",
        source: "correction",
        confidenceScore: 0.98,
        correctionCount: 2,
        visibility: "shared",
        ownerUserId: OWNER,
        updatedAt: "2026-11-20",
      },
    ];

    const sugCorrection = suggestAdaptiveCategory({
      description: "Padaria Sol",
      categories: CATEGORIES,
      mappings,
      history: txs,
    });
    expect(sugCorrection.categoryId).toBe("cat-supermercado");
    expect(sugCorrection.source).toBe("explicit_correction");
    expect(sugCorrection.allowOverride).toBe(true);

    const sugHistory = suggestAdaptiveCategory({
      description: "Mercado Bairro",
      categories: CATEGORIES,
      mappings: [],
      history: txs,
    });
    expect(sugHistory.categoryId).toBe("cat-supermercado");
    expect(sugHistory.source).toBe("merchant_history");

    const dq = evaluateDataQuality({ today: "2026-11-30", accounts: ACCOUNTS, incomeSources: INCOMES, transactions: txs });
    const fie = runFinancialIntelligenceEngine({
      today: "2026-11-30",
      householdId: HH,
      ownerUserId: OWNER,
      visibility: "shared",
      transactions: txs,
      categories: CATEGORIES,
      incomeSources: INCOMES,
      creditCards: [],
      dataQuality: dq.data,
      existingMappings: mappings,
    });

    expect(fie.data.anomalies.some((a) => a.method === "mad_zero_rule")).toBe(true);
    expect(fie.data.anomalies.some((a) => a.method === "median_mad")).toBe(true);
    expect(fie.data.anomalies.some((a) => a.method === "simple_low_sample_rule")).toBe(true);
    expect(fie.data.lifestyleInflation.detected).toBe(true);
  });
});
