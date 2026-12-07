import type { Cents } from "./money";
import type { FinancialReserve, LedgerPosting, TransactionKind } from "./types";

export class FinancialInvariantError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "FinancialInvariantError";
    this.code = code;
  }
}

/**
 * Garante o invariante contábil central:
 * - Pelo menos 2 contrapartidas válidas
 * - Nenhum posting de zero centavos
 * - Soma dos lançamentos = 0 centavo
 */
export function assertBalancedPostings(postings: readonly Pick<LedgerPosting, "ledgerAccountId" | "amountCents">[]): void {
  if (postings.length < 2) {
    throw new FinancialInvariantError(
      "MIN_TWO_POSTINGS",
      `Evento contabilizado exige ao menos 2 contrapartidas (recebido: ${postings.length}).`,
    );
  }

  let sum = 0n;
  for (const posting of postings) {
    if (posting.amountCents === 0n) {
      throw new FinancialInvariantError("ZERO_POSTING", "Contrapartida de 0 centavo não é permitida.");
    }
    sum += posting.amountCents;
  }

  if (sum !== 0n) {
    throw new FinancialInvariantError(
      "UNBALANCED_ENTRY",
      `Lançamento contábil desbalanceado: soma = ${sum.toString()} centavos (esperado 0).`,
    );
  }
}

/**
 * Verifica alocação concorrente / disponível em reserva protegida (Caso de Aceitação F).
 */
export function assertReserveAllocationAvailable(
  reserve: Pick<FinancialReserve, "id" | "name" | "balanceCents" | "allocatedCents">,
  requestedCents: Cents,
): void {
  if (requestedCents <= 0n) {
    throw new FinancialInvariantError("INVALID_ALLOCATION", "Valor de alocação deve ser positivo.");
  }
  const available = reserve.balanceCents - reserve.allocatedCents;
  if (requestedCents > available) {
    throw new FinancialInvariantError(
      "RESERVE_OVERALLOCATION",
      `Reserva "${reserve.name}" possui apenas ${available.toString()} centavos livres; solicitado ${requestedCents.toString()} centavos.`,
    );
  }
}

/**
 * Classifica se um tipo de transação representa consumo real ou movimentação patrimonial/financeira
 * (Seção 13 — Regras Financeiras Invioláveis).
 */
export function isConsumptionKind(kind: TransactionKind): boolean {
  return kind === "expense" || kind === "card_purchase";
}

export function isRecurringIncomeEligible(kind: TransactionKind): boolean {
  return kind === "income";
}

export function isNonConsumptionBalanceMove(kind: TransactionKind): boolean {
  return (
    kind === "opening_balance" ||
    kind === "transfer" ||
    kind === "card_payment" ||
    kind === "reserve_contribution" ||
    kind === "reserve_withdrawal" ||
    kind === "debt_principal"
  );
}
