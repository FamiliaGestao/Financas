import { describe, expect, it } from "vitest";
import { DEFAULT_EXPENSE_CATEGORIES } from "@/domain/categories";
import type { Asset, Category, Debt, FinancialGoal, FinancialReserve, FinancialTransaction } from "@/domain/types";
import { computeCostOfLiving } from "@/engines/cle/cost-of-living";
import { evaluateGoals } from "@/engines/gpe/goals";
import { computeReverseFinancialPlan } from "@/engines/rfpe/reverse-plan";
import type { AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";
import { computeWealthEvolution } from "@/engines/wee/wealth";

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

describe("GPE, RFPE, CLE & WEE Engines", () => {
  it("GPE: evaluates competing goals, detects capacity conflict, and respects pause/completion", () => {
    const reserves: FinancialReserve[] = [
      {
        id: "r1",
        householdId: H,
        name: "Reserva",
        balanceCents: 100000n,
        allocatedCents: 60000n,
        isProtected: true,
        visibility: "shared",
        ownerUserId: U,
      },
    ];
    const goals: FinancialGoal[] = [
      {
        id: "g1",
        householdId: H,
        name: "Viagem",
        targetCents: 200000n,
        allocatedCents: 60000n,
        plannedMonthlyContributionCents: 50000n,
        deadlineDate: "2027-06-07",
        priority: 1,
        status: "active",
        visibility: "shared",
        ownerUserId: U,
      },
      {
        id: "g2",
        householdId: H,
        name: "Carro",
        targetCents: 3000000n,
        allocatedCents: 0n,
        plannedMonthlyContributionCents: 100000n,
        deadlineDate: "2027-12-07",
        priority: 2,
        status: "active",
        visibility: "shared",
        ownerUserId: U,
      },
      {
        id: "g3",
        householdId: H,
        name: "Pausada",
        targetCents: 100000n,
        allocatedCents: 0n,
        priority: 3,
        status: "paused",
        visibility: "shared",
        ownerUserId: U,
      },
    ];

    const report = evaluateGoals({
      today: "2026-12-07",
      goals,
      reserves,
      availableMonthlySavingsCapacityCents: 80000n,
    });
    expect(report.data.unallocatedReservesCents).toBe(40000n);
    expect(report.data.capacityConflict).toBe(true); // 500 + 1000 > 800
    expect(report.data.goals.find((g) => g.goalId === "g2")?.viability).toBe("unfeasible");
    expect(report.data.goals.find((g) => g.goalId === "g3")?.viability).toBe("paused");
  });

  it("RFPE: computes reverse financial plan for R$ 20.000 in 24 months without hiding unfeasibility", () => {
    const plan = computeReverseFinancialPlan({
      goalName: "Viagem Família",
      targetCents: 2000000n, // R$ 20.000
      alreadyAccumulatedCents: 200000n, // R$ 2.000
      desiredMonths: 24,
      currentMonthlySavingCapacityCents: 50000n, // R$ 500/mês
      flexibleExpensesMonthlyCents: 60000n,
      otherActiveGoalsMonthlyNeedCents: 20000n,
    });

    // Restam R$ 18.000 / 24 = R$ 750/mês; gap = R$ 250/mês; prazo atual = 18000/500 = 36 meses
    expect(plan.data.remainingCents).toBe(1800000n);
    expect(plan.data.requiredMonthlySavingCents).toBe(75000n);
    expect(plan.data.monthlyGapCents).toBe(25000n);
    expect(plan.data.isFeasibleAtCurrentPace).toBe(false);
    expect(plan.data.probableMonthsAtCurrentCapacity).toBe(36);
    expect(plan.data.options.some((o) => o.kind === "extend_deadline")).toBe(true);
    expect(plan.data.options.some((o) => o.kind === "keep_deadline_reorganize_flexible" && o.feasible)).toBe(true);
  });

  it("CLE: computes minimum, balanced, and current cost of living including vehicle maintenance", () => {
    const txs: FinancialTransaction[] = [
      {
        id: "t1",
        householdId: H,
        kind: "expense",
        status: "posted",
        description: "Aluguel",
        amountCents: 200000n,
        purchaseDate: "2026-12-05",
        paymentMethod: "boleto",
        categoryId: "cat-moradia",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "t2",
        householdId: H,
        kind: "expense",
        status: "posted",
        description: "Restaurantes",
        amountCents: 100000n,
        purchaseDate: "2026-12-06",
        paymentMethod: "pix",
        categoryId: "cat-restaurantes",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
    ];
    const assets: Asset[] = [
      {
        id: "as-car",
        householdId: H,
        name: "Carro",
        assetType: "vehicle",
        currentValuationCents: 5000000n,
        valuationDate: "2026-12-01",
        valuationSource: "FIPE",
        valuationMethod: "fipe",
        isEstimated: true,
        monthlyMaintenanceCents: 40000n,
        visibility: "shared",
        ownerUserId: U,
      },
    ];

    const cle = computeCostOfLiving({
      transactions: txs,
      categories,
      assets,
      monthlyIncomeCents: 600000n,
      plannedProjectsMonthlyCents: 50000n,
    });

    expect(cle.data.minimumMonthlyCostCents).toBe(240000n); // 2000 moradia + 400 manutenção carro
    expect(cle.data.currentStandardMonthlyCostCents).toBe(340000n);
    expect(cle.data.vehicleMaintenanceMonthlyCents).toBe(40000n);
    expect(cle.data.balancedMonthlyCostCents).toBe(310000n); // 2400 + 70% de 1000 flexível
    expect(cle.data.requiredIncomeWithProjectsCents).toBe(360000n);
  });

  it("WEE: computes net worth without duplicating linked reserves and distinguishes illiquid estimated assets", () => {
    const accounts: AccountWithBalance[] = [
      {
        id: "a1",
        householdId: H,
        name: "Corrente",
        accountKind: "checking",
        ledgerAccountId: "la-1",
        reconciledBalanceCents: 100000n,
        overdraftLimitCents: 0n,
        isProtected: false,
        visibility: "shared",
        ownerUserId: U,
        isArchived: false,
        calculatedBalanceCents: 100000n,
      },
      {
        id: "a-res",
        householdId: H,
        name: "Reserva",
        accountKind: "reserve",
        ledgerAccountId: "la-res",
        reconciledBalanceCents: 500000n,
        overdraftLimitCents: 0n,
        isProtected: true,
        visibility: "shared",
        ownerUserId: U,
        isArchived: false,
        calculatedBalanceCents: 500000n,
      },
    ];
    const reserves: FinancialReserve[] = [
      {
        id: "r1",
        householdId: H,
        name: "Reserva vinculada a a-res",
        accountId: "a-res", // já contabilizada acima -> não deve duplicar!
        balanceCents: 500000n,
        allocatedCents: 0n,
        isProtected: true,
        visibility: "shared",
        ownerUserId: U,
      },
    ];
    const assets: Asset[] = [
      {
        id: "as-1",
        householdId: H,
        name: "Veículo",
        assetType: "vehicle",
        currentValuationCents: 4000000n,
        valuationDate: "2026-12-01",
        valuationSource: "FIPE",
        valuationMethod: "fipe",
        isEstimated: true,
        monthlyMaintenanceCents: 0n,
        visibility: "shared",
        ownerUserId: U,
      },
    ];
    const debts: Debt[] = [
      {
        id: "d1",
        householdId: H,
        creditor: "Financiamento",
        debtType: "financing",
        originalAmountCents: 3000000n,
        currentBalanceCents: 1500000n,
        monthlyInterestRateBps: 100,
        annualCetBps: null,
        totalInstallments: 36,
        remainingInstallments: 20,
        installmentAmountCents: 100000n,
        dueDay: 15,
        informedPayoffCents: null,
        status: "active",
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
      },
    ];

    const wee = computeWealthEvolution({
      accounts,
      reserves,
      assets,
      debts,
      statements: [],
      periodTransactions: [],
    });

    // Ativos = 1000 + 5000 (sem duplicar r1) + 40000 = 46000; Passivos = 15000; PL = 31000
    expect(wee.data.totalAssetsCents).toBe(4600000n);
    expect(wee.data.totalLiabilitiesCents).toBe(1500000n);
    expect(wee.data.netWorthCents).toBe(3100000n);
    expect(wee.data.estimatedIlliquidShareCents).toBe(4000000n);
  });
});
