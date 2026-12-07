import { splitInstallments, type Cents } from "@/domain/money";
import type { PaymentMethod, PurchaseClassification } from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import type { SafeToSpendReport } from "@/engines/safe-to-spend/safe-to-spend";

export const PURCHASE_EVAL_VERSION = "pe-v1.0.0";

export interface PurchaseEvalInput {
  itemName: string;
  amountCents: Cents;
  paymentMethod: PaymentMethod;
  installmentCount: number;
  urgency: "immediate" | "soon" | "flexible";
  necessity: "essential" | "important" | "desire";
  safeToSpend: SafeToSpendReport;
  cardAvailableLimitCents?: Cents | null;
  activeGoalsMonthlyNeedCents?: Cents;
  traceId?: string;
}

export interface PurchaseEvalReport {
  itemName: string;
  amountCents: Cents;
  firstMonthImpactCents: Cents;
  installmentAmountCents: Cents;
  classification: PurchaseClassification;
  reasons: string[];
  alternatives: string[];
}

/**
 * Avaliação Determinística "Podemos Comprar?" (Ciclo B):
 * analisa SafeToSpend, orçamento, fluxo futuro e limite do cartão sem impedir decisões do usuário.
 */
export function evaluatePurchaseDecision(input: PurchaseEvalInput): EngineResult<PurchaseEvalReport> {
  const {
    itemName,
    amountCents,
    paymentMethod,
    installmentCount,
    urgency,
    necessity,
    safeToSpend,
    cardAvailableLimitCents = null,
    activeGoalsMonthlyNeedCents = 0n,
    traceId = "pe-eval",
  } = input;

  const parts = splitInstallments(amountCents, Math.max(1, installmentCount));
  const firstInstallment = parts[0] ?? amountCents;
  const isCard = paymentMethod === "credit_card";
  const firstMonthImpactCents = isCard ? firstInstallment : amountCents;

  const reasons: string[] = [];
  const alternatives: string[] = [];
  let classification: PurchaseClassification;

  if (safeToSpend.status === "unavailable") {
    classification = "insufficient_data";
    reasons.push("Dados insuficientes: cadastre ao menos uma conta e saldo para avaliarmos com segurança.");
    return {
      meta: {
        engineId: "purchase.evaluate",
        version: PURCHASE_EVAL_VERSION,
        computedAt: new Date().toISOString(),
        dataNature: "unavailable",
        coverageRatio: 0,
        assumptions: ["Avaliação não impede a compra nem substitui decisão familiar."],
        limitations: ["Faltam dados básicos de liquidez."],
        traceId,
      },
      data: {
        itemName,
        amountCents,
        firstMonthImpactCents,
        installmentAmountCents: firstInstallment,
        classification,
        reasons,
        alternatives: ["Cadastre seu saldo atual e compromissos do mês para habilitar a análise."],
      },
    };
  }

  const stsNext = safeToSpend.untilNextIncome.safeToSpendCents;
  const stsMonth = safeToSpend.untilEndOfMonth.safeToSpendCents;
  const hasCashRisk = safeToSpend.untilEndOfMonth.cashDeficitRiskCents > 0n;

  if (isCard && cardAvailableLimitCents !== null && amountCents > cardAvailableLimitCents) {
    classification = "relevant_financial_risk";
    reasons.push("O valor total da compra excede o limite disponível atual do cartão selecionado.");
    alternatives.push("Considere dividir entre outro meio de pagamento ou aguardar a liberação de limite após pagamento da fatura.");
  } else if (hasCashRisk || firstMonthImpactCents > stsMonth) {
    classification =
      necessity === "essential" && urgency === "immediate"
        ? "compatible_with_adjustments"
        : "relevant_financial_risk";
    reasons.push(
      `O impacto imediato (${firstMonthImpactCents.toString()} centavos) supera o SafeToSpend até o fim do mês (${stsMonth.toString()} centavos).`,
    );
    if (necessity !== "essential") {
      alternatives.push("Reorganize categorias flexíveis do orçamento ou adie a compra para após o próximo recebimento.");
    } else {
      alternatives.push("Por ser essencial e urgente, ajuste envelopes flexíveis para evitar déficit no fechamento.");
    }
  } else if (firstMonthImpactCents > stsNext) {
    classification = urgency === "flexible" ? "postpone_suggested" : "compatible_with_adjustments";
    reasons.push(
      "Cabe no orçamento do mês, mas pressiona o caixa antes do próximo recebimento confirmado.",
    );
    alternatives.push(
      `Aguardar o próximo recebimento (${safeToSpend.untilNextIncome.horizonEndDate}) elimina o aperto intramês.`,
    );
  } else if (isCard && installmentCount > 1 && firstMonthImpactCents + activeGoalsMonthlyNeedCents > stsMonth) {
    classification = "compatible_with_adjustments";
    reasons.push(
      "A parcela cabe este mês, mas compromete parte da margem mensal destinada às suas metas.",
    );
    alternatives.push("Avalie se o atraso nos aportes das metas é aceitável para a família.");
  } else {
    classification = "compatible";
    reasons.push(
      "Compatível com seu SafeToSpend atual e compromissos conhecidos até o fechamento do mês.",
    );
  }

  return {
    meta: {
      engineId: "purchase.evaluate",
      version: PURCHASE_EVAL_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: "projected",
      coverageRatio: safeToSpend.status === "regular" ? 1 : 0.75,
      assumptions: [
        "Avalia impacto imediato e comprometimento mensal sem duplicar limite do cartão.",
        "Não bloqueia compras; decisão final pertence sempre ao usuário.",
      ],
      limitations: [],
      traceId,
    },
    data: {
      itemName,
      amountCents,
      firstMonthImpactCents,
      installmentAmountCents: firstInstallment,
      classification,
      reasons,
      alternatives,
    },
  };
}
