import crypto from "node:crypto";
import { parseBrlToCents, type Cents } from "@/domain/money";
import type { FinancialTransaction } from "@/domain/types";

export const CSV_IMPORTER_VERSION = "csv-v1.0.0";

export interface CsvColumnMapping {
  dateIndex: number;
  descriptionIndex: number;
  amountIndex: number;
  typeIndex?: number;
}

export type CsvRowStatus = "ready" | "duplicate_exact" | "ambiguous_possible_duplicate" | "invalid";

export interface ParsedCsvImportRow {
  rowIndex: number;
  rawLine: string;
  dateIso: string | null;
  description: string;
  signedAmountCents: Cents | null;
  kind: "income" | "expense" | null;
  status: CsvRowStatus;
  reason?: string;
  suggestedCategoryId: string | null;
}

export interface CsvPreviewReport {
  fileHash: string;
  delimiter: "," | ";";
  headers: string[];
  rows: ParsedCsvImportRow[];
  counts: {
    total: number;
    ready: number;
    duplicateExact: number;
    ambiguous: number;
    invalid: number;
  };
}

/**
 * Sanitiza células contra CSV Formula Injection / texto malicioso de arquivos externos não confiáveis.
 */
export function sanitizeUntrustedCsvText(value: string): string {
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  if (/^[=+\-@\t\r]/.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

export function parseBrazilianOrIsoDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) {
    const [, dd, mm, yyyy] = br;
    const month = Number(mm);
    const day = Number(dd);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  return null;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function computeCsvFileHash(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

/**
 * Faz pré-visualização segura e idempotente de extrato CSV, identificando duplicidades exatas
 * e ambiguidades (mesma data e valor com descrição distinta -> não importa automaticamente).
 */
export function previewCsvImport(params: {
  csvContent: string;
  accountId: string;
  mapping?: CsvColumnMapping;
  existingTransactions: readonly FinancialTransaction[];
  suggestCategory: (description: string) => string | null;
}): CsvPreviewReport {
  const normalizedContent = params.csvContent.replace(/^\uFEFF/, "").trim();
  const fileHash = computeCsvFileHash(normalizedContent);
  const lines = normalizedContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return {
      fileHash,
      delimiter: ";",
      headers: [],
      rows: [],
      counts: { total: 0, ready: 0, duplicateExact: 0, ambiguous: 0, invalid: 0 },
    };
  }

  const firstLine = lines[0]!;
  const delimiter: "," | ";" =
    (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";

  const headers = splitCsvLine(firstLine, delimiter);
  const mapping: CsvColumnMapping = params.mapping ?? {
    dateIndex: 0,
    descriptionIndex: 1,
    amountIndex: 2,
    typeIndex: headers.length >= 4 ? 3 : undefined,
  };

  const accountTxs = params.existingTransactions.filter(
    (t) => t.accountId === params.accountId && t.status !== "cancelled" && t.status !== "reversed",
  );

  const rows: ParsedCsvImportRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    const cols = splitCsvLine(rawLine, delimiter);
    const rawDate = cols[mapping.dateIndex] ?? "";
    const rawDesc = cols[mapping.descriptionIndex] ?? "";
    const rawAmount = cols[mapping.amountIndex] ?? "";
    const rawType = mapping.typeIndex !== undefined ? (cols[mapping.typeIndex] ?? "") : "";

    const dateIso = parseBrazilianOrIsoDate(rawDate);
    const description = sanitizeUntrustedCsvText(rawDesc);

    let signedAmountCents: Cents | null = null;
    try {
      signedAmountCents = parseBrlToCents(rawAmount);
      if (rawType) {
        const lt = rawType
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        if ((lt.includes("deb") || lt.includes("said") || lt.includes("desp")) && signedAmountCents > 0n) {
          signedAmountCents = -signedAmountCents;
        }
      }
    } catch {
      signedAmountCents = null;
    }

    if (!dateIso || !description || signedAmountCents === null || signedAmountCents === 0n) {
      rows.push({
        rowIndex: i,
        rawLine,
        dateIso,
        description: description || "(vazio)",
        signedAmountCents,
        kind: null,
        status: "invalid",
        reason: "Data, descrição ou valor inválido.",
        suggestedCategoryId: null,
      });
      continue;
    }

    const absAmount = signedAmountCents < 0n ? -signedAmountCents : signedAmountCents;
    const kind: "income" | "expense" = signedAmountCents > 0n ? "income" : "expense";

    const sameDateAndAmount = accountTxs.filter(
      (t) => t.purchaseDate === dateIso && t.amountCents === absAmount && t.kind === kind,
    );

    const exactDup = sameDateAndAmount.some(
      (t) => t.description.trim().toLowerCase() === description.toLowerCase(),
    );
    const ambiguous = !exactDup && sameDateAndAmount.length > 0;

    let status: CsvRowStatus = "ready";
    let reason: string | undefined;
    if (exactDup) {
      status = "duplicate_exact";
      reason = "Movimentação idêntica já existe nesta conta.";
    } else if (ambiguous) {
      status = "ambiguous_possible_duplicate";
      reason = "Existe lançamento com mesma data e valor, porém descrição diferente. Confirme manualmente.";
    }

    rows.push({
      rowIndex: i,
      rawLine,
      dateIso,
      description,
      signedAmountCents,
      kind,
      status,
      reason,
      suggestedCategoryId: params.suggestCategory(description),
    });
  }

  return {
    fileHash,
    delimiter,
    headers,
    rows,
    counts: {
      total: rows.length,
      ready: rows.filter((r) => r.status === "ready").length,
      duplicateExact: rows.filter((r) => r.status === "duplicate_exact").length,
      ambiguous: rows.filter((r) => r.status === "ambiguous_possible_duplicate").length,
      invalid: rows.filter((r) => r.status === "invalid").length,
    },
  };
}
