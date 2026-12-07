"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Landmark } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import { QuickEntrySheet } from "@/components/QuickEntrySheet";
import type { AccountKind, Visibility } from "@/domain/types";
import type { SerializedDashboard } from "@/lib/dashboard-types";
import { formatCentsStrBrl } from "@/lib/format";

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: "Conta corrente",
  digital: "Conta digital",
  wallet: "Carteira",
  cash: "Dinheiro físico",
  reserve: "Conta de reserva",
  other: "Outra",
};

export function ContasClient({ initialData }: { initialData: SerializedDashboard }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [quickOpen, setQuickOpen] = useState(false);

  const [name, setName] = useState("");
  const [accountKind, setAccountKind] = useState<AccountKind>("checking");
  const [initialBalanceInput, setInitialBalanceInput] = useState("0,00");
  const [visibility, setVisibility] = useState<Visibility>("shared");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [bankBalanceInput, setBankBalanceInput] = useState("");

  async function refresh() {
    const res = await fetch("/api/dashboard", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as SerializedDashboard);
    router.refresh();
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, accountKind, initialBalanceInput, visibility }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(payload.error ?? "Erro ao criar conta.");
      setName("");
      setInitialBalanceInput("0,00");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar conta.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReconcile(accountId: string) {
    const res = await fetch("/api/accounts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId, bankBalanceInput }),
    });
    if (res.ok) {
      setReconcilingId(null);
      setBankBalanceInput("");
      await refresh();
    }
  }

  return (
    <AppShell
      householdName={data.householdName}
      isDemoData={data.isDemoData}
      onQuickEntry={() => setQuickOpen(true)}
    >
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Contas e Conciliação</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Saldos iniciais não são receitas. Acompanhe o saldo calculado no ledger vs o saldo conciliado do banco.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Formulário nova conta */}
          <form
            onSubmit={handleCreateAccount}
            className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4 lg:col-span-1"
          >
            <h2 className="font-display text-base font-bold">Adicionar conta</h2>
            <div>
              <label htmlFor="acc-name" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Nome da conta
              </label>
              <input
                id="acc-name"
                type="text"
                required
                placeholder="Ex: Nubank Conjunto"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="acc-kind" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Tipo
              </label>
              <select
                id="acc-kind"
                value={accountKind}
                onChange={(e) => setAccountKind(e.target.value as AccountKind)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                {Object.entries(ACCOUNT_KIND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="acc-bal" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Saldo inicial (R$)
              </label>
              <input
                id="acc-bal"
                type="text"
                inputMode="decimal"
                value={initialBalanceInput}
                onChange={(e) => setInitialBalanceInput(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="acc-vis" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Visibilidade familiar
              </label>
              <select
                id="acc-vis"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as Visibility)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="shared">Compartilhado (Família)</option>
                <option value="private">Pessoal (Somente eu)</option>
              </select>
            </div>

            {error ? <p className="text-xs text-[var(--vita-risk-text)]">{error}</p> : null}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
            >
              {submitting ? "Salvando..." : "Criar conta"}
            </button>
          </form>

          {/* Lista de contas */}
          <div className="space-y-3 lg:col-span-2">
            {data.accounts.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[var(--vita-border)] bg-[var(--vita-surface)] p-6 text-sm text-[var(--vita-text-secondary)]">
                Nenhuma conta cadastrada ainda. Crie sua primeira conta ao lado para começar.
              </div>
            ) : (
              data.accounts.map((acc) => {
                const diff = BigInt(acc.reconciliationDiffCents);
                return (
                  <div
                    key={acc.id}
                    className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Landmark className="h-4 w-4 text-[var(--vita-brand)]" />
                          <h3 className="font-display text-base font-bold">{acc.name}</h3>
                          <DataNatureBadge nature={diff === 0n ? "realized" : "unreconciled"} />
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--vita-text-secondary)]">
                          {ACCOUNT_KIND_LABELS[acc.accountKind]} ·{" "}
                          {acc.visibility === "private" ? "Pessoal" : "Compartilhada"}
                          {acc.isProtected ? " · Protegida (excluída de gastos livres)" : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-[var(--vita-text-secondary)]">Saldo calculado</p>
                        <p
                          className={`font-display text-xl font-bold tabular-nums ${
                            BigInt(acc.calculatedBalanceCents) < 0n ? "text-[var(--vita-risk-text)]" : ""
                          }`}
                        >
                          {formatCentsStrBrl(acc.calculatedBalanceCents)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--vita-border)] pt-3 text-xs">
                      <div className="flex flex-wrap gap-4 text-[var(--vita-text-secondary)]">
                        <span>
                          Conciliado:{" "}
                          <strong className="tabular-nums text-[var(--vita-text-primary)]">
                            {formatCentsStrBrl(acc.reconciledBalanceCents)}
                          </strong>
                        </span>
                        <span>
                          Diferença:{" "}
                          <strong className="tabular-nums text-[var(--vita-text-primary)]">
                            {formatCentsStrBrl(acc.reconciliationDiffCents)}
                          </strong>
                        </span>
                      </div>

                      {reconcilingId === acc.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Saldo do banco"
                            value={bankBalanceInput}
                            onChange={(e) => setBankBalanceInput(e.target.value)}
                            className="w-32 rounded-lg border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-1 text-xs tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => handleReconcile(acc.id)}
                            className="rounded-lg bg-[var(--vita-brand)] px-3 py-1 font-semibold text-[var(--vita-on-brand)]"
                          >
                            Salvar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setReconcilingId(acc.id);
                            setBankBalanceInput("");
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-[var(--vita-brand)] hover:underline"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Informar saldo do banco</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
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
