import crypto from "node:crypto";
import { centsToJsonString } from "@/domain/money";
import type { BackupBundle } from "@/domain/types";
import { computeLedgerBalances } from "@/engines/fce/ledger";
import { sanitizeUntrustedCsvText } from "@/engines/importer/csv-import";
import type { HouseholdDataset } from "@/repositories/types";
import { filterAuthorizedRecords, type SecurityContext } from "@/security/auth";

export const BACKUP_VERSION = "bkp-v1.0.0";

function serializeBigIntSafe(value: unknown): string {
  return JSON.stringify(
    value,
    (_k, v) => (typeof v === "bigint" ? { __vitaBigInt: v.toString() } : v),
    2,
  );
}

/**
 * Constrói pacote JSON estruturado com checksum SHA-256 e verificação do ledger (Seção 25).
 * Respeita integralmente isolamento multi-tenant e visibilidade privada por usuário.
 */
export function buildPortableJsonBackup(params: {
  dataset: HouseholdDataset;
  ctx: SecurityContext;
  nowIso?: string;
}): BackupBundle {
  const { dataset, ctx, nowIso = new Date().toISOString() } = params;

  const authorizedEntries = filterAuthorizedRecords(ctx, dataset.journalEntries);
  const ledgerCheck = computeLedgerBalances(dataset.ledgerAccounts, authorizedEntries);

  const dataPayload: BackupBundle["data"] = {
    accounts: filterAuthorizedRecords(ctx, dataset.accounts),
    categories: dataset.categories,
    creditCards: filterAuthorizedRecords(ctx, dataset.creditCards),
    transactions: filterAuthorizedRecords(ctx, dataset.transactions),
    journalEntries: authorizedEntries,
    reserves: filterAuthorizedRecords(ctx, dataset.reserves),
    goals: filterAuthorizedRecords(ctx, dataset.goals),
    budgets: filterAuthorizedRecords(ctx, dataset.budgets),
    debts: filterAuthorizedRecords(ctx, dataset.debts),
    assets: filterAuthorizedRecords(ctx, dataset.assets),
    monthlyClosures: filterAuthorizedRecords(ctx, dataset.monthlyClosures),
    financialPreferences: filterAuthorizedRecords(ctx, dataset.financialPreferences),
  };

  const checksumSha256 = crypto
    .createHash("sha256")
    .update(serializeBigIntSafe(dataPayload), "utf8")
    .digest("hex");

  return {
    schemaVersion: BACKUP_VERSION,
    exportedAt: nowIso,
    householdId: dataset.householdId,
    householdName: dataset.householdName,
    checksumSha256,
    ledgerIntegrityCheckCents: centsToJsonString(ledgerCheck.data.netLedgerCheckCents),
    data: dataPayload,
  };
}

export function serializeBackupBundleJson(bundle: BackupBundle): string {
  return serializeBigIntSafe(bundle);
}

/**
 * Exportação CSV sanitizada contra Formula Injection (Seção 25).
 */
export function buildPortableCsvExport(params: {
  dataset: HouseholdDataset;
  ctx: SecurityContext;
}): string {
  const txs = filterAuthorizedRecords(params.ctx, params.dataset.transactions);
  const catNames = new Map(params.dataset.categories.map((c) => [c.id, c.name]));

  const lines = ["data;tipo;status;descricao;categoria;valor_brl;visibilidade"];
  for (const t of txs) {
    const desc = sanitizeUntrustedCsvText(t.description).replace(/;/g, ",");
    const cat = sanitizeUntrustedCsvText(t.categoryId ? (catNames.get(t.categoryId) ?? "") : "");
    const signed =
      t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest"
        ? -t.amountCents
        : t.amountCents;
    const valStr = (Number(signed) / 100).toFixed(2).replace(".", ",");
    lines.push(`${t.purchaseDate};${t.kind};${t.status};${desc};${cat};${valStr};${t.visibility}`);
  }
  return lines.join("\n");
}

export interface BackupValidationReport {
  valid: boolean;
  checksumMatch: boolean;
  ledgerBalanced: boolean;
  counts: {
    accounts: number;
    transactions: number;
    journalEntries: number;
    budgets: number;
    goals: number;
  };
  errors: string[];
}

/**
 * Valida e restaura backup em memória isolada/descartável sem jamais tocar a base real (Caso D16).
 */
