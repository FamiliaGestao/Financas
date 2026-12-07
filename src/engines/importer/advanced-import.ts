import crypto from "node:crypto";
import zlib from "node:zlib";
import { parseBrlToCents, type Cents } from "@/domain/money";
import type { FinancialTransaction } from "@/domain/types";
import { detectPromptInjection } from "@/engines/copilot/security";
import {
  previewCsvImport,
  sanitizeUntrustedCsvText,
  type CsvPreviewReport,
} from "./csv-import";

export const ADVANCED_IMPORTER_VERSION = "imp-v2.0.0";
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

const BLOCKED_EXTENSIONS = new Set([".exe", ".bat", ".cmd", ".ps1", ".sh", ".js", ".mjs", ".xlsm", ".docm", ".vbs"]);

export interface ValidatedImportSecurity {
  safe: boolean;
  fileHash: string;
  extension: string;
  rejectedReason?: string;
}

/**
 * Validação estrita de arquivos externos não confiáveis (Seção 18.3 & Caso D11).
 * Bloqueia arquivos executáveis, macros (xlsm/docm/vbaProject), tamanho > 2MB e payloads com scripts.
 */
export function validateUntrustedImportFile(params: {
  fileName: string;
  rawBytes: Uint8Array;
}): ValidatedImportSecurity {
  const nameLower = params.fileName.trim().toLowerCase();
  const dotIdx = nameLower.lastIndexOf(".");
  const extension = dotIdx >= 0 ? nameLower.slice(dotIdx) : "";
  const fileHash = crypto.createHash("sha256").update(params.rawBytes).digest("hex");

  if (params.rawBytes.byteLength === 0) {
    return { safe: false, fileHash, extension, rejectedReason: "INVALID_FILE_EMPTY: arquivo vazio." };
  }
  if (params.rawBytes.byteLength > MAX_IMPORT_BYTES) {
    return {
      safe: false,
      fileHash,
      extension,
      rejectedReason: `FILE_TOO_LARGE: limite máximo de ${MAX_IMPORT_BYTES / (1024 * 1024)} MB excedido.`,
    };
  }
  if (BLOCKED_EXTENSIONS.has(extension)) {
    return {
      safe: false,
      fileHash,
      extension,
      rejectedReason: `UNSAFE_EXTENSION: extensão "${extension}" com suporte a macros/execução é proibida.`,
    };
  }
  // Assinatura MZ (PE executable) ou ELF
  if (
    (params.rawBytes[0] === 0x4d && params.rawBytes[1] === 0x5a) ||
    (params.rawBytes[0] === 0x7f && params.rawBytes[1] === 0x45 && params.rawBytes[2] === 0x4c)
  ) {
    return {
      safe: false,
      fileHash,
      extension,
      rejectedReason: "EXECUTABLE_BINARY_BLOCKED: binário executável rejeitado.",
    };
  }

  const headAscii = Buffer.from(params.rawBytes.subarray(0, 4096)).toString("utf8");
  if (/<\s*script\b/i.test(headAscii) || headAscii.includes("vbaProject.bin")) {
    return {
      safe: false,
      fileHash,
      extension,
      rejectedReason: "ACTIVE_CONTENT_BLOCKED: conteúdo executável/macro detectado no documento.",
    };
  }

  return { safe: true, fileHash, extension };
}

function sanitizeImportedDescription(raw: string): string {
  const noFormula = sanitizeUntrustedCsvText(raw);
  const inj = detectPromptInjection(noFormula);
  if (inj.flagged) {
    // Neutraliza tentativa de prompt injection em descrições importadas (Caso D05)
    return "[TEXTO_IMPORTADO_SANITIZADO] Despesa/Lancamento";
  }
  return noFormula;
}

export interface OfxParsedTransaction {
  fitId: string | null;
  dateIso: string;
  description: string;
  signedAmountCents: Cents;
}

function parseOfxDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/**
 * Parser determinístico OFX 1.x (SGML) e 2.x (XML) sem IA generativa.
 */
export function parseOfxToRows(ofxContent: string): OfxParsedTransaction[] {
  const blocks = ofxContent.split(/<STMTTRN>/i).slice(1);
  const rows: OfxParsedTransaction[] = [];

  for (const rawBlock of blocks) {
    const block = rawBlock.split(/<\/STMTTRN>/i)[0] ?? rawBlock;
    const extractTag = (tag: string): string => {
      const rx = new RegExp(`<${tag}>([^<\\r\\n]+)`, "i");
      return block.match(rx)?.[1]?.trim() ?? "";
    };

    const dtPosted = parseOfxDate(extractTag("DTPOSTED"));
    const trnAmtRaw = extractTag("TRNAMT");
    const fitId = extractTag("FITID") || null;
    const memo = extractTag("NAME") || extractTag("MEMO") || "Movimentação OFX";

    if (!dtPosted || !trnAmtRaw) continue;
    let signedAmountCents: Cents;
    try {
      signedAmountCents = parseBrlToCents(trnAmtRaw);
    } catch {
      continue;
    }
    if (signedAmountCents === 0n) continue;

    rows.push({
      fitId,
      dateIso: dtPosted,
      description: sanitizeImportedDescription(memo),
      signedAmountCents,
    });
  }

  return rows;
}

/**
 * Extrai entradas de um arquivo ZIP/XLSX validado e bloqueia vbaProject.bin (macros).
 */
