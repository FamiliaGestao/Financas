"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CreditCard as CardIcon } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { QuickEntrySheet } from "@/components/QuickEntrySheet";
import type { Visibility } from "@/domain/types";
import type { SerializedDashboard } from "@/lib/dashboard-types";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";

const STATEMENT_STATUS_LABEL: Record<string, string> = {
  open: "Aberta",
  closed: "Fechada",
  partial: "Pagamento parcial",
  paid: "Paga",
  overdue: "Em atraso",
  renegotiated: "Renegociada",
};

export function CartoesClient({ initialData }: { initialData: SerializedDashboard }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [quickOpen, setQuickOpen] = useState(false);

  const [name, setName] = useState("");
  const [last4, setLast4] = useState("");
  const [limitInput, setLimitInput] = useState("3000,00");
  const [closingDay, setClosingDay] = useState(10);
  const [dueDay, setDueDay] = useState(20);
  const [visibility, setVisibility] = useState<Visibility>("shared");
  const [error, setError] = useState<string | null>(null);

  const [payingStatementId, setPayingStatementId] = useState<string | null>(null);
  const [payAccountId, setPayAccountId] = useState(data.accounts[0]?.id ?? "");
  const [payAmountInput, setPayAmountInput] = useState("");

  async function refresh() {
    const res = await fetch("/api/dashboard", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as SerializedDashboard);
    router.refresh();
  }

  async function handleCreateCard(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/credit-cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, last4, limitInput, closingDay, dueDay, visibility }),
    });
    const payload = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(payload.error ?? "Erro ao cadastrar cartão.");
      return;
    }
    setName("");
    setLast4("");
    await refresh();
  }

  async function handlePayStatement(statementId: string) {
    setError(null);
    const accId = payAccountId || data.accounts[0]?.id;
    if (!accId) {
      setError("Cadastre uma conta antes de registrar pagamento de fatura.");
      return;
    }
    const res = await fetch("/api/credit-cards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        statementId,
        accountId: accId,
        amountInput: payAmountInput,
        paymentDate: data.today,
      }),
    });
    const payload = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(payload.error ?? "Erro ao pagar fatura.");
      return;
    }
    setPayingStatementId(null);
    setPayAmountInput("");
    await refresh();
  }

  return (
    <AppShell
      householdName={data.householdName}
      isDemoData={data.isDemoData}
      onQuickEntry={() => setQuickOpen(true)}
    >
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Cartões de Crédito e Faturas</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Controle de limite sem dupla contagem de parcelas e suporte a pagamento integral, parcial ou antecipado.
          </p>
        </div>

        {error ? (
          <p role="alert" className="rounded-xl bg-[var(--vita-risk)]/10 px-4 py-2.5 text-xs font-medium text-[var(--vita-risk-text)]">
            {error}
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleCreateCard}
            className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4 lg:col-span-1"
          >
            <h2 className="font-display text-base font-bold">Adicionar cartão</h2>
            <div>
              <label htmlFor="cc-name" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Nome do cartão
              </label>
              <input
                id="cc-name"
                type="text"
                required
                placeholder="Ex: Cartão Família"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cc-last4" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                  Final (4 dígitos)
                </label>
                <input
                  id="cc-last4"
                  type="text"
                  maxLength={4}
                  placeholder="1234"
                  value={last4}
                  onChange={(e) => setLast4(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="cc-limit" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                  Limite (R$)
                </label>
                <input
                  id="cc-limit"
                  type="text"
                  inputMode="decimal"
                  required
                  value={limitInput}
                  onChange={(e) => setLimitInput(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cc-close" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                  Dia fechamento
                </label>
                <input
                  id="cc-close"
                  type="number"
                  min={1}
                  max={31}
                  value={closingDay}
                  onChange={(e) => setClosingDay(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="cc-due" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                  Dia vencimento
                </label>
                <input
                  id="cc-due"
                  type="number"
                  min={1}
                  max={31}
                  value={dueDay}
                  onChange={(e) => setDueDay(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="cc-vis" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Visibilidade
              </label>
              <select
                id="cc-vis"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as Visibility)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="shared">Compartilhado (Família)</option>
                <option value="private">Pessoal (Somente eu)</option>
              </select>
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
            >
              Cadastrar cartão
            </button>
          </form>

          <div className="space-y-4 lg:col-span-2">
            {data.creditCards.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[var(--vita-border)] bg-[var(--vita-surface)] p-6 text-sm text-[var(--vita-text-secondary)]">
                Nenhum cartão cadastrado ainda.
              </div>
            ) : (
              data.creditCards.map((card) => (
                <section
                  key={card.id}
                  className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="flex items-center gap-2 font-display text-base font-bold">
                        <CardIcon className="h-4 w-4 text-[var(--vita-brand)]" />
                        <span>
                          {card.name}
                          {card.last4 ? ` •••• ${card.last4}` : ""}
                        </span>
                      </h3>
                      <p className="mt-0.5 text-xs text-[var(--vita-text-secondary)]">
                        Fecha dia {card.closingDay} · Vence dia {card.dueDay}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-[var(--vita-text-secondary)]">Limite disponível</p>
                      <p className="font-display text-xl font-bold tabular-nums text-[var(--vita-positive-text)]">
                        {formatCentsStrBrl(card.availableLimitCents)}
                      </p>
                      <p className="text-xs text-[var(--vita-text-secondary)] tabular-nums">
                        Utilizado: {formatCentsStrBrl(card.usedLimitCents)} / {formatCentsStrBrl(card.limitCents)}
                      </p>
                    </div>
                  </div>

                  {/* Faturas */}
                  <div className="mt-4 border-t border-[var(--vita-border)] pt-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--vita-text-secondary)]">
                      Faturas
                    </h4>
                    {card.statements.length === 0 ? (
                      <p className="mt-2 text-xs text-[var(--vita-text-secondary)]">
                        Nenhuma compra lançada neste cartão até o momento.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2.5">
                        {card.statements.map((st) => (
                          <li
                            key={st.id}
                            className="rounded-2xl bg-[var(--vita-subtle)] p-3.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-semibold text-[var(--vita-text-primary)]">
                                  Fatura {String(st.cycleMonth).padStart(2, "0")}/{st.cycleYear} ·{" "}
                                  {STATEMENT_STATUS_LABEL[st.status] ?? st.status}
                                </p>
                                <p className="text-[var(--vita-text-secondary)]">
                                  Vencimento: {formatIsoDatePtBr(st.dueDate)} · Pago:{" "}
                                  <span className="tabular-nums">{formatCentsStrBrl(st.paidCents)}</span>
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <div className="text-right">
                                  <p className="text-[var(--vita-text-secondary)]">Restante</p>
                                  <p className="font-display text-sm font-bold tabular-nums">
                                    {formatCentsStrBrl(st.remainingCents)}
                                  </p>
                                </div>
                                {BigInt(st.remainingCents) > 0n ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPayingStatementId(st.id);
                                      setPayAmountInput((Number(st.remainingCents) / 100).toFixed(2).replace(".", ","));
                                      if (!payAccountId && data.accounts[0]) {
                                        setPayAccountId(data.accounts[0].id);
                                      }
                                    }}
                                    className="rounded-xl bg-[var(--vita-brand)] px-3 py-1.5 font-semibold text-[var(--vita-on-brand)]"
                                  >
                                    Registrar pagamento
                                  </button>
                                ) : null}
                              </div>
                            </div>

                            {payingStatementId === st.id ? (
                              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--vita-border)] pt-3">
                                <select
                                  aria-label="Conta pagadora"
                                  value={payAccountId || data.accounts[0]?.id || ""}
                                  onChange={(e) => setPayAccountId(e.target.value)}
                                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-surface)] px-2.5 py-1.5"
                                >
                                  {data.accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.name}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="Valor (R$)"
                                  value={payAmountInput}
                                  onChange={(e) => setPayAmountInput(e.target.value)}
                                  className="w-32 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-surface)] px-2.5 py-1.5 tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() => handlePayStatement(st.id)}
                                  className="rounded-xl bg-[var(--vita-positive)] px-3 py-1.5 font-semibold text-white"
                                >
                                  Confirmar pagamento
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPayingStatementId(null)}
                                  className="px-2 py-1 text-[var(--vita-text-secondary)]"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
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
