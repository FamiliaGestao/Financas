import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assertBalancedPostings, assertReserveAllocationAvailable, FinancialInvariantError } from "@/domain/invariants";
import { sumCents } from "@/domain/money";
import type { CreditCard, CreditCardStatement, FinancialTransaction, LedgerAccount, LedgerJournalEntry } from "@/domain/types";
import {
  applyStatementPayment,
  computeCardLimitSummary,
  generateCardInstallments,
  resolveStatementCycleForPurchase,
} from "@/engines/fce/credit-card";
import {
  buildDoubleEntry,
  buildReversalEntry,
  computeLedgerBalances,
  resolveEventAccountPair,
} from "@/engines/fce/ledger";
import { computeThreeFinancialViews } from "@/engines/fce/reconciliation";

const H = "hh-1";
const U = "user-1";

const ledgerAccounts: LedgerAccount[] = [
  { id: "la-nubank", householdId: H, name: "Nubank", accountType: "ASSET_LIQUID", visibility: "shared", ownerUserId: U },
  { id: "la-inter", householdId: H, name: "Inter", accountType: "ASSET_LIQUID", visibility: "shared", ownerUserId: U },
  { id: "la-res", householdId: H, name: "Reserva", accountType: "ASSET_RESERVE", visibility: "shared", ownerUserId: U },
  { id: "la-card", householdId: H, name: "Cartão Azul", accountType: "LIABILITY_CARD", visibility: "shared", ownerUserId: U },
  { id: "la-debt", householdId: H, name: "Empréstimo", accountType: "LIABILITY_DEBT", visibility: "shared", ownerUserId: U },
  { id: "la-inc", householdId: H, name: "Receitas", accountType: "INCOME_NOMINAL", visibility: "shared", ownerUserId: U },
  { id: "la-exp", householdId: H, name: "Despesas", accountType: "EXPENSE_NOMINAL", visibility: "shared", ownerUserId: U },
  { id: "la-eq", householdId: H, name: "Abertura", accountType: "EQUITY_OPENING", visibility: "shared", ownerUserId: U },
];