export function validateAndRestoreBackupIsolated(rawJson: string): BackupValidationReport {
  const errors: string[] = [];
  let parsed: BackupBundle;
  try {
    parsed = JSON.parse(rawJson, (_k, v) => {
      if (v && typeof v === "object" && "__vitaBigInt" in v && typeof (v as { __vitaBigInt: unknown }).__vitaBigInt === "string") {
        return BigInt((v as { __vitaBigInt: string }).__vitaBigInt);
      }
      return v;
    }) as BackupBundle;
  } catch {
    return {
      valid: false,
      checksumMatch: false,
      ledgerBalanced: false,
      counts: { accounts: 0, transactions: 0, journalEntries: 0, budgets: 0, goals: 0 },
      errors: ["BACKUP_INVALID_JSON: arquivo de backup corrompido ou ilegível."],
    };
  }

  if (!parsed?.data || !parsed.checksumSha256) {
    return {
      valid: false,
      checksumMatch: false,
      ledgerBalanced: false,
      counts: { accounts: 0, transactions: 0, journalEntries: 0, budgets: 0, goals: 0 },
      errors: ["BACKUP_INVALID_SCHEMA: campos obrigatórios ausentes."],
    };
  }

  const expectedHash = crypto
    .createHash("sha256")
    .update(serializeBigIntSafe(parsed.data), "utf8")
    .digest("hex");
  const checksumMatch = expectedHash === parsed.checksumSha256;
  if (!checksumMatch) {
    errors.push("BACKUP_CHECKSUM_MISMATCH: arquivo alterado após exportação.");
  }

  // Verifica partidas dobradas em todas as entradas do backup no sandbox em memória
  let ledgerBalanced = true;
  const entries = (parsed.data.journalEntries ?? []) as Array<{
    id?: string;
    postings?: Array<{ amountCents: bigint | string | number }>;
  }>;
  for (const je of entries) {
    const sum = (je.postings ?? []).reduce((acc, p) => acc + BigInt(p.amountCents), 0n);
    if (sum !== 0n) {
      ledgerBalanced = false;
      errors.push(`LEDGER_IMBALANCE_IN_BACKUP: lançamento ${je.id ?? "desconhecido"} não soma zero.`);
      break;
    }
  }

  return {
    valid: checksumMatch && ledgerBalanced && errors.length === 0,
    checksumMatch,
    ledgerBalanced,
    counts: {
      accounts: parsed.data.accounts?.length ?? 0,
      transactions: parsed.data.transactions?.length ?? 0,
      journalEntries: entries.length,
      budgets: parsed.data.budgets?.length ?? 0,
      goals: parsed.data.goals?.length ?? 0,
    },
    errors,
  };
}

export interface DisposableRestoreResult extends BackupValidationReport {
  referentialIntegrityOk: boolean;
  netLedgerCheckCents: string;
  householdName: string | null;
}

/**
 * Executa restauração descartável completa em memória isolada (V4.0 Release Gate):
 * valida checksum, partidas dobradas e integridade referencial de todas as coleções
 * sem alterar `.vita-data` nem a base remota.
 */
export function executeDisposableBackupRestore(rawJson: string): DisposableRestoreResult {
  const baseReport = validateAndRestoreBackupIsolated(rawJson);
  if (!baseReport.valid) {
    return {
      ...baseReport,
      referentialIntegrityOk: false,
      netLedgerCheckCents: "0",
      householdName: null,
    };
  }

  const parsed = JSON.parse(rawJson, (_k, v) => {
    if (
      v &&
      typeof v === "object" &&
      "__vitaBigInt" in v &&
      typeof (v as { __vitaBigInt: unknown }).__vitaBigInt === "string"
    ) {
      return BigInt((v as { __vitaBigInt: string }).__vitaBigInt);
    }
    return v;
  }) as BackupBundle;

  const accountIds = new Set(
    ((parsed.data.accounts ?? []) as Array<{ id: string }>).map((a) => a.id),
  );
  const cardIds = new Set(
    ((parsed.data.creditCards ?? []) as Array<{ id: string }>).map((c) => c.id),
  );
  const categoryIds = new Set(
    ((parsed.data.categories ?? []) as Array<{ id: string }>).map((c) => c.id),
  );
  const transactions = (parsed.data.transactions ?? []) as Array<{
    id: string;
    accountId?: string | null;
    creditCardId?: string | null;
    categoryId?: string | null;
  }>;

  const errors = [...baseReport.errors];
  for (const tx of transactions) {
    if (tx.accountId && !accountIds.has(tx.accountId)) {
      errors.push(`BACKUP_REF_ERROR: transação ${tx.id} referencia conta ausente ${tx.accountId}.`);
    }
    if (tx.creditCardId && !cardIds.has(tx.creditCardId)) {
      errors.push(`BACKUP_REF_ERROR: transação ${tx.id} referencia cartão ausente ${tx.creditCardId}.`);
    }
    if (tx.categoryId && categoryIds.size > 0 && !categoryIds.has(tx.categoryId)) {
      errors.push(`BACKUP_REF_ERROR: transação ${tx.id} referencia categoria ausente ${tx.categoryId}.`);
    }
  }

  const journalEntries = (parsed.data.journalEntries ?? []) as Array<{
    postings?: Array<{ amountCents: bigint | string | number }>;
  }>;
  const netLedgerCheck = journalEntries.reduce(
    (sum, je) => sum + (je.postings ?? []).reduce((s, p) => s + BigInt(p.amountCents), 0n),
    0n,
  );

  return {
    valid: errors.length === 0 && netLedgerCheck === 0n,
    checksumMatch: baseReport.checksumMatch,
    ledgerBalanced: baseReport.ledgerBalanced && netLedgerCheck === 0n,
    referentialIntegrityOk: errors.length === 0,
    netLedgerCheckCents: netLedgerCheck.toString(),
    householdName: parsed.householdName ?? null,
    counts: baseReport.counts,
    errors,
  };
}
