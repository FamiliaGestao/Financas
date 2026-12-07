import { describe, expect, it } from "vitest";
import type { Debt } from "@/domain/types";
import { evaluateDebts } from "@/engines/dme/debt";

const H = "hh-1";
const U = "user-1";

describe("Debt Management Engine (DME)", () => {
  it("compares Avalanche vs Snowball strategies cleanly and shows interest savings with extra payment", () => {
    const debts: Debt[] = [
      {
        id: "d-small-low",
        householdId: H,
        creditor: "Loja (menor saldo, juros baixos)",
        debtType: "installment_renegotiation",
        originalAmountCents: 120000n,
        currentBalanceCents: 100000n, // R$ 1.000
        monthlyInterestRateBps: 100,  // 1% a.m.
        annualCetBps: null,
        totalInstallments: 5,
        remainingInstallments: 4,
        installmentAmountCents: 30000n, // R$ 300
        dueDay: 10,
        informedPayoffCents: null,
        status: "active",
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
      },
      {
        id: "d-big-high",
        householdId: H,
        creditor: "Cartão Rotativo (juros altos)",
        debtType: "card_revolving",
        originalAmountCents: 400000n,
        currentBalanceCents: 400000n, // R$ 4.000
        monthlyInterestRateBps: 800,  // 8% a.m.
        annualCetBps: null,
        totalInstallments: 10,
        remainingInstallments: 10,
        installmentAmountCents: 60000n, // R$ 600
        dueDay: 15,
        informedPayoffCents: null,
        status: "active",
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
      },
    ];

    const report = evaluateDebts({ debts, monthlyExtraPaymentCents: 30000n });
    expect(report.data.totalDebtBalanceCents).toBe(500000n);
    // Avalanche ataca juros de 8% primeiro -> economiza mais juros totais que Bola de Neve!
    expect(report.data.avalanche.payoffOrderCreditors[0]).toContain("Cartão Rotativo");
    expect(report.data.snowball.payoffOrderCreditors[0]).toContain("Loja");
    expect(report.data.avalanche.totalInterestPaidCents).toBeLessThan(
      report.data.snowball.totalInterestPaidCents,
    );
    expect(report.data.avalanche.interestSavedVsBaselineCents).toBeGreaterThan(0n);
  });

  it("flags incomplete debt contracts and negative amortization without inventing rates or discounts", () => {
    const badDebts: Debt[] = [
      {
        id: "d-neg",
        householdId: H,
        creditor: "Rotativo Negativo",
        debtType: "card_revolving",
        originalAmountCents: null,
        currentBalanceCents: 200000n, // R$ 2.000
        monthlyInterestRateBps: 1000, // 10% = R$ 200/mês juros
        annualCetBps: null,
        totalInstallments: null,
        remainingInstallments: null,
        installmentAmountCents: 15000n, // R$ 150 < R$ 200 juros!
        dueDay: 10,
        informedPayoffCents: null,
        status: "active",
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
      },
      {
        id: "d-incomplete",
        householdId: H,
        creditor: "Dívida Sem Taxa",
        debtType: "other",
        originalAmountCents: null,
        currentBalanceCents: 100000n,
        monthlyInterestRateBps: null,
        annualCetBps: null,
        totalInstallments: null,
        remainingInstallments: null,
        installmentAmountCents: null,
        dueDay: null,
        informedPayoffCents: null,
        status: "active",
        dataStatus: "estimated",
        visibility: "shared",
        ownerUserId: U,
      },
    ];

    const report = evaluateDebts({ debts: badDebts });
    expect(report.data.diagnostics[0]?.isNegativeAmortization).toBe(true);
    expect(report.data.diagnostics[1]?.isIncompleteContract).toBe(true);
    expect(report.data.avalanche.isIncompleteSimulation).toBe(true);
  });
});
