import { describe, expect, it } from "vitest";
import { DEFAULT_EXPENSE_CATEGORIES } from "@/domain/categories";
import type { Budget, Category, FinancialTransaction, SeasonalEvent } from "@/domain/types";
import { evaluateBudget, generateAdaptiveBudgetProposal } from "@/engines/bie/budget";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";

const H = "hh-1";
const U = "user-1";

const categories: Category[] = DEFAULT_EXPENSE_CATEGORIES.map((c) => ({
  id: `cat-${c.key}`,
  householdId: H,
  name: c.name,
  kind: "expense",
  managementClass: c.managementClass,
  isProtected: c.isProtected,
  isSystem: true,
}));

const baseAccount: AccountWithBalance = {
  id: "a1",
  householdId: H,
  name: "Corrente",
  accountKind: "checking",
  ledgerAccountId: "la-1",
  reconciledBalanceCents: 500000n,
  reconciledAt: "2026-12-01T00:00:00Z",
  overdraftLimitCents: 0n,
  isProtected: false,
  visibility: "shared",
  ownerUserId: U,
  isArchived: false,
  calculatedBalanceCents: 500000n, // R$ 5.000
};

describe("Budget Intelligence Engine (BIE) & SafeToSpend v2 Integration", () => {
  it("evaluates envelopes, continuous burn rate, seasonal provisions, and feeds SafeToSpend v2 on mid-month budget revision", () => {
    const budgetV1: Budget = {
      id: "bud-1",
      householdId: H,
      name: "Dezembro v1",
      periodType: "monthly",
      periodYear: 2026,
      periodMonth: 12,
      version: 1,
      status: "approved",
      plannedIncomeCents: 700000n,
      safetyMarginCents: 35000n,
      categories: [
        {
          id: "bc-1",
          categoryId: "cat-supermercado",
          envelopeName: "Supermercado",
          plannedCents: 150000n,
          isSeasonalProvision: false,
          isContinuous: true,
        },
        {
          id: "bc-2",
          categoryId: "cat-lazer",
          envelopeName: "Lazer",
          plannedCents: 50000n,
          isSeasonalProvision: false,
          isContinuous: true,
        },
      ],
      visibility: "shared",
      ownerUserId: U,
      createdBy: U,
      createdAt: "2026-12-01T00:00:00Z",
    };

    const txs: FinancialTransaction[] = [
      {
        id: "t1",
        householdId: H,
        kind: "expense",
        status: "posted",
        description: "Supermercado semana 1",
        amountCents: 50000n,
        purchaseDate: "2026-12-05",
        settledDate: "2026-12-05",
        paymentMethod: "debit",
        accountId: "a1",
        categoryId: "cat-supermercado",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
    ];

    const seasonal: SeasonalEvent[] = [
      {
        id: "s1",
        householdId: H,
        name: "IPVA",
        categoryId: "cat-impostos",
        expectedMonth: 1,
        expectedAmountCents: 240000n,
        monthlyProvisionCents: 20000n,
        recurrenceKind: "annual",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
    ];

    const eval1 = evaluateBudget({
      today: "2026-12-10",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      budget: budgetV1,
      categories,
      transactions: txs,
      installments: [],
      recurrences: [],
      seasonalEvents: seasonal,
    });

    // Folga orçamentária = (1500 - 500) + (500 - 0) = 1500 reais (150000 centavos)
    expect(eval1.data.approvedBudgetSlackCents).toBe(150000n);
    expect(eval1.data.seasonalProvisionTotalCents).toBe(20000n);

    // SafeToSpend v2 com orçamento v1 (caixa = 4650, orçamento = 1500 -> min = 1500!)
    const sts1 = computeSafeToSpend({
      today: "2026-12-10",
      accounts: [baseAccount],
      reserves: [],
      goals: [],
      statements: [],
      transactions: txs,
      incomeSources: [],
      recurrences: [],
      safetyMarginCents: budgetV1.safetyMarginCents,
      approvedBudgetSlackCents: eval1.data.approvedBudgetSlackCents,
    });
    expect(sts1.data.status).toBe("regular");
    expect(sts1.data.untilEndOfMonth.safeToSpendCents).toBe(150000n);

    // Revisão orçamentária no meio do mês: corta Lazer de R$ 500 para R$ 200
    const budgetV2: Budget = {
      ...budgetV1,
      version: 2,
      categories: [
        budgetV1.categories[0]!,
        { ...budgetV1.categories[1]!, plannedCents: 20000n },
      ],
    };
    const eval2 = evaluateBudget({
      today: "2026-12-15",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      budget: budgetV2,
      categories,
      transactions: txs,
      installments: [],
      recurrences: [],
      seasonalEvents: seasonal,
    });
    expect(eval2.data.approvedBudgetSlackCents).toBe(120000n);

    const sts2 = computeSafeToSpend({
      today: "2026-12-15",
      accounts: [baseAccount],
      reserves: [],
      goals: [],
      statements: [],
      transactions: txs,
      incomeSources: [],
      recurrences: [],
      safetyMarginCents: budgetV2.safetyMarginCents,
      approvedBudgetSlackCents: eval2.data.approvedBudgetSlackCents,
    });
    expect(sts2.data.untilEndOfMonth.safeToSpendCents).toBe(120000n);
  });

  it("handles budget deficits, exceeded envelopes, and adaptive proposals without enforcing 50/30/20", () => {
    const deficitBudget: Budget = {
      id: "bud-def",
      householdId: H,
      name: "Déficit",
      periodType: "monthly",
      periodYear: 2026,
      periodMonth: 12,
      version: 1,
      status: "approved",
      plannedIncomeCents: 300000n,
      safetyMarginCents: 0n,
      categories: [
        {
          id: "bc-m",
          categoryId: "cat-moradia",
          envelopeName: "Moradia",
          plannedCents: 250000n,
          isSeasonalProvision: false,
          isContinuous: false,
        },
        {
          id: "bc-l",
          categoryId: "cat-lazer",
          envelopeName: "Lazer",
          plannedCents: 100000n, // total planejado 3500 > renda 3000 (déficit 500)
          isSeasonalProvision: false,
          isContinuous: true,
        },
      ],
      visibility: "shared",
      ownerUserId: U,
      createdBy: U,
      createdAt: "2026-12-01T00:00:00Z",
    };

    const res = evaluateBudget({
      today: "2026-12-10",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      budget: deficitBudget,
      categories,
      transactions: [
        {
          id: "tx-over",
          householdId: H,
          kind: "expense",
          status: "posted",
          description: "Viagem fim de semana",
          amountCents: 120000n,
          purchaseDate: "2026-12-04",
          paymentMethod: "pix",
          accountId: "a1",
          categoryId: "cat-lazer",
          installmentCount: 1,
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: U,
          createdBy: U,
        },
      ],
      installments: [],
      recurrences: [],
      seasonalEvents: [],
    });

    expect(res.data.plannedSurplusOrDeficitCents).toBe(-50000n);
    expect(res.data.envelopes.find((e) => e.categoryId === "cat-lazer")?.status).toBe("exceeded");
    expect(res.data.rebalanceSuggestions.length).toBeGreaterThanOrEqual(2);

    const proposal = generateAdaptiveBudgetProposal({
      expectedMonthlyIncomeCents: 500000n,
      categories,
      historicalMonthlyAverageByCat: { "cat-moradia": 200000n, "cat-supermercado": 120000n },
      seasonalEvents: [],
    });
    expect(proposal.hasStructuralDeficit).toBe(false);
    expect(proposal.safetyMarginCents).toBe(25000n);

    // Avaliação sem orçamento cadastrado com estorno, despesa planejada, parcela de cartão paga/agendada e recorrência
    const autoEval = evaluateBudget({
      today: "2026-12-10",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      budget: null,
      categories,
      transactions: [
        {
          id: "tx-p1",
          householdId: H,
          kind: "expense",
          status: "planned",
          description: "Conta futura",
          amountCents: 15000n,
          purchaseDate: "2026-12-01",
          dueDate: "2026-12-20",
          paymentMethod: "boleto",
          categoryId: "cat-utilidades",
          installmentCount: 1,
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: U,
          createdBy: U,
        },
        {
          id: "tx-ref",
          householdId: H,
          kind: "refund",
          status: "posted",
          description: "Estorno",
          amountCents: 5000n,
          purchaseDate: "2026-12-05",
          paymentMethod: "pix",
          categoryId: "cat-supermercado",
          installmentCount: 1,
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: U,
          createdBy: U,
        },
        {
          id: "tx-cc",
          householdId: H,
          kind: "card_purchase",
          status: "posted",
          description: "Farmácia",
          amountCents: 20000n,
          purchaseDate: "2026-12-03",
          paymentMethod: "credit_card",
          categoryId: "cat-saude",
          installmentCount: 2,
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: U,
          createdBy: U,
        },
      ],
      installments: [
        {
          id: "i1",
          householdId: H,
          transactionId: "tx-cc",
          creditCardId: "cc1",
          installmentNumber: 1,
          totalInstallments: 2,
          amountCents: 10000n,
          dueDate: "2026-12-20",
          status: "paid",
        },
      ],
      recurrences: [
        {
          id: "rec-1",
          householdId: H,
          kind: "expense",
          description: "Internet",
          amountCents: 12000n,
          frequency: "monthly",
          nextDueDate: "2026-12-22",
          categoryId: "cat-utilidades",
          visibility: "shared",
          ownerUserId: U,
          isActive: true,
        },
      ],
      seasonalEvents: [],
    });
    expect(autoEval.data.isApproved).toBe(false);
    expect(autoEval.data.approvedBudgetSlackCents).toBeNull();
    expect(autoEval.data.totalCommittedFutureCents).toBe(27000n);
  });
});
