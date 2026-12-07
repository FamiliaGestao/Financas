"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import type { SerializedPlanningOverview } from "@/lib/planning-types";

interface PreviewResponse {
  fileHash: string;
  alreadyImportedFile: boolean;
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

export function ImportacaoClient({ initialData }: { initialData: SerializedPlanningOverview }) {
  const router = useRouter();
  const [accountId, setAccountId] = useState(initialData.accounts[0]?.id ?? "");
  const [fileName, setFileName] = useState("extrato.csv");
  const [csvContent, setCsvContent] = useState(
    "Data;Descrição;Valor\n05/12/2026;Salário Mensal;7500,00\n06/12/2026;Supermercado Bairro;-345,80",
  );
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [approvedAmbiguous, setApprovedAmbiguous] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch("/api/import-csv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview", csvContent, accountId }),
    });
    const body = (await res.json()) as PreviewResponse & { error?: string };
    if (!res.ok) return setError(body.error ?? "Erro na prévia do CSV.");
    setPreview(body);
    setApprovedAmbiguous([]);
  }

  async function handleConfirm() {
    setError(null);
    const res = await fetch("/api/import-csv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "confirm",
        fileName,
        csvContent,
        accountId,
        approvedAmbiguousRowIndices: approvedAmbiguous,
      }),
    });
    const body = (await res.json()) as {
      error?: string;
      importedRows?: number;
      skippedDuplicates?: number;
      deduplicatedBatch?: boolean;
    };
    if (!res.ok) return setError(body.error ?? "Erro ao confirmar importação.");
    setFeedback(
      body.deduplicatedBatch
        ? "Arquivo já havia sido importado anteriormente (idempotência aplicada)."
        : `Importação concluída: ${body.importedRows} lançamento(s) importado(s), ${body.skippedDuplicates} duplicidade(s) ignorada(s).`,
    );
    setPreview(null);
    router.refresh();
  }

  return (
    <AppShell householdName={initialData.householdName} isDemoData={initialData.isDemoData}>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Importação de Extrato CSV</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Importe extratos com datas brasileiras, validação prévia, proteção contra duplicidades e revisão manual de lançamentos ambíguos.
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="imp-acc" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Conta de destino</label>
              <select
                id="imp-acc"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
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
              <label htmlFor="imp-file" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Arquivo CSV (opcional)</label>
              <input
                id="imp-file"
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setFileName(f.name);
                    setCsvContent(await f.text());
                  }
                }}
                className="mt-1 w-full text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="imp-text" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Conteúdo CSV</label>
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
            disabled={!accountId}
            className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)] disabled:opacity-50"
          >
            Gerar prévia e checar duplicidades
          </button>
        </form>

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
