import type { Cents } from "@/domain/money";
import { assertBalancedPostings } from "@/domain/invariants";
import type {
  LedgerAccount,
  LedgerAccountType,
  LedgerJournalEntry,
  LedgerPosting,
  TransactionKind,
  Visibility,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";

export const FCE_VERSION = "fce-v1.0.0";

export interface BuildLedgerEntryInput {
  id: string;
  householdId: string;
  entryDate: string;
  description: string;
  eventType: TransactionKind;
  postedBy: string;
  visibility?: Visibility;
  ownerUserId?: string;
  idempotencyKey?: string | null;
  amountCents: Cents;
  debitAccountId: string;
  creditAccountId: string;
}

export interface LedgerEventAccounts {
  assetAccountId?: string;
  destinationAssetAccountId?: string;
  reserveAccountId?: string;
  cardLiabilityAccountId?: string;
  debtLiabilityAccountId?: string;
  incomeNominalAccountId?: string;
  expenseNominalAccountId?: string;
  equityOpeningAccountId?: string;
}

/**
 * Resolve o par (conta devedora +, conta credora -) conforme a natureza contábil
 * do evento, garantindo integridade monetária e partidas dobradas.
 */
export function resolveEventAccountPair(
  kind: TransactionKind,
  accounts: LedgerEventAccounts,
): { debitAccountId: string; creditAccountId: string } {
  switch (kind) {
    case "opening_balance":
      return requirePair(accounts.assetAccountId, accounts.equityOpeningAccountId, kind);
    case "income":
      return requirePair(accounts.assetAccountId, accounts.incomeNominalAccountId, kind);
    case "expense":
    case "fee_or_interest":
    case "adjustment":
      if (accounts.cardLiabilityAccountId && !accounts.assetAccountId) {
        return requirePair(accounts.expenseNominalAccountId, accounts.cardLiabilityAccountId, kind);
      }
      return requirePair(accounts.expenseNominalAccountId, accounts.assetAccountId, kind);
    case "transfer":
      return requirePair(accounts.destinationAssetAccountId, accounts.assetAccountId, kind);
    case "card_purchase":
      return requirePair(accounts.expenseNominalAccountId, accounts.cardLiabilityAccountId, kind);
    case "card_payment":
      return requirePair(accounts.cardLiabilityAccountId, accounts.assetAccountId, kind);
    case "refund":
    case "chargeback":
    case "cancellation":
      if (accounts.cardLiabilityAccountId) {
        return requirePair(accounts.cardLiabilityAccountId, accounts.expenseNominalAccountId, kind);
      }
      return requirePair(accounts.assetAccountId, accounts.expenseNominalAccountId, kind);
    case "reserve_contribution":
      return requirePair(accounts.reserveAccountId, accounts.assetAccountId, kind);
    case "reserve_withdrawal":
      return requirePair(accounts.assetAccountId, accounts.reserveAccountId, kind);
    case "debt_principal":
      return requirePair(accounts.debtLiabilityAccountId, accounts.assetAccountId, kind);
  }
}

function requirePair(
  debit: string | undefined,
  credit: string | undefined,
  kind: TransactionKind,
): { debitAccountId: string; creditAccountId: string } {
  if (!debit || !credit) {
    throw new Error(`Contas contábeis obrigatórias ausentes para o evento "${kind}".`);
  }
  if (debit === credit) {
    throw new Error(`Conta devedora e credora não podem ser idênticas para "${kind}".`);
  }
  return { debitAccountId: debit, creditAccountId: credit };
}

/**
 * Constrói um lançamento contábil de partidas dobradas balanceado (soma = 0, >= 2 postings).
 */
export function buildDoubleEntry(input: BuildLedgerEntryInput): LedgerJournalEntry {
  if (input.amountCents <= 0n) {
    throw new RangeError("Valor do lançamento deve ser estritamente positivo.");
  }
  if (input.debitAccountId === input.creditAccountId) {
    throw new RangeError("Contrapartidas não podem apontar para a mesma conta contábil.");
  }

  const postings: LedgerPosting[] = [
    {
      id: `${input.id}:p1`,
      ledgerAccountId: input.debitAccountId,
      amountCents: input.amountCents,
    },
    {
      id: `${input.id}:p2`,
      ledgerAccountId: input.creditAccountId,
      amountCents: -input.amountCents,
    },
  ];

  assertBalancedPostings(postings);

  return {
    id: input.id,
    householdId: input.householdId,
    entryDate: input.entryDate,
    description: input.description.trim(),
    eventType: input.eventType,
    status: "posted",
    idempotencyKey: input.idempotencyKey ?? null,
    postedBy: input.postedBy,
    visibility: input.visibility ?? "shared",
    ownerUserId: input.ownerUserId ?? input.postedBy,
    postings,
  };
}

/**
 * Gera lançamento de reversão imutável referenciando o lançamento original (Seção 10.1).
 */
export function buildReversalEntry(params: {
  original: LedgerJournalEntry;
  reversalId: string;
  reversalDate: string;
  reason: string;
  reversedBy: string;
}): { updatedOriginal: LedgerJournalEntry; reversalEntry: LedgerJournalEntry } {
  if (params.original.status === "reversed") {
    throw new Error(`Lançamento ${params.original.id} já foi estornado anteriormente.`);
  }
  if (!params.reason.trim()) {
    throw new Error("Motivo da reversão é obrigatório.");
  }

  const reversedPostings: LedgerPosting[] = params.original.postings.map((p, idx) => ({
    id: `${params.reversalId}:r${idx + 1}`,
    ledgerAccountId: p.ledgerAccountId,
    amountCents: -p.amountCents,
  }));

  assertBalancedPostings(reversedPostings);

  const updatedOriginal: LedgerJournalEntry = {
    ...params.original,
    status: "reversed",
    reversalReason: params.reason.trim(),
  };

  const reversalEntry: LedgerJournalEntry = {
    id: params.reversalId,
    householdId: params.original.householdId,
    entryDate: params.reversalDate,
    description: `Estorno: ${params.original.description}`,
    eventType: "reversal",
    status: "posted",
    reversesEntryId: params.original.id,
    reversalReason: params.reason.trim(),
    postedBy: params.reversedBy,
    visibility: params.original.visibility,
    ownerUserId: params.original.ownerUserId,
    postings: reversedPostings,
  };

  return { updatedOriginal, reversalEntry };
}

export interface LedgerBalancesOutput {
  rawAccountSums: Record<string, Cents>;
  totalLiquidAssetsCents: Cents;
  totalReserveAssetsCents: Cents;
  totalCardLiabilitiesCents: Cents;
  totalDebtLiabilitiesCents: Cents;
  netLedgerCheckCents: Cents;
}

/**
 * Calcula saldos por conta contábil a partir do diário completo,
 * provando o fechamento global (soma de todos os postings = 0).
 */
export function computeLedgerBalances(
  ledgerAccounts: readonly LedgerAccount[],
  entries: readonly LedgerJournalEntry[],
  traceId = "fce-balances",
): EngineResult<LedgerBalancesOutput> {
  const rawSums: Record<string, Cents> = {};
  for (const acc of ledgerAccounts) {
    rawSums[acc.id] = 0n;
  }

  let netLedgerCheckCents = 0n;
  for (const entry of entries) {
    assertBalancedPostings(entry.postings);
    for (const posting of entry.postings) {
      rawSums[posting.ledgerAccountId] = (rawSums[posting.ledgerAccountId] ?? 0n) + posting.amountCents;
      netLedgerCheckCents += posting.amountCents;
    }
  }

  const byType = (type: LedgerAccountType): Cents => {
    let total = 0n;
    for (const acc of ledgerAccounts) {
      if (acc.accountType === type) {
        total += rawSums[acc.id] ?? 0n;
      }
    }
    return total;
  };

  const totalLiquidAssetsCents = byType("ASSET_LIQUID");
  const totalReserveAssetsCents = byType("ASSET_RESERVE");
  // Passivos têm saldo credor negativo no ledger bruto; exposição positiva = -raw
  const totalCardLiabilitiesCents = -byType("LIABILITY_CARD");
  const totalDebtLiabilitiesCents = -byType("LIABILITY_DEBT");

  return {
    meta: {
      engineId: "fce.ledger",
      version: FCE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: "realized",
      coverageRatio: 1,
      assumptions: [
        "Ativos possuem natureza devedora (+); passivos e receitas possuem natureza credora (-).",
        "Lançamentos revertidos permanecem no histórico compensados por sua respectiva reversão.",
      ],
      limitations: [],
      traceId,
    },
    data: {
      rawAccountSums: rawSums,
      totalLiquidAssetsCents,
      totalReserveAssetsCents,
      totalCardLiabilitiesCents,
      totalDebtLiabilitiesCents,
      netLedgerCheckCents,
    },
  };
}
