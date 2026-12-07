import { sumCents, type Cents } from "@/domain/money";
import type { FinancialTransaction, Installment, RecurringTransaction } from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import { FCE_VERSION } from "./ledger";
import { expandRecurrencesInWindow } from "./recurrence";

export interface ThreeViewsInput {
  monthStart: string; // YYYY-MM-DD
  monthEnd: string;   // YYYY-MM-DD
  transactions: readonly FinancialTransaction[];
  installments: readonly Installment[];
  recurrences: readonly RecurringTransaction[];
  traceId?: string;
}

export interface ThreeViewsReport {
  period: { start: string; end: string };
  /** V1 — Consumo e compras realizadas no período (inclui compras no cartão pelo valor integral) */
  v1Consumption: {
    cashAndAccountExpensesCents: Cents;
    cardPurchasesFullCents: Cents;
    feesAndInterestCents: Cents;
    refundsAndCancellationsOffsetCents: Cents;
    netConsumptionCents: Cents;
  };
  /** V2 — Compromissos mensais (não duplica compras no cartão com suas parcelas do mês) */
  v2MonthlyCommitments: {
    nonCardExpensesAndFeesCents: Cents;
    cardInstallmentsDueInMonthCents: Cents;
    plannedRecurringExpensesCents: Cents;
    debtPrincipalDueCents: Cents;
    totalCommitmentsCents: Cents;
    expectedIncomeCents: Cents;
    commitmentRatioPercent: number | null;
  };
  /** V3 — Fluxo de caixa realizado (somente dinheiro que efetivamente entrou ou saiu das contas) */
  v3RealizedCashFlow: {
    cashInflowsCents: Cents;
    cashOutflowsCents: Cents;
    netCashFlowCents: Cents;
    internalTransfersExcludedCents: Cents;
    reserveMovesExcludedCents: Cents;
    cardPaymentsIncludedInOutflowCents: Cents;
  };
  /** Ponte explícita de reconciliação entre V1, V2 e V3 */
  reconciliationBridge: {
    v1MinusV3Cents: Cents;
    unpaidCardPurchasesMinusCardPaymentsCents: Cents;
    notes: string[];
  };
}

function inRange(dateStr: string | null | undefined, start: string, end: string): boolean {
  if (!dateStr) return false;
  return dateStr >= start && dateStr <= end;
}

/**
 * Calcula as Três Visões Financeiras independentes e reconciliáveis (Seção 12)
 * respeitando todas as Regras Financeiras Invioláveis (Seção 13).
 */
