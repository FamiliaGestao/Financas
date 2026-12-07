import { describe, expect, it } from "vitest";
import type { FinancialTransaction } from "@/domain/types";
import { buildMonthlyClosureSnapshot, reopenMonthlyClosure } from "@/engines/closure/monthly-closure";
import { previewCsvImport, sanitizeUntrustedCsvText } from "@/engines/importer/csv-import";
import { evaluatePurchaseDecision } from "@/engines/purchase/purchase-eval";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";
import { runWhatIfSimulation } from "@/engines/simulator/what-if";

const H = "hh-1";
const U = "user-1";

const checking: AccountWithBalance = {
  id: "a1",
  householdId: H,
  name: "Conta",
  accountKind: "checking",
  ledgerAccountId: "la-1",
  reconciledBalanceCents: 200000n,
  overdraftLimitCents: 0n,
  isProtected: false,
  visibility: "shared",
  ownerUserId: U,
  isArchived: false,
  calculatedBalanceCents: 200000n,
};

describe("What-If Simulator, Purchase Evaluator, CSV Importer & Monthly Closure", () => {
  it("runs isolated What-If simulations without mutating input arrays", () => {
    const txs: FinancialTransaction[] = [];
    const baselineSts = {
      today: "2026-12-07",
      accounts: [checking],
      reserves: [],
      goals: [],
      statements: [],
      transactions: txs,
      incomeSources: [],
      recurrences: [],
    };
    const baselineCffe = {
      today: "2026-12-07",
      accounts: [checking],
      statements: [],
      installments: [],
      transactions: txs,
      incomeSources: [],
      recurrences: [],
    };

    const sim = runWhatIfSimulation({
      name: "Emergência",
      scenarioType: "emergency",
      amountCents: 250000n,
      baselineSts,
      baselineCffe,
    });

    expect(sim.data.impact.createsCashDeficitRisk).toBe(true);
    expect(sim.data.simulated.minCash30DaysCents).toBe(-50000n);
    expect(txs).toHaveLength(0); // nunca muta o estado real

    // Testar cenários adicionais: compra parcelada, perda de renda, aumento de renda, redução de despesas e quitação de dívida
    const instSim = runWhatIfSimulation({
      name: "TV 6x",
      scenarioType: "installment_purchase",
      amountCents: 180000n,
      installmentCount: 6,
      baselineSts: { ...baselineSts, approvedBudgetSlackCents: 100000n },
      baselineCffe,
    });
    expect(instSim.data.simulated.safeToSpendEndOfMonthCents).toBeLessThan(
      instSim.data.baseline.safeToSpendEndOfMonthCents,
    );

    const lossSim = runWhatIfSimulation({
      name: "Perda renda",
      scenarioType: "income_loss",
      amountCents: 100000n,
      baselineSts,
      baselineCffe,
    });
    expect(lossSim.data.impact.createsCashDeficitRisk).toBe(true);

    const incSim = runWhatIfSimulation({
      name: "Aumento salarial",
      scenarioType: "income_increase",
      amountCents: 150000n,
      baselineSts,
      baselineCffe,
    });
    expect(incSim.data.simulated.projectedEnd90DaysCents).toBeGreaterThan(
      incSim.data.baseline.projectedEnd90DaysCents,
    );

    const redSim = runWhatIfSimulation({
      name: "Corte assinaturas",
      scenarioType: "expense_reduction",
      amountCents: 30000n,
      baselineSts: { ...baselineSts, approvedBudgetSlackCents: 50000n },
      baselineCffe,
    });
    expect(redSim.data.simulated.safeToSpendEndOfMonthCents).toBe(80000n);

    const debtSim = runWhatIfSimulation({
      name: "Quitação dívida",
      scenarioType: "debt_payoff",
      amountCents: 50000n,
      baselineSts,
      baselineCffe,
    });
    expect(debtSim.data.impact.minCash30DaysDeltaCents).toBe(-50000n);
  });

  it("evaluates Podemos Comprar? across compatible, risk, postpone, and insufficient_data", () => {
    const stsOk = computeSafeToSpend({
      today: "2026-12-07",
      accounts: [checking],
      reserves: [],
      goals: [],
      statements: [],
      transactions: [],
      incomeSources: [],
      recurrences: [],
    }).data;

    const ok = evaluatePurchaseDecision({
      itemName: "Fone",
      amountCents: 30000n,
      paymentMethod: "pix",
      installmentCount: 1,
      urgency: "soon",
      necessity: "important",
      safeToSpend: stsOk,
    });
    expect(ok.data.classification).toBe("compatible");

    const risk = evaluatePurchaseDecision({
      itemName: "Notebook",
      amountCents: 300000n,
      paymentMethod: "pix",
      installmentCount: 1,
      urgency: "flexible",
      necessity: "desire",
      safeToSpend: stsOk,
    });
    expect(risk.data.classification).toBe("relevant_financial_risk");

    const cardOverLimit = evaluatePurchaseDecision({
      itemName: "TV",
      amountCents: 150000n,
      paymentMethod: "credit_card",
      installmentCount: 5,
      urgency: "soon",
      necessity: "desire",
      safeToSpend: stsOk,
      cardAvailableLimitCents: 100000n,
    });
    expect(cardOverLimit.data.classification).toBe("relevant_financial_risk");

    const stsUnavailable = computeSafeToSpend({
      today: "2026-12-07",
      accounts: [],
      reserves: [],
      goals: [],
      statements: [],
      transactions: [],
      incomeSources: [],
      recurrences: [],
    }).data;
    const insuf = evaluatePurchaseDecision({
      itemName: "Qualquer",
      amountCents: 10000n,
      paymentMethod: "pix",
      installmentCount: 1,
      urgency: "soon",
      necessity: "important",
      safeToSpend: stsUnavailable,
    });
    expect(insuf.data.classification).toBe("insufficient_data");

    // Compra que cabe no mês, mas ultrapassa o SafeToSpend até o próximo recebimento -> postpone_suggested / compatible_with_adjustments
    const stsTightNext = {
      ...stsOk,
      untilNextIncome: { ...stsOk.untilNextIncome, safeToSpendCents: 20000n },
      untilEndOfMonth: { ...stsOk.untilEndOfMonth, safeToSpendCents: 150000n },
    };
    const postpone = evaluatePurchaseDecision({
      itemName: "Móvel",
      amountCents: 80000n,
      paymentMethod: "pix",
      installmentCount: 1,
      urgency: "flexible",
      necessity: "desire",
      safeToSpend: stsTightNext,
    });
    expect(postpone.data.classification).toBe("postpone_suggested");

    const adjCard = evaluatePurchaseDecision({
      itemName: "Curso 4x",
      amountCents: 120000n,
      paymentMethod: "credit_card",
      installmentCount: 4,
      urgency: "soon",
      necessity: "important",
      safeToSpend: stsOk,
      activeGoalsMonthlyNeedCents: 180000n,
    });
    expect(adjCard.data.classification).toBe("compatible_with_adjustments");
  });

  it("parses Brazilian CSVs safely, sanitizes formulas, detects exact duplicates and flags ambiguous rows", () => {
    expect(sanitizeUntrustedCsvText("=CMD()")).toBe("'=CMD()");
    const existing: FinancialTransaction[] = [
      {
        id: "tx-exist",
        householdId: H,
        kind: "expense",
        status: "posted",
        description: "Padaria Central",
        amountCents: 2500n,
        purchaseDate: "2026-12-02",
        settledDate: "2026-12-02",
        paymentMethod: "debit",
        accountId: "a1",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: U,
        createdBy: U,
      },
    ];

    const csv = [
      "Data;Descrição;Valor",
      "02/12/2026;Padaria Central;-25,00",
      "02/12/2026;Café da Esquina;-25,00",
      "03/12/2026;Salário;5.000,00",
      "invalido;Sem valor;abc",
    ].join("\n");

    const preview = previewCsvImport({
      csvContent: csv,
      accountId: "a1",
      existingTransactions: existing,
      suggestCategory: () => "cat-outros",
    });

    expect(preview.counts).toEqual({
      total: 4,
      ready: 1,
      duplicateExact: 1,
      ambiguous: 1,
      invalid: 1,
    });

    // CSV com vírgula, aspas e coluna de tipo Débito + CSV vazio
    const commaCsv = 'Data,Descrição,Valor,Tipo\n04/12/2026,"Mercado ""Bom""",120.50,Débito';
    const commaPreview = previewCsvImport({
      csvContent: commaCsv,
      accountId: "a1",
      existingTransactions: [],
      suggestCategory: () => "cat-supermercado",
    });
    expect(commaPreview.delimiter).toBe(",");
    expect(commaPreview.rows[0]?.kind).toBe("expense");
    expect(commaPreview.rows[0]?.signedAmountCents).toBe(-12050n);

    const emptyPreview = previewCsvImport({
      csvContent: "",
      accountId: "a1",
      existingTransactions: [],
      suggestCategory: () => null,
    });
    expect(emptyPreview.counts.total).toBe(0);
  });

  it("builds monthly closure snapshot flagging unreconciled diffs and enforces audited reopen", () => {
    const unrec = buildMonthlyClosureSnapshot({
      cycleYear: 2026,
      cycleMonth: 12,
      totalReconciliationDiffCents: 1500n,
      v1ConsumptionCents: 100000n,
      v2CommitmentsCents: 100000n,
      v3InflowsCents: 200000n,
      v3OutflowsCents: 100000n,
      netWorthCents: 300000n,
      totalDebtBalanceCents: 0n,
      totalReservesCents: 50000n,
      checklist: {
        hasIncomeMappedOrConfirmed: true,
        hasZeroReconciliationDiff: false,
        pendingAccountsCount: 0,
        overdueStatementsCount: 0,
        budgetApprovedForMonth: true,
      },
    });
    expect(unrec.data.isReconciled).toBe(false);

    const closed = {
      id: "cls-1",
      householdId: H,
      cycleYear: 2026,
      cycleMonth: 12,
      version: 1,
      status: "closed" as const,
      reconciliationDiffCents: 0n,
      isReconciled: true,
      snapshot: {},
      visibility: "shared" as const,
      ownerUserId: U,
      createdAt: "2026-12-31T23:00:00Z",
    };

    expect(() =>
      reopenMonthlyClosure({
        existing: closed,
        reopenedBy: U,
        reason: "   ",
        nowIso: "2027-01-02T10:00:00Z",
      }),
    ).toThrow();

    const reopened = reopenMonthlyClosure({
      existing: closed,
      reopenedBy: U,
      reason: "Lançamento bancário tardio",
      nowIso: "2027-01-02T10:00:00Z",
    });
    expect(reopened.status).toBe("reopened");
    expect(reopened.reopenReason).toBe("Lançamento bancário tardio");

    expect(() =>
      reopenMonthlyClosure({
        existing: reopened,
        reopenedBy: U,
        reason: "Reabrir novamente",
        nowIso: "2027-01-03T10:00:00Z",
      }),
    ).toThrow();

    const recOk = buildMonthlyClosureSnapshot({
      cycleYear: 2026,
      cycleMonth: 12,
      totalReconciliationDiffCents: 0n,
      v1ConsumptionCents: 100000n,
      v2CommitmentsCents: 100000n,
      v3InflowsCents: 200000n,
      v3OutflowsCents: 100000n,
      netWorthCents: 300000n,
      totalDebtBalanceCents: 0n,
      totalReservesCents: 50000n,
      checklist: {
        hasIncomeMappedOrConfirmed: true,
        hasZeroReconciliationDiff: true,
        pendingAccountsCount: 0,
        overdueStatementsCount: 1,
        budgetApprovedForMonth: true,
      },
    });
    expect(recOk.data.isReconciled).toBe(true);
  });
});
