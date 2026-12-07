"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import { QuickEntrySheet } from "@/components/QuickEntrySheet";
import { ReconciliationBreakdown } from "@/components/ReconciliationBreakdown";
import type { SerializedDashboard } from "@/lib/dashboard-types";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";

const KIND_LABELS: Record<string, string> = {
  opening_balance: "Saldo inicial",
  income: "Receita",
  expense: "Despesa",
  transfer: "Transferência",
  card_purchase: "Compra no cartão",
  card_payment: "Pagamento de fatura",
  refund: "Estorno",
  chargeback: "Estorno cartão",
  cancellation: "Cancelamento",
  fee_or_interest: "Juros / Encargos",
  reserve_contribution: "Aporte reserva",
  reserve_withdrawal: "Resgate reserva",
  debt_principal: "Amortização dívida",
  adjustment: "Ajuste",
};

export function MovimentacoesClient({ initialData }: { initialData: SerializedDashboard }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [quickOpen, setQuickOpen] = useState(false);
  const [filterKind, setFilterKind] = useState<string>("all");
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch("/api/dashboard", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as SerializedDashboard);
    router.refresh();
  }

  async function handleReverse(txId: string) {
    setFeedback(null);
    const res = await fetch("/api/transactions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactionId: txId, reason: reason.trim() || "Estorno solicitado pelo usuário" }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback(body.error ?? "Erro ao estornar.");
      return;
    }
    setReversingId(null);
    setReason("");
    setFeedback("Estorno contabilizado com lançamento compensatório no ledger.");
    await refresh();
  }

  const filtered = data.transactions.filter((t) => (filterKind === "all" ? true : t.kind === filterKind));
  const categoryNameById = Object.fromEntries(data.categories.map((c) => [c.id, c.name]));

  return (
    <AppShell
      householdName={data.householdName}
      isDemoData={data.isDemoData}
      onQuickEntry={() => setQuickOpen(true)}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Movimentações &amp; Reconciliação</h1>
            <p className="text-sm text-[var(--vita-text-secondary)]">
              Lançamentos imutáveis no ledger com estorno auditado e três visões financeiras.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setQuickOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
          >
            <Plus className="h-4 w-4" />
            <span>Novo lançamento</span>
          </button>
        </div>

        <ReconciliationBreakdown threeViews={data.threeViews} />

        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold">Histórico de lançamentos</h2>
            <select
              aria-label="Filtrar por tipo"
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value)}
              className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs"
            >
              <option value="all">Todos os tipos</option>
              <option value="expense">Despesas</option>
              <option value="card_purchase">Compras no cartão</option>
              <option value="income">Receitas</option>
              <option value="transfer">Transferências</option>
              <option value="card_payment">Pagamentos de fatura</option>
              <option value="refund">Estornos</option>
            </select>
          </div>

          {feedback ? (
            <p className="mt-3 rounded-xl bg-[var(--vita-subtle)] px-3 py-2 text-xs font-medium">{feedback}</p>
          ) : null}

          {filtered.length === 0 ? (
            <p className="mt-4 text-sm text-[var(--vita-text-secondary)]">
              Nenhuma movimentação registrada neste filtro. Use o botão + para registrar sua primeira movimentação.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-[var(--vita-border)]">
              {filtered.map((tx) => {
                const isCredit = tx.kind === "income" || tx.kind === "refund";
                const canReverse =
                  tx.status === "posted" &&
                  tx.kind !== "refund" &&
                  tx.kind !== "opening_balance";
                return (
                  <li key={tx.id} className="py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{tx.description}</p>
                          <DataNatureBadge nature={tx.status === "planned" ? "planned" : "realized"} />
                          {tx.visibility === "private" ? (
                            <span className="rounded-full bg-[var(--vita-subtle)] px-2 py-0.5 text-[11px] text-[var(--vita-text-secondary)]">
                              Pessoal
                            </span>
                          ) : null}
                          {tx.status === "reversed" ? (
                            <span className="rounded-full bg-[var(--vita-risk)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--vita-risk-text)]">
                              Estornada
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--vita-text-secondary)]">
                          {KIND_LABELS[tx.kind] ?? tx.kind} · {formatIsoDatePtBr(tx.purchaseDate)}
                          {tx.categoryId && categoryNameById[tx.categoryId] ? ` · ${categoryNameById[tx.categoryId]}` : ""}
                          {tx.installmentCount > 1 ? ` · ${tx.installmentCount}x` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`font-display text-sm font-bold tabular-nums ${
                            isCredit ? "text-[var(--vita-positive-text)]" : "text-[var(--vita-text-primary)]"
                          }`}
                        >
                          {isCredit ? "+" : ""}
                          {formatCentsStrBrl(tx.amountCents)}
                        </span>
                        {canReverse ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReversingId(tx.id);
                              setReason("");
                            }}
                            title="Estornar lançamento"
                            className="rounded-lg border border-[var(--vita-border)] px-2.5 py-1 text-xs text-[var(--vita-text-secondary)] hover:bg-[var(--vita-subtle)]"
                          >
                            <RotateCcw className="inline h-3.5 w-3.5 mr-1" />
                            Estornar
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {reversingId === tx.id ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--vita-subtle)] p-3">
                        <input
                          type="text"
                          placeholder="Motivo do estorno (obrigatório)"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          className="min-w-[200px] flex-1 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-surface)] px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleReverse(tx.id)}
                          className="rounded-xl bg-[var(--vita-risk)] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Confirmar estorno
                        </button>
                        <button
                          type="button"
                          onClick={() => setReversingId(null)}
                          className="rounded-xl px-2.5 py-1.5 text-xs text-[var(--vita-text-secondary)]"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <QuickEntrySheet
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        dashboard={data}
        onSuccess={refresh}
      />
    </AppShell>
  );
}
