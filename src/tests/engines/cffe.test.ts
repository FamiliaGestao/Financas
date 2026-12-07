import { describe, expect, it } from "vitest";
import type { Debt, FinancialGoal, FinancialTransaction, IncomeSource, Installment, SeasonalEvent } from "@/domain/types";
import { computeCashFlowForecast } from "@/engines/cffe/cash-flow";
import type { AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";

const H = "hh-1";
const U = "user-1";

const checking: AccountWithBalance = {
  id: "a1",
  householdId: H,
  name: "Conta",
  accountKind: "checking",
  ledgerAccountId: "la-1",
  reconciledBalanceCents: 150000n,
  overdraftLimitCents: 0n,
  isProtected: false,
  visibility: "shared",
  ownerUserId: U,
  isArchived: false,
  calculatedBalanceCents: 150000n,
};

describe("Cash Flow Forecast Engine (CFFE)", () => {
  it("projects all horizons (7, 30, 60, 90, 180, 365) and detects intra-month risk under conservative vs optimistic scenarios", () => {
    const txs: FinancialTransaction[] = [
      {
        id: "bill-1",
        householdId: H,
        kind: "expense",
        status: "planned",
        description: "Aluguel",
        amountCents: 220000n,
        purchaseDate: "2026-12-01",
        dueDate: "2026-12-10",
        paymentMethod: "boleto",
        accountId: "a1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
    ];
    const incomes: IncomeSource[] = [
      {
        id: "inc-fixed",
        householdId: H,
        name: "Salário",
        classification: "fixed",
        predictability: "high",
        expectedDay: 15,
        defaultAmountCents: 600000n,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
      {
        id: "inc-var",
        householdId: H,
        name: "Comissão",
        classification: "variable",
        predictability: "low",
        expectedDay: 20,
        defaultAmountCents: 100000n,
        dataStatus: "estimated",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
    ];
    const debts: Debt[] = [
      {
        id: "d1",
        householdId: H,
        creditor: "Financiamento",
        debtType: "financing",
        originalAmountCents: 1000000n,
        currentBalanceCents: 500000n,
        monthlyInterestRateBps: 100,
        annualCetBps: null,
        totalInstallments: 12,
        remainingInstallments: 5,
        installmentAmountCents: 100000n,
        dueDay: 18,
        informedPayoffCents: null,
        status: "active",
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
      },
    ];
    const goals: FinancialGoal[] = [
      {
        id: "g1",
        householdId: H,
        name: "Reserva",
        targetCents: 1000000n,
        allocatedCents: 0n,
        plannedMonthlyContributionCents: 30000n,
        priority: 1,
        status: "active",
        visibility: "shared",
        ownerUserId: U,
      },
    ];
    const seasonal: SeasonalEvent[] = [
      {
        id: "s1",
        householdId: H,
        name: "IPVA",
        expectedMonth: 1,
        expectedAmountCents: 150000n,
        monthlyProvisionCents: 12500n,
        recurrenceKind: "annual",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
    ];
    const installments: Installment[] = [
      {
        id: "inst-1",
        householdId: H,
        transactionId: "tx-cc",
        creditCardId: "cc1",
        installmentNumber: 1,
        totalInstallments: 2,
        amountCents: 25000n,
        dueDate: "2026-12-22",
        status: "scheduled",
      },
    ];

    for (const horizonDays of [7, 30, 60, 90, 180, 365] as const) {
      const res = computeCashFlowForecast({
        today: "2026-12-05",
        horizonDays,
        scenario: "realistic",
        accounts: [checking],
        statements: [],
        installments,
        transactions: txs,
        incomeSources: incomes,
        recurrences: [],
        debts,
        goals,
        seasonalEvents: seasonal,
      });
      expect(res.data.timeline).toHaveLength(horizonDays);
      expect(res.data.firstRiskDate).toBe("2026-12-10");
      expect(res.data.minProjectedBalanceCents).toBeLessThan(0n);
    }

    const cons = computeCashFlowForecast({
      today: "2026-12-05",
      horizonDays: 30,
      scenario: "conservative",
      accounts: [checking],
      statements: [],
      installments,
      transactions: txs,
      incomeSources: incomes,
      recurrences: [],
    });
    const opt = computeCashFlowForecast({
      today: "2026-12-05",
      horizonDays: 30,
      scenario: "optimistic",
      accounts: [checking],
      statements: [],
      installments,
      transactions: txs,
      incomeSources: incomes,
      recurrences: [],
    });
    expect(opt.data.projectedEndBalanceCents).toBeGreaterThan(cons.data.projectedEndBalanceCents);

    const custom = computeCashFlowForecast({
      today: "2026-12-05",
      horizonDays: 30,
      scenario: "custom",
      customVariableIncomeFactorBps: 5000n,
      customExpenseFactorBps: 11000n,
      accounts: [checking],
      statements: [
        {
          id: "st1",
          householdId: H,
          creditCardId: "cc1",
          cycleYear: 2026,
          cycleMonth: 12,
          closingDate: "2026-12-10",
          dueDate: "2026-12-20",
          totalCents: 50000n,
          paidCents: 10000n,
          creditSurplusCents: 0n,
          status: "partial",
          visibility: "shared",
          ownerUserId: U,
        },
      ],
      installments: [],
      transactions: [
        {
          id: "t-inc-p",
          householdId: H,
          kind: "income",
          status: "planned",
          description: "Freela",
          amountCents: 100000n,
          purchaseDate: "2026-12-12",
          dueDate: "2026-12-12",
          paymentMethod: "pix",
          installmentCount: 1,
          dataStatus: "estimated",
          visibility: "shared",
          ownerUserId: U,
          createdBy: U,
        },
      ],
      incomeSources: incomes,
      recurrences: [
        {
          id: "r1",
          householdId: H,
          kind: "expense",
          description: "Internet",
          amountCents: 10000n,
          frequency: "monthly",
          nextDueDate: "2026-12-18",
          visibility: "shared",
          ownerUserId: U,
          isActive: true,
        },
      ],
    });
    expect(custom.data.totalProjectedInflowsCents).toBeGreaterThan(0n);
  });
});