export function computeThreeFinancialViews(input: ThreeViewsInput): EngineResult<ThreeViewsReport> {
  const { monthStart, monthEnd, transactions, installments, recurrences } = input;
  const activeTx = transactions.filter((t) => t.status !== "cancelled" && t.status !== "reversed");

  // --- V1: Consumo e compras realizadas ---
  let cashAndAccountExpensesCents = 0n;
  let cardPurchasesFullCents = 0n;
  let feesAndInterestCents = 0n;
  let refundsAndCancellationsOffsetCents = 0n;

  for (const t of activeTx) {
    if (t.status !== "posted") continue;
    if (!inRange(t.purchaseDate, monthStart, monthEnd)) continue;

    if (t.kind === "expense") {
      cashAndAccountExpensesCents += t.amountCents;
    } else if (t.kind === "card_purchase") {
      cardPurchasesFullCents += t.amountCents;
    } else if (t.kind === "fee_or_interest") {
      feesAndInterestCents += t.amountCents;
    } else if (t.kind === "refund" || t.kind === "chargeback" || t.kind === "cancellation") {
      refundsAndCancellationsOffsetCents += t.amountCents;
    }
    // transfer, opening_balance, card_payment, reserve_contribution, reserve_withdrawal, debt_principal:
    // explicitamente NÃO são despesas de consumo!
  }

  const netConsumptionCents =
    cashAndAccountExpensesCents +
    cardPurchasesFullCents +
    feesAndInterestCents -
    refundsAndCancellationsOffsetCents;

  // --- V2: Compromissos mensais ---
  let nonCardExpensesAndFeesCents = 0n;
  let debtPrincipalDueCents = 0n;
  let postedIncomeInMonthCents = 0n;
  let plannedIncomeInMonthCents = 0n;

  for (const t of activeTx) {
    const refDate = t.dueDate ?? t.settledDate ?? t.purchaseDate;
    if (!inRange(refDate, monthStart, monthEnd)) continue;

    if ((t.kind === "expense" || t.kind === "fee_or_interest") && !t.creditCardId) {
      nonCardExpensesAndFeesCents += t.amountCents;
    } else if (t.kind === "debt_principal") {
      debtPrincipalDueCents += t.amountCents;
    } else if (t.kind === "income") {
      if (t.status === "posted") {
        postedIncomeInMonthCents += t.amountCents;
      } else if (t.status === "planned") {
        plannedIncomeInMonthCents += t.amountCents;
      }
    }
  }

  const cardInstallmentsDueInMonthCents = sumCents(
    installments
      .filter((inst) => inst.status !== "reversed" && inRange(inst.dueDate, monthStart, monthEnd))
      .map((inst) => inst.amountCents),
  );

  // Recorrências futuras que ainda não possuem transação vinculada gerada
  const generatedRecurringIds = new Set(
    activeTx.filter((t) => t.recurringId && inRange(t.dueDate ?? t.purchaseDate, monthStart, monthEnd)).map((t) => t.recurringId!),
  );
  const expandedRecurrences = expandRecurrencesInWindow(recurrences, monthStart, monthEnd);
  let plannedRecurringExpensesCents = 0n;
  let recurringExpectedIncomeCents = 0n;

  for (const occ of expandedRecurrences) {
    if (generatedRecurringIds.has(occ.recurringId)) continue;
    if (occ.kind === "expense" && !occ.creditCardId) {
      plannedRecurringExpensesCents += occ.amountCents;
    } else if (occ.kind === "income") {
      recurringExpectedIncomeCents += occ.amountCents;
    }
  }

  const totalCommitmentsCents =
    nonCardExpensesAndFeesCents +
    cardInstallmentsDueInMonthCents +
    plannedRecurringExpensesCents +
    debtPrincipalDueCents;

  const expectedIncomeCents = postedIncomeInMonthCents + plannedIncomeInMonthCents + recurringExpectedIncomeCents;
  const commitmentRatioPercent =
    expectedIncomeCents > 0n
      ? Number((totalCommitmentsCents * 10_000n) / expectedIncomeCents) / 100
      : null;

  // --- V3: Fluxo de caixa realizado ---
  let cashInflowsCents = 0n;
  let cashOutflowsCents = 0n;
  let internalTransfersExcludedCents = 0n;
  let reserveMovesExcludedCents = 0n;
  let cardPaymentsIncludedInOutflowCents = 0n;

  for (const t of activeTx) {
    if (t.status !== "posted") continue;
    const cashDate = t.settledDate ?? t.purchaseDate;
    if (!inRange(cashDate, monthStart, monthEnd)) continue;

    if (t.kind === "income") {
      cashInflowsCents += t.amountCents;
    } else if (t.kind === "refund" && t.accountId && !t.creditCardId) {
      // Estorno em conta devolve dinheiro, sem inflar receita recorrente (entra apenas como ajuste de saída/fluxo ou inflow não-recorrente)
      cashOutflowsCents -= t.amountCents;
    } else if ((t.kind === "expense" || t.kind === "fee_or_interest") && t.accountId && !t.creditCardId) {
      cashOutflowsCents += t.amountCents;
    } else if (t.kind === "card_payment") {
      cashOutflowsCents += t.amountCents;
      cardPaymentsIncludedInOutflowCents += t.amountCents;
    } else if (t.kind === "debt_principal") {
      cashOutflowsCents += t.amountCents;
    } else if (t.kind === "transfer") {
      internalTransfersExcludedCents += t.amountCents;
    } else if (t.kind === "reserve_contribution" || t.kind === "reserve_withdrawal") {
      reserveMovesExcludedCents += t.amountCents;
    }
  }

  const netCashFlowCents = cashInflowsCents - cashOutflowsCents;
  const v1MinusV3Cents = netConsumptionCents - cashOutflowsCents;
  const unpaidCardPurchasesMinusCardPaymentsCents =
    cardPurchasesFullCents - cardPaymentsIncludedInOutflowCents;

  return {
    meta: {
      engineId: "fce.three-views",
      version: FCE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: "realized",
      coverageRatio: 1,
      assumptions: [
        "V1 reconhece compras no cartão pelo valor integral na data da compra.",
        "V2 reconhece compromissos mensais pelas parcelas devidas no mês, evitando duplicar faturas com compras.",
        "V3 considera exclusivamente movimentações liquidadas nas contas líquidas.",
        "Transferências entre contas próprias e aportes/resgates em reservas não compõem receitas nem despesas.",
      ],
      limitations: [],
      traceId: input.traceId ?? `views-${monthStart}`,
    },
    data: {
      period: { start: monthStart, end: monthEnd },
      v1Consumption: {
        cashAndAccountExpensesCents,
        cardPurchasesFullCents,
        feesAndInterestCents,
        refundsAndCancellationsOffsetCents,
        netConsumptionCents,
      },
      v2MonthlyCommitments: {
        nonCardExpensesAndFeesCents,
        cardInstallmentsDueInMonthCents,
        plannedRecurringExpensesCents,
        debtPrincipalDueCents,
        totalCommitmentsCents,
        expectedIncomeCents,
        commitmentRatioPercent,
      },
      v3RealizedCashFlow: {
        cashInflowsCents,
        cashOutflowsCents,
        netCashFlowCents,
        internalTransfersExcludedCents,
        reserveMovesExcludedCents,
        cardPaymentsIncludedInOutflowCents,
      },
      reconciliationBridge: {
        v1MinusV3Cents,
        unpaidCardPurchasesMinusCardPaymentsCents,
        notes: [
          "Diferença principal entre Consumo (V1) e Saídas de Caixa (V3) decorre de compras no cartão vs pagamentos de fatura, estornos no cartão e amortizações de principal.",
        ],
      },
    },
  };
}
