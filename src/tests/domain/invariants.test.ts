import { describe, expect, it } from "vitest";
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES } from "@/domain/categories";
import {
  assertBalancedPostings,
  assertReserveAllocationAvailable,
  FinancialInvariantError,
  isConsumptionKind,
  isNonConsumptionBalanceMove,
  isRecurringIncomeEligible,
} from "@/domain/invariants";

describe("Domain Categories & Invariants", () => {
  it("exposes all required initial Brazilian categories and protects essential ones", () => {
    expect(DEFAULT_EXPENSE_CATEGORIES.length).toBeGreaterThanOrEqual(19);
    expect(DEFAULT_INCOME_CATEGORIES.length).toBeGreaterThanOrEqual(6);
    expect(DEFAULT_EXPENSE_CATEGORIES.find((c) => c.key === "moradia")?.isProtected).toBe(true);
    expect(DEFAULT_EXPENSE_CATEGORIES.find((c) => c.key === "lazer")?.isProtected).toBe(false);
  });

  it("rejects invalid postings (<2, zero amount, unbalanced)", () => {
    expect(() => assertBalancedPostings([{ ledgerAccountId: "a", amountCents: 100n }])).toThrow(
      FinancialInvariantError,
    );
    expect(() =>
      assertBalancedPostings([
        { ledgerAccountId: "a", amountCents: 0n },
        { ledgerAccountId: "b", amountCents: 0n },
      ]),
    ).toThrow(FinancialInvariantError);
    expect(() =>
      assertBalancedPostings([
        { ledgerAccountId: "a", amountCents: 100n },
        { ledgerAccountId: "b", amountCents: -50n },
      ]),
    ).toThrow(FinancialInvariantError);
  });

  it("validates reserve allocation boundaries and transaction kind helpers", () => {
    expect(() =>
      assertReserveAllocationAvailable(
        { id: "r1", name: "Emergência", balanceCents: 1000n, allocatedCents: 200n },
        0n,
      ),
    ).toThrow(FinancialInvariantError);

    expect(() =>
      assertReserveAllocationAvailable(
        { id: "r1", name: "Emergência", balanceCents: 1000n, allocatedCents: 200n },
        800n,
      ),
    ).not.toThrow();

    expect(isConsumptionKind("expense")).toBe(true);
    expect(isConsumptionKind("card_purchase")).toBe(true);
    expect(isConsumptionKind("transfer")).toBe(false);
    expect(isRecurringIncomeEligible("income")).toBe(true);
    expect(isRecurringIncomeEligible("refund")).toBe(false);
    expect(isNonConsumptionBalanceMove("transfer")).toBe(true);
    expect(isNonConsumptionBalanceMove("card_payment")).toBe(true);
    expect(isNonConsumptionBalanceMove("expense")).toBe(false);
  });
});
