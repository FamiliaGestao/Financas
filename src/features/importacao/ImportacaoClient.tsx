"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import type { SerializedPlanningOverview } from "@/lib/planning-types";

type ImportFormat = "csv" | "ofx" | "xlsx" | "receipt_text";

interface PreviewResponse {
  fileHash: string;
  alreadyImportedFile?: boolean;
  normalizedCsv?: string;
  counts: {
    total: number;
    ready: number;
    duplicateExact: number;
    ambiguous: number;
    invalid: number;
  };
  rows: Array<{
    rowIndex: number;
    dateIso: string | null;
    description: string;
    signedAmountCents: string | null;
    status: string;
    reason?: string;
  }>;
}

interface ReceiptPreviewResponse {
  format: "receipt_text";
  parsedCount: number;
  items: Array<{
    productName: string;
    quantity: number;
    rawUnit: string;
    normalizedUnit: "g" | "ml" | "un";
    normalizedQuantity: number;
    totalPriceCents: string;
  }>;
}

export function ImportacaoClient({ initialData }: { initialData: SerializedPlanningOverview }) {
  const router = useRouter();
  const [format, setFormat] = useState<ImportFormat>("csv");
  const [accountId, setAccountId] = useState(initialData.accounts[0]?.id ?? "");
  const [fileName, setFileName] = useState("extrato.csv");
  const [csvContent, setCsvContent] = useState(
    "Data;Descrição;Valor\n05/12/2026;Salário Mensal;7500,00\n06/12/2026;Supermercado Bairro;-345,80",
  );
  const [base64Content, setBase64Content] = useState<string | null>(null);
  const [merchantName, setMerchantName] = useState("Supermercado Bairro");
  const [purchaseDate, setPurchaseDate] = useState(initialData.today);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<ReceiptPreviewResponse | null>(null);
  const [approvedAmbiguous, setApprovedAmbiguous] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleFormatChange(next: ImportFormat) {
    setFormat(next);
    setPreview(null);
    setReceiptPreview(null);
    setBase64Content(null);
    setError(null);
    setFeedback(null);
    if (next === "ofx" && fileName.endsWith(".csv")) {
      setFileName("extrato.ofx");
    } else if (next === "csv" && !fileName.endsWith(".csv")) {
      setFileName("extrato.csv");
    } else if (next === "receipt_text" && !csvContent.includes(";")) {
      setCsvContent("Arroz Branco;5;kg;29,90\nLeite Integral;2;l;11,80");
    }
  }

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setReceiptPreview(null);
    setPreview(null);

    const payload: Record<string, unknown> = {
      action: "preview",
      format,
      fileName,
      accountId,
    };
    if (format === "xlsx" && base64Content) {
      payload.base64Content = base64Content;
    } else {
      payload.csvContent = csvContent;
    }
    if (format === "receipt_text") {
      payload.merchantName = merchantName;
      payload.purchaseDate = purchaseDate;
    }

    const res = await fetch("/api/import-csv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as (PreviewResponse | ReceiptPreviewResponse) & { error?: string };
    if (!res.ok) return setError(body.error ?? "Erro na prévia do arquivo.");

    if (format === "receipt_text") {
      setReceiptPreview(body as ReceiptPreviewResponse);
      return;
    }
    setPreview(body as PreviewResponse);
    setApprovedAmbiguous([]);
  }

  async function handleConfirm() {
    setError(null);
    const payload: Record<string, unknown> = {
      action: "confirm",
      format,
      fileName,
      accountId,
      approvedAmbiguousRowIndices: approvedAmbiguous,
    };
    if (format === "xlsx" && base64Content) {
      payload.base64Content = base64Content;
    } else {
      payload.csvContent = csvContent;
    }
    if (format === "receipt_text") {
      payload.merchantName = merchantName;
      payload.purchaseDate = purchaseDate;
    }

    const res = await fetch("/api/import-csv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as {
      error?: string;
      importedRows?: number;
      skippedDuplicates?: number;
      deduplicatedBatch?: boolean;
      insertedCount?: number;
    };
    if (!res.ok) return setError(body.error ?? "Erro ao confirmar importação.");

    if (format === "receipt_text") {
      setFeedback(`${body.insertedCount ?? 0} item(ns) normalizados salvos com segurança.`);
      setReceiptPreview(null);
    } else {
      setFeedback(
        body.deduplicatedBatch
          ? "Arquivo já havia sido importado anteriormente (idempotência aplicada)."
          : `Importação concluída: ${body.importedRows} lançamento(s) importado(s), ${body.skippedDuplicates} duplicidade(s) ignorada(s).`,
      );
      setPreview(null);
    }
    router.refresh();
  }

  return (
    <AppShell householdName={initialData.householdName} isDemoData={initialData.isDemoData}>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Importação de Extratos &amp; Documentos</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Importe CSV, OFX bancário, planilhas XLSX sem macros ou itens opcionais de supermercado com validação prévia, idempotência e proteção contra injeção.
          </p>
        </div>

        {feedback ? (
          <p className="rounded-2xl bg-[var(--vita-positive)]/10 px-4 py-2.5 text-xs font-semibold text-[var(--vita-positive-text)]">
            {feedback}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-2xl bg-[var(--vita-risk)]/10 px-4 py-2.5 text-xs font-semibold text-[var(--vita-risk-text)]">
            {error}
          </p>
        ) : null}

        <form onSubmit={handlePreview} className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="imp-format" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Formato</label>
              <select
                id="imp-format"
                value={format}
                onChange={(e) => handleFormatChange(e.target.value as ImportFormat)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="csv">CSV (Extrato bancário)</option>
                <option value="ofx">OFX (FITID idempotente)</option>
                <option value="xlsx">XLSX (Sem macros)</option>
                <option value="receipt_text">Itens de Cupom (Opcional)</option>
              </select>
            </div>

            <div>
              <label htmlFor="imp-acc" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Conta de destino</label>
              <select
                id="imp-acc"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                disabled={format === "receipt_text"}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm disabled:opacity-50"
              >
                {initialData.accounts.length === 0 ? (
                  <option value="">Cadastre uma conta primeiro</option>
                ) : (
                  initialData.accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor="imp-file" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Arquivo (opcional)</label>
              <input
                id="imp-file"
                type="file"
                accept=".csv,.ofx,.xlsx,text/csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setFileName(f.name);
                  if (f.name.toLowerCase().endsWith(".xlsx")) {
                    setFormat("xlsx");
                    const buf = await f.arrayBuffer();
                    const bytes = new Uint8Array(buf);
                    let bin = "";
                    for (let i = 0; i < bytes.length; i += 1) {
                      bin += String.fromCharCode(bytes[i]!);
                    }
                    setBase64Content(btoa(bin));
                  } else {
                    if (f.name.toLowerCase().endsWith(".ofx")) setFormat("ofx");
                    setBase64Content(null);
                    setCsvContent(await f.text());
                  }
                }}
                className="mt-1 w-full text-xs"
              />
            </div>
          </div>

          {format === "receipt_text" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="imp-merchant" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Estabelecimento</label>
                <input
                  id="imp-merchant"
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="imp-date" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Data da compra</label>
                <input
                  id="imp-date"
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                />
              </div>
            </div>
          ) : null}

          <div>
            <label htmlFor="imp-text" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
              {format === "ofx"
                ? "Conteúdo OFX"
                : format === "receipt_text"
                  ? "Itens (Produto;Quantidade;Unidade;ValorTotal)"
                  : "Conteúdo CSV"}
            </label>
            <textarea
              id="imp-text"
              rows={5}
              value={csvContent}
              onChange={(e) => setCsvContent(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 font-mono text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={format !== "receipt_text" && !accountId}
            className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)] disabled:opacity-50"
          >
            Gerar prévia e checar duplicidades
          </button>
        </form>

        {receiptPreview ? (
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs">
                Itens analisados: <strong>{receiptPreview.parsedCount}</strong>
              </p>
              <button
                type="button"
                onClick={handleConfirm}
                className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
              >
                Confirmar importação
              </button>
            </div>
            <ul className="divide-y divide-[var(--vita-border)] text-xs">
              {receiptPreview.items.map((item, idx) => (
                <li key={`${item.productName}-${idx}`} className="flex items-center justify-between py-2">
                  <span>
                    {item.productName} ({item.quantity} {item.rawUnit} → {item.normalizedQuantity} {item.normalizedUnit})
                  </span>
                  <strong className="tabular-nums">{formatCentsStrBrl(item.totalPriceCents)}</strong>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {preview ? (
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs">
                Prontos: <strong>{preview.counts.ready}</strong> · Duplicados: <strong>{preview.counts.duplicateExact}</strong> · Ambíguos: <strong>{preview.counts.ambiguous}</strong> · Inválidos: <strong>{preview.counts.invalid}</strong>
              </p>
              <button
                type="button"
                onClick={handleConfirm}
                className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
              >
                Confirmar importação
              </button>
            </div>
            <ul className="divide-y divide-[var(--vita-border)] text-xs">
              {preview.rows.map((r) => (
                <li key={r.rowIndex} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="font-medium">
                      {formatIsoDatePtBr(r.dateIso)} · {r.description}
                    </p>
                    {r.reason ? <p className="text-[var(--vita-text-secondary)]">{r.reason}</p> : null}
                  </div>
                  <div className="flex items-center gap-3">
                    {r.status === "ambiguous_possible_duplicate" ? (
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={approvedAmbiguous.includes(r.rowIndex)}
                          onChange={(e) =>
                            setApprovedAmbiguous((prev) =>
                              e.target.checked
                                ? [...prev, r.rowIndex]
                                : prev.filter((x) => x !== r.rowIndex),
                            )
                          }
                        />
                        <span>Incluir mesmo assim</span>
                      </label>
                    ) : null}
                    <span className="font-semibold tabular-nums">
                      {r.signedAmountCents ? formatCentsStrBrl(r.signedAmountCents) : "—"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}