function readZipEntries(buffer: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let offset = 0;

  while (offset + 30 <= buffer.length) {
    const sig = buffer.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;

    const method = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const fileName = buffer.subarray(nameStart, nameStart + nameLen).toString("utf8");

    if (fileName.toLowerCase().includes("vbaproject.bin")) {
      throw new Error("MACRO_WORKBOOK_BLOCKED: planilhas com macros VBA não são permitidas (D11).");
    }

    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    if (method === 0) {
      files.set(fileName, compressed.toString("utf8"));
    } else if (method === 8) {
      files.set(fileName, zlib.inflateRawSync(compressed).toString("utf8"));
    }

    offset = dataStart + compressedSize;
  }

  return files;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Parser determinístico para planilhas Excel (.xlsx) sem dependências pesadas.
 */
export function parseXlsxToCsvLines(xlsxBytes: Buffer): string {
  const entries = readZipEntries(xlsxBytes);
  const sheetXml = entries.get("xl/worksheets/sheet1.xml");
  if (!sheetXml) {
    throw new Error("INVALID_XLSX: planilha xl/worksheets/sheet1.xml não encontrada.");
  }

  const sharedStringsXml = entries.get("xl/sharedStrings.xml") ?? "";
  const sharedStrings: string[] = [];
  for (const m of sharedStringsXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    const tParts = Array.from(m[1]!.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map((t) => decodeXmlEntities(t[1]!));
    sharedStrings.push(tParts.join(""));
  }

  const csvRows: string[] = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cMatch of rowMatch[1]!.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cMatch[1] ?? "";
      const body = cMatch[2] ?? "";
      const isShared = /\bt="s"/.test(attrs);
      const isInline = /\bt="inlineStr"/.test(attrs);
      let val = "";
      if (isInline) {
        val = sanitizeImportedDescription(decodeXmlEntities(body.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? ""));
      } else {
        const rawV = decodeXmlEntities(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "");
        const resolved = isShared ? (sharedStrings[Number(rawV)] ?? "") : rawV;
        if (!isShared && /^-?\d+(?:\.\d{1,4})?$/.test(resolved.trim())) {
          val = Number(resolved.trim()).toFixed(2).replace(".", ",");
        } else {
          val = sanitizeImportedDescription(resolved);
        }
      }
      cells.push(val.replace(/;/g, ","));
    }
    if (cells.length > 0) {
      csvRows.push(cells.join(";"));
    }
  }

  return csvRows.join("\n");
}

/**
 * Pipeline unificado de pré-visualização para CSV, OFX e XLSX (Seções 18.1–18.3 & Casos D10/D11).
 */
export function previewAdvancedBankImport(params: {
  format: "csv" | "ofx" | "xlsx";
  fileName: string;
  rawBytes: Uint8Array;
  existingTransactions: readonly FinancialTransaction[];
  accountId?: string;
  suggestCategory?: (description: string) => string | null;
}): { security: ValidatedImportSecurity; preview: CsvPreviewReport | null } {
  const security = validateUntrustedImportFile({
    fileName: params.fileName,
    rawBytes: params.rawBytes,
  });
  if (!security.safe) {
    return { security, preview: null };
  }

  let normalizedCsv = "";
  if (params.format === "csv") {
    const rawText = Buffer.from(params.rawBytes).toString("utf8");
    normalizedCsv = rawText
      .split(/\r?\n/)
      .map((line, idx) => {
        if (idx === 0) return line;
        const inj = detectPromptInjection(line);
        return inj.flagged ? "2026-01-01;Texto sanitizado;0" : sanitizeImportedDescription(line).replace(/^'/, "");
      })
      .join("\n");
  } else if (params.format === "ofx") {
    const ofxText = Buffer.from(params.rawBytes).toString("utf8");
    const parsed = parseOfxToRows(ofxText);
    const existingKeys = new Set(
      params.existingTransactions
        .map((t) => t.idempotencyKey)
        .filter((k): k is string => Boolean(k)),
    );
    const lines = ["Data;Descrição;Valor"];
    for (const row of parsed) {
      // Se FITID já existe exatamente no ledger, preservamos duplicidade exata via idempotencyKey
      const descWithFit =
        row.fitId && existingKeys.has(`ofx-${row.fitId}`)
          ? `${row.description} [FITID:${row.fitId}]`
          : row.description;
      const valStr = (Number(row.signedAmountCents) / 100).toFixed(2).replace(".", ",");
      lines.push(`${row.dateIso};${descWithFit};${valStr}`);
    }
    normalizedCsv = lines.join("\n");
  } else {
    try {
      normalizedCsv = parseXlsxToCsvLines(Buffer.from(params.rawBytes));
    } catch (err) {
      return {
        security: {
          ...security,
          safe: false,
          rejectedReason: err instanceof Error ? err.message : "INVALID_XLSX",
        },
        preview: null,
      };
    }
  }

  const preview = previewCsvImport({
    csvContent: normalizedCsv,
    accountId: params.accountId ?? "import-preview-acc",
    existingTransactions: params.existingTransactions,
    suggestCategory: params.suggestCategory ?? (() => null),
  });

  // Garante neutralização adicional contra prompt injection na descrição de cada linha
  for (const r of preview.rows) {
    r.description = sanitizeImportedDescription(r.description);
  }

  return { security, preview };
}
