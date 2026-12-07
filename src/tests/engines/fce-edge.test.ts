import { describe, expect, it } from "vitest";
import type { FinancialTransaction, Installment, RecurringTransaction } from "@/domain/types";
import {
  applyStatementPayment,
  computeCardLimitSummary,
  generateCardInstallments,
} from "@/engines/fce/credit-card";
import { expandRecurrencesInWindow } from "@/engines/fce/recurrence";
import { computeThreeFinancialViews } from "@/engines/fce/reconciliation";
import { buildDoubleEntry, buildReversalEntry, resolveEventAccountPair } from "@/engines/fce/ledger";

const H = "hh-1";
const U = "user-1";

describe("FCE Recurrence, Three Views Reconciliation & Edge Cases", () => {
  it("expands weekly, biweekly, monthly (clamping day 31 in Feb), and yearly recurrences", () => {
    const recurrences: RecurringTransaction[] = [
      {
        id: "rec-w",
        householdId: H,
        kind: "expense",
        description: "Feira",
        amountCents: 10000n,
        frequency: "weekly",
        nextDueDate: "2026-12-01",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
      {
        id: "rec-bw",
        householdId: H,
        kind: "income",
        description: "Quinzena",
        amountCents: 250000n,
        frequency: "biweekly",
        nextDueDate: "2026-12-05",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
      {
        id: "rec-m",
        householdId: H,
        kind: "expense",
        description: "Aluguel dia 31",
        amountCents: 200000n,
        frequency: "monthly",
        dayOfMonth: 31,
        nextDueDate: "2027-01-31",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
      {
        id: "rec-y",
        householdId: H,
        kind: "expense",
        description: "IPVA",
        amountCents: 180000n,
        frequency: "yearly",
        dayOfMonth: 15,
        nextDueDate: "2026-01-15",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
      {
        id: "rec-off",
        householdId: H,
        kind: "expense",
        description: "Inativa",
        amountCents: 5000n,
        frequency: "monthly",
        nextDueDate: "2026-12-10",
        visibility: "shared",
        ownerUserId: U,
        isActive: false,
      },
    ];

    const decOcc = expandRecurrencesInWindow(recurrences, "2026-12-01", "2026-12-31");
    expect(decOcc.filter((o) => o.recurringId === "rec-w")).toHaveLength(5);
    expect(decOcc.filter((o) => o.recurringId === "rec-bw")).toHaveLength(2);
    expect(decOcc.some((o) => o.recurringId === "rec-off")).toBe(false);

    const febOcc = expandRecurrencesInWindow(recurrences, "2027-02-01", "2027-02-28");
    expect(febOcc.find((o) => o.recurringId === "rec-m")?.dueDate).toBe("2027-02-28");

    const nextYearOcc = expandRecurrencesInWindow(recurrences, "2027-01-01", "2027-01-31");
    expect(nextYearOcc.some((o) => o.recurringId === "rec-y" && o.dueDate === "2027-01-15")).toBe(true);
  });

  it("reconciles V1, V2, and V3 with card purchases, installments, refunds, debt principal, and recurrences", () => {
    const txs: FinancialTransaction[] = [
      {
        id: "tx-inc",
        householdId: H,
        kind: "income",
        status: "posted",
        description: "Salário",
        amountCents: 600000n,
        purchaseDate: "2026-12-05",
        settledDate: "2026-12-05",
        paymentMethod: "transfer",
        accountId: "a1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "tx-exp",
        householdId: H,
        kind: "expense",
        status: "posted",
        description: "Supermercado",
        amountCents: 80000n,
        purchaseDate: "2026-12-06",
        settledDate: "2026-12-06",
        paymentMethod: "debit",
        accountId: "a1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "tx-card",
        householdId: H,
        kind: "card_purchase",
        status: "posted",
        description: "TV 3x",
        amountCents: 150000n,
        purchaseDate: "2026-12-07",
        paymentMethod: "credit_card",
        creditCardId: "cc1",
        installmentCount: 3,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "tx-refund",
        householdId: H,
        kind: "refund",
        status: "posted",
        description: "Estorno mercado",
        amountCents: 10000n,
        purchaseDate: "2026-12-08",
        settledDate: "2026-12-08",
        paymentMethod: "pix",
        accountId: "a1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "tx-cpay",
        householdId: H,
        kind: "card_payment",
        status: "posted",
        description: "Pagamento fatura",
        amountCents: 50000n,
        purchaseDate: "2026-12-10",
        settledDate: "2026-12-10",
        paymentMethod: "transfer",
        accountId: "a1",
        creditCardId: "cc1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "tx-debt",
        householdId: H,
        kind: "debt_principal",
        status: "posted",
        description: "Amortização empréstimo",
        amountCents: 30000n,
        purchaseDate: "2026-12-12",
        settledDate: "2026-12-12",
        paymentMethod: "boleto",
        accountId: "a1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "tx-res",
        householdId: H,
        kind: "reserve_contribution",
        status: "posted",
        description: "Aporte reserva",
        amountCents: 40000n,
        purchaseDate: "2026-12-13",
        settledDate: "2026-12-13",
        paymentMethod: "transfer",
        accountId: "a1",
        destinationAccountId: "a-res",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "tx-planned-inc",
        householdId: H,
        kind: "income",
        status: "planned",
        description: "Freela",
        amountCents: 100000n,
        purchaseDate: "2026-12-20",
        dueDate: "2026-12-20",
        paymentMethod: "pix",
        accountId: "a1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "tx-mat-rec",
        householdId: H,
        kind: "expense",
        status: "planned",
        description: "Água recorrente materializada",
        amountCents: 8000n,
        purchaseDate: "2026-12-18",
        dueDate: "2026-12-18",
        paymentMethod: "boleto",
        accountId: "a1",
        recurringId: "r-mat",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
    ];

    const installments: Installment[] = [
      {
        id: "i1",
        householdId: H,
        transactionId: "tx-card",
        creditCardId: "cc1",
        installmentNumber: 1,
        totalInstallments: 3,
        amountCents: 50000n,
        dueDate: "2026-12-20",
        status: "billed",
      },
    ];

    const recurrences: RecurringTransaction[] = [
      {
        id: "r1",
        householdId: H,
        kind: "expense",
        description: "Internet",
        amountCents: 12000n,
        frequency: "monthly",
        nextDueDate: "2026-12-22",
        accountId: "a1",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
      {
        id: "r2",
        householdId: H,
        kind: "income",
        description: "Aluguel recebido",
        amountCents: 100000n,
        frequency: "monthly",
        nextDueDate: "2026-12-25",
        accountId: "a1",
        visibility: "shared",
        ownerUserId: U,
        isActive: true,
      },
    ];

    const views = computeThreeFinancialViews({
      monthStart: "2026-12-01",
      monthEnd: "2026-12-31",
      transactions: txs,
      installments,
      recurrences,
    });

    // V1: 800 + 1500 - 100 = 2200
    expect(views.data.v1Consumption.netConsumptionCents).toBe(220000n);
    // V2: 800 + 80 (água planejada) + 500 (parcela) + 120 (internet) + 300 (principal) = 1800
    expect(views.data.v2MonthlyCommitments.totalCommitmentsCents).toBe(180000n);
    expect(views.data.v2MonthlyCommitments.expectedIncomeCents).toBe(800000n);
    // V3: inflows 6000; outflows 800 - 100 + 500 + 300 = 1500
    expect(views.data.v3RealizedCashFlow.cashInflowsCents).toBe(600000n);
    expect(views.data.v3RealizedCashFlow.cashOutflowsCents).toBe(150000n);
    expect(views.data.v3RealizedCashFlow.reserveMovesExcludedCents).toBe(40000n);
  });

  it("guards ledger errors on invalid account pairs, double reversals, and empty reasons", () => {
    expect(() =>
      resolveEventAccountPair("expense", { expenseNominalAccountId: "exp" }),
    ).toThrow();
    expect(() =>
      resolveEventAccountPair("transfer", { assetAccountId: "a1", destinationAssetAccountId: "a1" }),
    ).toThrow();
    expect(() =>
      buildDoubleEntry({
        id: "e1",
        householdId: H,
        entryDate: "2026-12-07",
        description: "Inválido",
        eventType: "expense",
        postedBy: U,
        amountCents: 0n,
        debitAccountId: "a1",
        creditAccountId: "a2",
      }),
    ).toThrow(RangeError);

    expect(() =>
      buildDoubleEntry({
        id: "e1b",
        householdId: H,
        entryDate: "2026-12-07",
        description: "Mesma conta",
        eventType: "expense",
        postedBy: U,
        amountCents: 1000n,
        debitAccountId: "a1",
        creditAccountId: "a1",
      }),
    ).toThrow(RangeError);

    expect(
      resolveEventAccountPair("fee_or_interest", {
        expenseNominalAccountId: "exp",
        cardLiabilityAccountId: "cc",
      }),
    ).toEqual({ debitAccountId: "exp", creditAccountId: "cc" });

    expect(
      resolveEventAccountPair("refund", {
        expenseNominalAccountId: "exp",
        cardLiabilityAccountId: "cc",
      }),
    ).toEqual({ debitAccountId: "cc", creditAccountId: "exp" });

    expect(
      resolveEventAccountPair("refund", {
        expenseNominalAccountId: "exp",
        assetAccountId: "a1",
      }),
    ).toEqual({ debitAccountId: "a1", creditAccountId: "exp" });

    const partialCardLimit = computeCardLimitSummary({
      card: {
        id: "cc-p",
        householdId: H,
        name: "Parcial",
        limitCents: 100000n,
        closingDay: 10,
        dueDay: 20,
        liabilityLedgerAccountId: "la-card",
        recognitionPolicy: "partial_on_statement",
        visibility: "shared",
        ownerUserId: U,
        isArchived: false,
      },
      ledgerLiabilityCents: 20000n,
      unbilledFutureInstallmentsCents: 30000n,
    });
    expect(partialCardLimit.data.usedLimitCents).toBe(50000n);

    expect(() =>
      applyStatementPayment({
        statement: {
          id: "st",
          householdId: H,
          creditCardId: "cc-p",
          cycleYear: 2026,
          cycleMonth: 12,
          closingDate: "2026-12-10",
          dueDate: "2026-12-20",
          totalCents: 10000n,
          paidCents: 0n,
          creditSurplusCents: 0n,
          status: "open",
          visibility: "shared",
          ownerUserId: U,
        },
        payment: {
          id: "p0",
          statementId: "st",
          creditCardId: "cc-p",
          accountId: "a1",
          amountCents: 0n,
          paymentDate: "2026-12-15",
          journalEntryId: "je0",
        },
        asOfDate: "2026-12-15",
      }),
    ).toThrow(RangeError);

    const instWithOverride = generateCardInstallments({
      transactionId: "tx-ov",
      householdId: H,
      creditCard: {
        id: "cc-ov",
        householdId: H,
        name: "Override",
        limitCents: 100000n,
        closingDay: 10,
        dueDay: 20,
        liabilityLedgerAccountId: "la-card",
        recognitionPolicy: "full_on_purchase",
        visibility: "shared",
        ownerUserId: U,
        isArchived: false,
      },
      purchaseDate: "2026-12-08",
      totalCents: 20000n,
      installmentCount: 2,
      overrides: [{ cycleYear: 2026, cycleMonth: 12, closingDate: "2026-12-12", dueDate: "2026-12-22" }],
    });
    expect(instWithOverride[0]?.dueDate).toBe("2026-12-22");

    const entry = buildDoubleEntry({
      id: "e2",
      householdId: H,
      entryDate: "2026-12-07",
      description: "Compra",
      eventType: "expense",
      postedBy: U,
      amountCents: 1000n,
      debitAccountId: "exp",
      creditAccountId: "a1",
    });

    expect(() =>
      buildReversalEntry({
        original: entry,
        reversalId: "rev1",
        reversalDate: "2026-12-07",
        reason: "   ",
        reversedBy: U,
      }),
    ).toThrow();

    const { updatedOriginal } = buildReversalEntry({
      original: entry,
      reversalId: "rev1",
      reversalDate: "2026-12-07",
      reason: "Cancelamento",
      reversedBy: U,
    });

    expect(() =>
      buildReversalEntry({
        original: updatedOriginal,
        reversalId: "rev2",
        reversalDate: "2026-12-07",
        reason: "Repetido",
        reversedBy: U,
      }),
    ).toThrow();
  });
});
