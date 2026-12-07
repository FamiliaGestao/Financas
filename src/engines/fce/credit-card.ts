import { maxCents, splitInstallments, type Cents } from "@/domain/money";
import type {
  CreditCard,
  CreditCardStatement,
  CreditCardStatementPayment,
  Installment,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import { FCE_VERSION } from "./ledger";

export interface CardCycleOverride {
  cycleYear: number;
  cycleMonth: number;
  closingDate?: string | null;
  dueDate?: string | null;
}

export interface CardPurchaseScheduleInput {
  transactionId: string;
  householdId: string;
  creditCard: CreditCard;
  purchaseDate: string; // YYYY-MM-DD
  totalCents: Cents;
  installmentCount: number;
  overrides?: readonly CardCycleOverride[];
}

export interface CardLimitSummary {
  creditCardId: string;
  limitCents: Cents;
  recognizedLiabilityCents: Cents;
  usedLimitCents: Cents;
  availableLimitCents: Cents;
  creditSurplusCents: Cents;
  futureInstallmentsTotalCents: Cents;
}

function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

function formatIsoDate(year: number, month1To12: number, day: number): string {
  const clampedDay = Math.min(day, daysInMonth(year, month1To12));
  const y = String(year).padStart(4, "0");
  const m = String(month1To12).padStart(2, "0");
  const d = String(clampedDay).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addMonths(year: number, month1To12: number, deltaMonths: number): { year: number; month: number } {
  const total = year * 12 + (month1To12 - 1) + deltaMonths;
  const newYear = Math.floor(total / 12);
  const newMonth = (total % 12) + 1;
  return { year: newYear, month: newMonth };
}

/**
 * Determina o ciclo de fatura (ano/mês) para uma data de compra,
 * tratando compras realizadas no dia de fechamento (entram no ciclo seguinte por padrão).
 */
export function resolveStatementCycleForPurchase(
  purchaseDate: string,
  closingDay: number,
  dueDay: number,
  overrides: readonly CardCycleOverride[] = [],
): { cycleYear: number; cycleMonth: number; closingDate: string; dueDate: string } {
  const [yStr, mStr, dStr] = purchaseDate.split("-");
  const pYear = Number(yStr);
  const pMonth = Number(mStr);
  const pDay = Number(dStr);

  const firstOverride = overrides.find((o) => o.cycleYear === pYear && o.cycleMonth === pMonth);
  const currentClosing = firstOverride?.closingDate ?? formatIsoDate(pYear, pMonth, closingDay);
  const closingDayEffective = Number(currentClosing.split("-")[2]);

  // Compras no dia do fechamento ou após vão para a próxima fatura
  const cycle = pDay >= closingDayEffective ? addMonths(pYear, pMonth, 1) : { year: pYear, month: pMonth };
  const targetOverride = overrides.find((o) => o.cycleYear === cycle.year && o.cycleMonth === cycle.month);

  const closingDate = targetOverride?.closingDate ?? formatIsoDate(cycle.year, cycle.month, closingDay);
  // Se o dia de vencimento for menor ou igual ao fechamento, vence no mês seguinte ao fechamento
  const dueCycle = dueDay <= closingDay ? addMonths(cycle.year, cycle.month, 1) : cycle;
  const dueDate = targetOverride?.dueDate ?? formatIsoDate(dueCycle.year, dueCycle.month, dueDay);

  return {
    cycleYear: cycle.year,
    cycleMonth: cycle.month,
    closingDate,
    dueDate,
  };
}

/**
 * Gera a grade de parcelas para uma compra no cartão, colocando centavos residuais
 * na 1ª parcela (Caso B: R$ 100 em 3x = R$ 33,34 + R$ 33,33 + R$ 33,33).
 */
export function generateCardInstallments(input: CardPurchaseScheduleInput): Installment[] {
  const amounts = splitInstallments(input.totalCents, input.installmentCount);
  const firstCycle = resolveStatementCycleForPurchase(
    input.purchaseDate,
    input.creditCard.closingDay,
    input.creditCard.dueDay,
    input.overrides,
  );

  const [dueYStr, dueMStr] = firstCycle.dueDate.split("-");
  const firstDueYear = Number(dueYStr);
  const firstDueMonth = Number(dueMStr);

  return amounts.map((amountCents, index) => {
    const targetDue = addMonths(firstDueYear, firstDueMonth, index);
    const targetOverride = input.overrides?.find(
      (o) => o.cycleYear === targetDue.year && o.cycleMonth === targetDue.month,
    );
    const dueDate =
      targetOverride?.dueDate ?? formatIsoDate(targetDue.year, targetDue.month, input.creditCard.dueDay);

    return {
      id: `${input.transactionId}:inst:${index + 1}`,
      householdId: input.householdId,
      transactionId: input.transactionId,
      creditCardId: input.creditCard.id,
      statementId: null,
      installmentNumber: index + 1,
      totalInstallments: input.installmentCount,
      amountCents,
      dueDate,
      status: "scheduled",
    };
  });
}

/**
 * Calcula limite utilizado e disponível sem dupla contagem de parcelas futuras (Caso C).
 * Quando `recognitionPolicy === 'full_on_purchase'`, o ledger já contém o passivo integral.
 */
export function computeCardLimitSummary(params: {
  card: CreditCard;
  ledgerLiabilityCents: Cents; // positivo = dívida no cartão; negativo = crédito excedente
  unbilledFutureInstallmentsCents: Cents;
  traceId?: string;
}): EngineResult<CardLimitSummary> {
  const { card, ledgerLiabilityCents, unbilledFutureInstallmentsCents } = params;

  // Caso C: se o ledger já reconhece o passivo integral na compra, não soma parcelas futuras novamente!
  const effectiveLiability =
    card.recognitionPolicy === "full_on_purchase"
      ? ledgerLiabilityCents
      : ledgerLiabilityCents + unbilledFutureInstallmentsCents;

  const creditSurplusCents = effectiveLiability < 0n ? -effectiveLiability : 0n;
  const usedLimitCents = maxCents(0n, effectiveLiability);
  // Crédito excedente já está refletido em effectiveLiability negativo, então não é somado duas vezes
  const availableLimitCents = maxCents(0n, card.limitCents - effectiveLiability);

  return {
    meta: {
      engineId: "fce.credit-card-limit",
      version: FCE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: "realized",
      coverageRatio: 1,
      assumptions: [
        card.recognitionPolicy === "full_on_purchase"
          ? "Política integral: passivo da compra parcelada reconhecido no ledger na data da compra; parcelas futuras não são somadas novamente ao limite utilizado."
          : "Política parcial: compromissos futuros ainda não faturados são agregados ao saldo devedor atual.",
      ],
      limitations: [
        "Liberação real de limite após pagamento depende do processamento da emissora.",
      ],
      traceId: params.traceId ?? `card-${card.id}`,
    },
    data: {
      creditCardId: card.id,
      limitCents: card.limitCents,
      recognizedLiabilityCents: ledgerLiabilityCents,
      usedLimitCents,
      availableLimitCents,
      creditSurplusCents,
      futureInstallmentsTotalCents: unbilledFutureInstallmentsCents,
    },
  };
}

/**
 * Aplica pagamento (integral, parcial ou antecipado) a uma fatura sem inventar juros
 * nem migrar saldo vencido automaticamente (Caso D e Seção 18.5).
 */
export function applyStatementPayment(params: {
  statement: CreditCardStatement;
  payment: Omit<CreditCardStatementPayment, "paymentKind">;
  asOfDate: string;
}): {
  updatedStatement: CreditCardStatement;
  remainingBalanceCents: Cents;
  paymentKind: "full" | "partial" | "advance";
} {
  const { statement, payment, asOfDate } = params;
  if (payment.amountCents <= 0n) {
    throw new RangeError("Valor de pagamento da fatura deve ser positivo.");
  }

  const newPaid = statement.paidCents + payment.amountCents;
  const isAdvance = payment.paymentDate <= statement.closingDate && statement.status === "open";

  let creditSurplusCents = statement.creditSurplusCents;
  let effectivePaid = newPaid;
  let remainingBalanceCents = 0n;

  if (newPaid > statement.totalCents) {
    creditSurplusCents += newPaid - statement.totalCents;
    effectivePaid = statement.totalCents;
    remainingBalanceCents = 0n;
  } else {
    remainingBalanceCents = statement.totalCents - newPaid;
  }

  let status = statement.status;
  if (remainingBalanceCents === 0n && statement.totalCents > 0n) {
    status = "paid";
  } else if (remainingBalanceCents > 0n) {
    status = asOfDate > statement.dueDate ? "overdue" : "partial";
  }

  const paymentKind: "full" | "partial" | "advance" = isAdvance
    ? "advance"
    : remainingBalanceCents === 0n
      ? "full"
      : "partial";

  return {
    updatedStatement: {
      ...statement,
      paidCents: effectivePaid,
      creditSurplusCents,
      status,
    },
    remainingBalanceCents,
    paymentKind,
  };
}
