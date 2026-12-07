import { sumCents, type Cents } from "@/domain/money";
import type { Asset, CreditCardStatement, Debt, FinancialReserve, FinancialTransaction } from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import type { AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";

export const WEE_VERSION = "wee-v1.0.0";

export interface WealthReport {
  liquidAssetsCents: Cents;
  reserveAssetsCents: Cents;
  nonFinancialAssetsCents: Cents;
  totalAssetsCents: Cents;
  cardLiabilitiesCents: Cents;
  debtLiabilitiesCents: Cents;
  totalLiabilitiesCents: Cents;
  netWorthCents: Cents;
  /** Crescimento patrimonial decomposto no período */
  periodBreakdown: {
    newSavingsFromIncomeMinusConsumptionCents: Cents;
    debtAmortizationCents: Cents;
    assetRevaluationCents: Cents;
    realizedInvestmentReturnsCents: Cents;
    internalTransfersNeutralCents: Cents;
  };
  /** Parcela do patrimônio que é apenas avaliação estimada de bens (não dinheiro líquido) */
  estimatedIlliquidShareCents: Cents;
  coverageRatio: number;
}

/**
 * Motor de Evolução Patrimonial (M13 — WEE):
 * apura patrimônio líquido sem duplicar reservas já em contas nem dívidas de bens financiados.
 */
export function computeWealthEvolution(params: {
  accounts: readonly AccountWithBalance[];
  reserves: readonly FinancialReserve[];
  assets: readonly Asset[];
  debts: readonly Debt[];
  statements: readonly CreditCardStatement[];
  periodTransactions: readonly FinancialTransaction[];
  periodAssetRevaluationCents?: Cents;
  traceId?: string;
}): EngineResult<WealthReport> {
  const {
    accounts,
    reserves,
    assets,
    debts,
    statements,
    periodTransactions,
    periodAssetRevaluationCents = 0n,
    traceId = "wee-report",
  } = params;

  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const accountIdsInSystem = new Set(activeAccounts.map((a) => a.id));

  let liquidAssetsCents = 0n;
  let reserveInAccountsCents = 0n;
  for (const acc of activeAccounts) {
    if (acc.accountKind === "reserve" || acc.isProtected) {
      reserveInAccountsCents += acc.calculatedBalanceCents;
    } else {
      liquidAssetsCents += acc.calculatedBalanceCents;
    }
  }

  // Reservas não vinculadas a uma conta já somada acima
  const unlinkedReservesCents = sumCents(
    reserves
      .filter((r) => !r.accountId || !accountIdsInSystem.has(r.accountId))
      .map((r) => r.balanceCents),
  );
  const reserveAssetsCents = reserveInAccountsCents + unlinkedReservesCents;

  const nonFinancialAssetsCents = sumCents(assets.map((a) => a.currentValuationCents));
  const totalAssetsCents = liquidAssetsCents + reserveAssetsCents + nonFinancialAssetsCents;

  const cardLiabilitiesCents = sumCents(
    statements.map((s) => (s.totalCents > s.paidCents ? s.totalCents - s.paidCents : 0n)),
  );
  const debtLiabilitiesCents = sumCents(
    debts.filter((d) => d.status === "active").map((d) => d.currentBalanceCents),
  );
  const totalLiabilitiesCents = cardLiabilitiesCents + debtLiabilitiesCents;
  const netWorthCents = totalAssetsCents - totalLiabilitiesCents;

  // Decomposição do período
  let incomeCents = 0n;
  let consumptionCents = 0n;
  let debtAmortizationCents = 0n;
  let internalTransfersNeutralCents = 0n;

  for (const t of periodTransactions) {
    if (t.status !== "posted") continue;
    if (t.kind === "income") incomeCents += t.amountCents;
    else if (t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest") {
      consumptionCents += t.amountCents;
    } else if (t.kind === "refund" || t.kind === "chargeback" || t.kind === "cancellation") {
      consumptionCents -= t.amountCents;
    } else if (t.kind === "debt_principal") {
      debtAmortizationCents += t.amountCents;
    } else if (t.kind === "transfer" || t.kind === "reserve_contribution" || t.kind === "reserve_withdrawal") {
      internalTransfersNeutralCents += t.amountCents;
    }
  }

  const estimatedIlliquidShareCents = sumCents(
    assets.filter((a) => a.isEstimated).map((a) => a.currentValuationCents),
  );

  const coverageRatio = activeAccounts.length > 0 ? 1 : assets.length > 0 || debts.length > 0 ? 0.5 : 0;

  return {
    meta: {
      engineId: "wee.wealth",
      version: WEE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: estimatedIlliquidShareCents > 0n ? "estimated" : "realized",
      coverageRatio,
      assumptions: [
        "Valorização estimada de bens imóveis/veículos compõe patrimônio líquido, mas é destacada como ilíquida e não disponível para gasto.",
        "Reservas vinculadas a contas já contabilizadas não são somadas duas vezes.",
      ],
      limitations: [],
      traceId,
    },
    data: {
      liquidAssetsCents,
      reserveAssetsCents,
      nonFinancialAssetsCents,
      totalAssetsCents,
      cardLiabilitiesCents,
      debtLiabilitiesCents,
      totalLiabilitiesCents,
      netWorthCents,
      periodBreakdown: {
        newSavingsFromIncomeMinusConsumptionCents: incomeCents - consumptionCents,
        debtAmortizationCents,
        assetRevaluationCents: periodAssetRevaluationCents,
        realizedInvestmentReturnsCents: 0n,
        internalTransfersNeutralCents,
      },
      estimatedIlliquidShareCents,
      coverageRatio,
    },
  };
}
