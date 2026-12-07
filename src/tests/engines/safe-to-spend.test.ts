import { describe, expect, it } from "vitest";
import type { CreditCardStatement, FinancialGoal, FinancialReserve, FinancialTransaction, IncomeSource } from "@/domain/types";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";

const H = "hh-1";
const U = "user-1";

function makeAccount(id: string, name: string, balanceCents: bigint, kind: AccountWithBalance["accountKind"] = "checking"): AccountWithBalance {
  return {
    id,
    householdId: H,
    name,
    accountKind: kind,
    ledgerAccountId: `la-${id}`,
    reconciledBalanceCents: balanceCents,
    reconciledAt: "2026-12-01T00:00:00Z",
    overdraftLimitCents: 0n,
    isProtected: kind === "reserve",
    visibility: "shared",
    ownerUserId: U,
    isArchived: false,
    calculatedBalanceCents: balanceCents,
  };
}

describe("SafeToSpend V2 Initial Engine", () => {
  it("returns unavailable when there are no active accounts", () => {
    const res = computeSafeToSpend({
      today: "2026-12-07",
      accounts: [],
      reserves: [],
      goals: [],
      statements: [],
      transactions: [],
      incomeSources: [],
      recurrences: [],
    });
    expect(res.data.status).toBe("unavailable");
    expect(res.data.untilNextIncome.safeToSpendCents).toBe(0n);
  });

  it("Caso E: consolidates R$ 1.000 positive and -R$ 300 negative account to R$ 700 without zeroing negative account", () => {
    const res = computeSafeToSpend({
      today: "2026-12-07",
      accounts: [makeAccount("a1", "Nubank", 100000n), makeAccount("a2", "Banco X", -30000n)],
      reserves: [],
      goals: [],
      statements: [],
      transactions: [],
      incomeSources: [],
      recurrences: [],
    });

    expect(res.data.consolidatedLiquidBalanceCents).toBe(70000n);
    expect(res.data.negativeAccountsTotalCents).toBe(30000n);
    expect(res.data.untilEndOfMonth.safeToSpendCents).toBe(70000n);
    expect(res.data.warnings.some((w) => w.includes("negativo"))).toBe(true);
  });

  it("Caso G: detects intra-month cash deficit when R$ 6.000 bills are due before R$ 7.000 salary arrives", () => {
    const salarySource: IncomeSource = {
      id: "inc-1",
      householdId: H,
      name: "Salário",
      classification: "fixed",
      predictability: "high",
      expectedDay: 15,
      defaultAmountCents: 700000n,
      accountId: "a1",
      dataStatus: "confirmed",
      visibility: "shared",
      ownerUserId: U,
      isActive: true,
    };

    const bills: FinancialTransaction[] = [
      {
        id: "bill-1",
        householdId: H,
        kind: "expense",
        status: "planned",
        description: "Aluguel + Contas",
        amountCents: 600000n,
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

    const res = computeSafeToSpend({
      today: "2026-12-05",
      accounts: [makeAccount("a1", "Conta Corrente", 200000n)], // só tem R$ 2.000 hoje
      reserves: [],
      goals: [],
      statements: [],
      transactions: bills,
      incomeSources: [salarySource],
      recurrences: [],
    });

    // No dia 10/12 faltam R$ 4.000 antes do salário do dia 15/12, apesar do mês fechar positivo!
    expect(res.data.untilEndOfMonth.safeToSpendCents).toBe(0n);
    expect(res.data.untilEndOfMonth.cashDeficitRiskCents).toBe(400000n);
    expect(res.data.untilEndOfMonth.firstRiskDate).toBe("2026-12-10");
    expect(res.data.untilNextIncome.cashDeficitRiskCents).toBe(400000n);
  });

  it("does not double-subtract protected reserves already held in reserve accounts or settled expenses", () => {
    const reserveAccount = makeAccount("a-res", "Reserva Nubank", 500000n, "reserve");
    const checking = makeAccount("a1", "Corrente", 300000n, "checking");

    const reserves: FinancialReserve[] = [
      {
        id: "r1",
        householdId: H,
        name: "Emergência",
        accountId: "a-res",
        balanceCents: 500000n,
        allocatedCents: 200000n,
        isProtected: true,
        visibility: "shared",
        ownerUserId: U,
      },
    ];
    const goals: FinancialGoal[] = [
      {
        id: "g1",
        householdId: H,
        name: "Meta respaldada pela reserva",
        targetCents: 200000n,
        allocatedCents: 200000n,
        priority: 1,
        status: "active",
        visibility: "shared",
        ownerUserId: U,
      },
    ];
    const settledTx: FinancialTransaction = {
      id: "tx-paid",
      householdId: H,
      kind: "expense",
      status: "posted",
      description: "Mercado já pago",
      amountCents: 50000n,
      purchaseDate: "2026-12-03",
      settledDate: "2026-12-03",
      paymentMethod: "debit",
      accountId: "a1",
      installmentCount: 1,
      dataStatus: "confirmed",
      visibility: "shared",
      ownerUserId: U,
      createdBy: U,
    };
    const openStatement: CreditCardStatement = {
      id: "st-1",
      householdId: H,
      creditCardId: "cc-1",
      cycleYear: 2026,
      cycleMonth: 12,
      closingDate: "2026-12-10",
      dueDate: "2026-12-20",
      totalCents: 100000n,
      paidCents: 40000n,
      creditSurplusCents: 0n,
      status: "partial",
      visibility: "shared",
      ownerUserId: U,
    };

    const res = computeSafeToSpend({
      today: "2026-12-07",
      accounts: [checking, reserveAccount],
      reserves,
      goals,
      statements: [openStatement],
      transactions: [settledTx],
      incomeSources: [],
      recurrences: [],
    });

    // Liquidez = R$ 3.000 (reserva está em a-res já excluída; meta está respaldada por r1; tx pago não subtrai de novo)
    // Menos R$ 600 restantes da fatura = R$ 2.400
    expect(res.data.consolidatedLiquidBalanceCents).toBe(300000n);
    expect(res.data.protectedReservesExcludedCents).toBe(0n);
    expect(res.data.unbackedGoalsExcludedCents).toBe(0n);
    expect(res.data.untilEndOfMonth.safeToSpendCents).toBe(240000n);
  });

  it("handles unlinked reserves, unbacked goals, overdue obligations, recurrences, safety margin, and approved budget slack", () => {
    const res = computeSafeToSpend({
      today: "2026-12-07",
      accounts: [makeAccount("a1", "Corrente", 500000n)],
      reserves: [
        {
          id: "r-unlinked",
          householdId: H,
          name: "Reserva sem conta separada",
          accountId: null,
          balanceCents: 100000n,
          allocatedCents: 20000n,
          isProtected: true,
          visibility: "shared",
          ownerUserId: U,
        },
      ],
      goals: [
        {
          id: "g-unbacked",
          householdId: H,
          name: "Viagem",
          targetCents: 200000n,
          allocatedCents: 50000n, // 30000 acima da reserva
          priority: 1,
          status: "active",
          visibility: "shared",
          ownerUserId: U,
        },
      ],
      statements: [
        {
          id: "st-overdue",
          householdId: H,
          creditCardId: "cc-1",
          cycleYear: 2026,
          cycleMonth: 11,
          closingDate: "2026-11-10",
          dueDate: "2026-12-01",
          totalCents: 40000n,
          paidCents: 0n,
          creditSurplusCents: 0n,
          status: "overdue",
          visibility: "shared",
          ownerUserId: U,
        },
      ],
      transactions: [
        {
          id: "tx-overdue",
          householdId: H,
          kind: "expense",
          status: "planned",
          description: "Luz atrasada",
          amountCents: 20000n,
          purchaseDate: "2026-12-01",
          dueDate: "2026-12-03",
          paymentMethod: "boleto",
          accountId: "a1",
          installmentCount: 1,
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: U,
          createdBy: U,
        },
        {
          id: "tx-planned-in",
          householdId: H,
          kind: "income",
          status: "planned",
          description: "Bônus confirmado",
          amountCents: 100000n,
          purchaseDate: "2026-12-15",
          dueDate: "2026-12-15",
          paymentMethod: "pix",
          accountId: "a1",
          recurringId: "rec-mat-ignore",
          installmentCount: 1,
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: U,
          createdBy: U,
        },
      ],
      incomeSources: [],
      recurrences: [
        {
          id: "rec-exp",
          householdId: H,
          kind: "expense",
          description: "Internet",
          amountCents: 10000n,
          frequency: "monthly",
          nextDueDate: "2026-12-12",
          accountId: "a1",
          visibility: "shared",
          ownerUserId: U,
          isActive: true,
        },
        {
          id: "rec-inc",
          householdId: H,
          kind: "income",
          description: "Aluguel recebido",
          amountCents: 50000n,
          frequency: "monthly",
          nextDueDate: "2026-12-20",
          accountId: "a1",
          visibility: "shared",
          ownerUserId: U,
          isActive: true,
        },
      ],
      safetyMarginCents: 50000n,
      essentialNeedsPendingCents: 30000n,
      approvedBudgetSlackCents: 120000n,
    });

    expect(res.data.status).toBe("regular");
    expect(res.data.protectedReservesExcludedCents).toBe(100000n);
    expect(res.data.unbackedGoalsExcludedCents).toBe(30000n);
    expect(res.data.overdueObligationsCents).toBe(60000n);
    // Folga de caixa >= 120000, então teto orçamentário 120000 limita o SafeToSpend!
    expect(res.data.untilEndOfMonth.safeToSpendCents).toBe(120000n);
  });

  it("subtracts active debt installments inside SafeToSpend v2 horizon", () => {
    const res = computeSafeToSpend({
      today: "2026-12-07",
      accounts: [makeAccount("a1", "Corrente", 300000n)],
      reserves: [],
      goals: [],
      statements: [],
      transactions: [],
      incomeSources: [],
      recurrences: [],
      debts: [
        {
          id: "d1",
          householdId: H,
          creditor: "Empréstimo",
          debtType: "loan",
          originalAmountCents: 500000n,
          currentBalanceCents: 200000n,
          monthlyInterestRateBps: 200,
          annualCetBps: null,
          totalInstallments: 10,
          remainingInstallments: 4,
          installmentAmountCents: 50000n,
          dueDay: 15,
          informedPayoffCents: null,
          status: "active",
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: U,
        },
      ],
    });
    expect(res.data.untilEndOfMonth.safeToSpendCents).toBe(250000n);
  });

  it("meets performance SLA: p95 under 50ms on representative household dataset", () => {
    const accounts = [makeAccount("a1", "Principal", 450000n)];
    const transactions: FinancialTransaction[] = Array.from({ length: 200 }, (_, i) => ({
      id: `tx-${i}`,
      householdId: H,
      kind: i % 5 === 0 ? "income" : "expense",
      status: i > 170 ? "planned" : "posted",
      description: `Lançamento ${i}`,
      amountCents: 5000n + BigInt(i * 100),
      purchaseDate: "2026-12-02",
      dueDate: i > 170 ? "2026-12-22" : "2026-12-02",
      settledDate: i > 170 ? null : "2026-12-02",
      paymentMethod: "pix",
      accountId: "a1",
      installmentCount: 1,
      dataStatus: "confirmed",
      visibility: "shared",
      ownerUserId: U,
      createdBy: U,
    }));

    const timings: number[] = [];
    for (let run = 0; run < 40; run += 1) {
      const start = performance.now();
      computeSafeToSpend({
        today: "2026-12-07",
        accounts,
        reserves: [],
        goals: [],
        statements: [],
        transactions,
        incomeSources: [],
        recurrences: [],
      });
      timings.push(performance.now() - start);
    }
    timings.sort((a, b) => a - b);
    const p95 = timings[Math.floor(timings.length * 0.95)]!;
    expect(p95).toBeLessThan(50);
  });
});