describe("Financial Core Engine (FCE)", () => {
  it("Caso A: transfer of R$ 500 between own accounts leaves consolidated balance unchanged and income/expense = 0", () => {
    const entries: LedgerJournalEntry[] = [];
    const openPair = resolveEventAccountPair("opening_balance", {
      assetAccountId: "la-nubank",
      equityOpeningAccountId: "la-eq",
    });
    entries.push(
      buildDoubleEntry({
        id: "e1",
        householdId: H,
        entryDate: "2026-12-01",
        description: "Saldo inicial",
        eventType: "opening_balance",
        postedBy: U,
        amountCents: 100000n,
        ...openPair,
      }),
    );

    const trPair = resolveEventAccountPair("transfer", {
      assetAccountId: "la-nubank",
      destinationAssetAccountId: "la-inter",
    });
    entries.push(
      buildDoubleEntry({
        id: "e2",
        householdId: H,
        entryDate: "2026-12-02",
        description: "Transferência Nubank -> Inter",
        eventType: "transfer",
        postedBy: U,
        amountCents: 50000n,
        ...trPair,
      }),
    );

    const bal = computeLedgerBalances(ledgerAccounts, entries);
    expect(bal.data.netLedgerCheckCents).toBe(0n);
    expect(bal.data.rawAccountSums["la-nubank"]).toBe(50000n);
    expect(bal.data.rawAccountSums["la-inter"]).toBe(50000n);
    expect(bal.data.totalLiquidAssetsCents).toBe(100000n);
    expect(bal.data.rawAccountSums["la-inc"]).toBe(0n);
    expect(bal.data.rawAccountSums["la-exp"]).toBe(0n);

    const txs: FinancialTransaction[] = [
      {
        id: "t1",
        householdId: H,
        kind: "opening_balance",
        status: "posted",
        description: "Saldo inicial",
        amountCents: 100000n,
        purchaseDate: "2026-12-01",
        settledDate: "2026-12-01",
        paymentMethod: "other",
        accountId: "a1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
      {
        id: "t2",
        householdId: H,
        kind: "transfer",
        status: "posted",
        description: "Transferência",
        amountCents: 50000n,
        purchaseDate: "2026-12-02",
        settledDate: "2026-12-02",
        paymentMethod: "transfer",
        accountId: "a1",
        destinationAccountId: "a2",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
    ];

    const views = computeThreeFinancialViews({
      monthStart: "2026-12-01",
      monthEnd: "2026-12-31",
      transactions: txs,
      installments: [],
      recurrences: [],
    });
    expect(views.data.v1Consumption.netConsumptionCents).toBe(0n);
    expect(views.data.v3RealizedCashFlow.cashInflowsCents).toBe(0n);
    expect(views.data.v3RealizedCashFlow.cashOutflowsCents).toBe(0n);
    expect(views.data.v3RealizedCashFlow.internalTransfersExcludedCents).toBe(50000n);
  });

  it("Caso C: installment purchase of R$ 900 recognizes full liability without double-counting future installments", () => {
    const card: CreditCard = {
      id: "cc-1",
      householdId: H,
      name: "Cartão Azul",
      limitCents: 300000n,
      closingDay: 10,
      dueDay: 20,
      liabilityLedgerAccountId: "la-card",
      recognitionPolicy: "full_on_purchase",
      visibility: "shared",
      ownerUserId: U,
      isArchived: false,
    };

    const pair = resolveEventAccountPair("card_purchase", {
      expenseNominalAccountId: "la-exp",
      cardLiabilityAccountId: "la-card",
    });
    const entry = buildDoubleEntry({
      id: "e-cc",
      householdId: H,
      entryDate: "2026-12-05",
      description: "Notebook 3x",
      eventType: "card_purchase",
      postedBy: U,
      amountCents: 90000n,
      ...pair,
    });
    const bal = computeLedgerBalances(ledgerAccounts, [entry]);
    expect(bal.data.totalCardLiabilitiesCents).toBe(90000n);

    const installments = generateCardInstallments({
      transactionId: "tx-cc",
      householdId: H,
      creditCard: card,
      purchaseDate: "2026-12-05",
      totalCents: 90000n,
      installmentCount: 3,
    });
    expect(installments.map((i) => i.amountCents)).toEqual([30000n, 30000n, 30000n]);

    const limitSummary = computeCardLimitSummary({
      card,
      ledgerLiabilityCents: bal.data.totalCardLiabilitiesCents,
      unbilledFutureInstallmentsCents: 60000n, // 2 parcelas futuras
    });
    // Passivo usado deve ser R$ 900 (90000), NÃO R$ 1.500!
    expect(limitSummary.data.usedLimitCents).toBe(90000n);
    expect(limitSummary.data.availableLimitCents).toBe(210000n);
  });

  it("Caso D: partial statement payment of R$ 400 on R$ 1.000 keeps R$ 600 remaining without inventing interest or consumption", () => {
    const statement: CreditCardStatement = {
      id: "st-1",
      householdId: H,
      creditCardId: "cc-1",
      cycleYear: 2026,
      cycleMonth: 12,
      closingDate: "2026-12-10",
      dueDate: "2026-12-20",
      totalCents: 100000n,
      paidCents: 0n,
      creditSurplusCents: 0n,
      status: "closed",
      visibility: "shared",
      ownerUserId: U,
    };

    const result = applyStatementPayment({
      statement,
      payment: {
        id: "pay-1",
        statementId: "st-1",
        creditCardId: "cc-1",
        accountId: "a1",
        amountCents: 40000n,
        paymentDate: "2026-12-18",
        journalEntryId: "je-pay-1",
      },
      asOfDate: "2026-12-18",
    });

    expect(result.paymentKind).toBe("partial");
    expect(result.remainingBalanceCents).toBe(60000n);
    expect(result.updatedStatement.status).toBe("partial");
    expect(result.updatedStatement.paidCents).toBe(40000n);

    // No ledger, pagamento de fatura reduz passivo e reduz ativo líquido, sem tocar EXPENSE_NOMINAL
    const payPair = resolveEventAccountPair("card_payment", {
      cardLiabilityAccountId: "la-card",
      assetAccountId: "la-nubank",
    });
    const payEntry = buildDoubleEntry({
      id: "je-pay-1",
      householdId: H,
      entryDate: "2026-12-18",
      description: "Pagamento parcial fatura",
      eventType: "card_payment",
      postedBy: U,
      amountCents: 40000n,
      ...payPair,
    });
    const bal = computeLedgerBalances(ledgerAccounts, [payEntry]);
    expect(bal.data.rawAccountSums["la-exp"]).toBe(0n);
  });

  it("Caso J: full refund of R$ 100 reverses expense without inflating recurring income", () => {
    const expPair = resolveEventAccountPair("expense", {
      expenseNominalAccountId: "la-exp",
      assetAccountId: "la-nubank",
    });
    const origEntry = buildDoubleEntry({
      id: "e-exp",
      householdId: H,
      entryDate: "2026-12-03",
      description: "Compra loja",
      eventType: "expense",
      postedBy: U,
      amountCents: 10000n,
      ...expPair,
    });
    const { updatedOriginal, reversalEntry } = buildReversalEntry({
      original: origEntry,
      reversalId: "e-rev",
      reversalDate: "2026-12-04",
      reason: "Estorno integral da loja",
      reversedBy: U,
    });

    const bal = computeLedgerBalances(ledgerAccounts, [updatedOriginal, reversalEntry]);
    expect(bal.data.rawAccountSums["la-exp"]).toBe(0n);
    expect(bal.data.rawAccountSums["la-inc"]).toBe(0n);
    expect(bal.data.netLedgerCheckCents).toBe(0n);
  });

  it("handles advance payment, credit surplus, closing-day purchase, reserves, debt principal, and fee separation", () => {
    // Compra no dia do fechamento entra no ciclo seguinte
    const cycle = resolveStatementCycleForPurchase("2026-12-10", 10, 20);
    expect(cycle.cycleYear).toBe(2027);
    expect(cycle.cycleMonth).toBe(1);

    // Crédito excedente ao pagar fatura
    const st: CreditCardStatement = {
      id: "st-2",
      householdId: H,
      creditCardId: "cc-1",
      cycleYear: 2026,
      cycleMonth: 12,
      closingDate: "2026-12-10",
      dueDate: "2026-12-20",
      totalCents: 50000n,
      paidCents: 0n,
      creditSurplusCents: 0n,
      status: "open",
      visibility: "shared",
      ownerUserId: U,
    };
    const adv = applyStatementPayment({
      statement: st,
      payment: {
        id: "p-adv",
        statementId: "st-2",
        creditCardId: "cc-1",
        accountId: "a1",
        amountCents: 60000n,
        paymentDate: "2026-12-08",
        journalEntryId: "je-adv",
      },
      asOfDate: "2026-12-08",
    });
    expect(adv.paymentKind).toBe("advance");
    expect(adv.updatedStatement.creditSurplusCents).toBe(10000n);
    expect(adv.updatedStatement.status).toBe("paid");

    // Reserva e principal de dívida
    const resContrib = resolveEventAccountPair("reserve_contribution", {
      reserveAccountId: "la-res",
      assetAccountId: "la-nubank",
    });
    const resWithdraw = resolveEventAccountPair("reserve_withdrawal", {
      reserveAccountId: "la-res",
      assetAccountId: "la-nubank",
    });
    const debtPrincipal = resolveEventAccountPair("debt_principal", {
      debtLiabilityAccountId: "la-debt",
      assetAccountId: "la-nubank",
    });
    expect(resContrib.debitAccountId).toBe("la-res");
    expect(resWithdraw.creditAccountId).toBe("la-res");
    expect(debtPrincipal.debitAccountId).toBe("la-debt");

    expect(() =>
      assertReserveAllocationAvailable(
        { id: "r1", name: "Emergência", balanceCents: 100000n, allocatedCents: 70000n },
        50000n,
      ),
    ).toThrow(FinancialInvariantError);
  });

  it("property: every generated double entry has >= 2 postings and sums to 0", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 1n, max: 10_000_000n }), (amount) => {
        const entry = buildDoubleEntry({
          id: "prop-1",
          householdId: H,
          entryDate: "2026-12-07",
          description: "Teste propriedade",
          eventType: "expense",
          postedBy: U,
          amountCents: amount,
          debitAccountId: "la-exp",
          creditAccountId: "la-nubank",
        });
        assertBalancedPostings(entry.postings);
        expect(sumCents(entry.postings.map((p) => p.amountCents))).toBe(0n);
      }),
    );
  });
});
