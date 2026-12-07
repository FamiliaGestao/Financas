"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { SerializedDashboard } from "@/lib/dashboard-types";
import type { TransactionKind, Visibility } from "@/domain/types";

interface QuickEntrySheetProps {
  open: boolean;
  onClose: () => void;
  dashboard: SerializedDashboard;
  onSuccess: () => void;
}

const LAST_ACCOUNT_KEY = "vita_last_account_id";
const LAST_CARD_KEY = "vita_last_card_id";

function readStorage(key: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function QuickEntrySheet({ open, onClose, dashboard, onSuccess }: QuickEntrySheetProps) {
  const [entryType, setEntryType] = useState<"expense" | "income" | "card_purchase" | "transfer">("expense");
  const [amountInput, setAmountInput] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("cat-supermercado");
  const [selectedAccountId, setSelectedAccountId] = useState(() => readStorage(LAST_ACCOUNT_KEY));
  const [selectedDestinationAccountId, setSelectedDestinationAccountId] = useState("");
  const [selectedCreditCardId, setSelectedCreditCardId] = useState(() => readStorage(LAST_CARD_KEY));
  const [installmentCount, setInstallmentCount] = useState(1);
  const [purchaseDate, setPurchaseDate] = useState(dashboard.today);
  const [status, setStatus] = useState<"posted" | "planned">("posted");
  const [visibility, setVisibility] = useState<Visibility>("shared");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accountId = dashboard.accounts.some((a) => a.id === selectedAccountId)
    ? selectedAccountId
    : (dashboard.accounts[0]?.id ?? "");

  const destinationAccountId =
    selectedDestinationAccountId && selectedDestinationAccountId !== accountId
      ? selectedDestinationAccountId
      : (dashboard.accounts.find((a) => a.id !== accountId)?.id ?? "");

  const creditCardId = dashboard.creditCards.some((c) => c.id === selectedCreditCardId)
    ? selectedCreditCardId
    : (dashboard.creditCards[0]?.id ?? "");

  if (!open) return null;

  const filteredCategories = dashboard.categories.filter((c) =>
    entryType === "income" ? c.kind === "income" : c.kind === "expense",
  );
  const quickCategories = filteredCategories.slice(0, 6);

  async function handleDescriptionBlur() {
    if (!description.trim() || entryType === "transfer") return;
    try {
      const res = await fetch(`/api/dashboard?suggestCategoryFor=${encodeURIComponent(description)}`);
      if (res.ok) {
        const data = (await res.json()) as { categoryId: string | null };
        if (data.categoryId) setCategoryId(data.categoryId);
      }
    } catch {
      // mantém seleção atual
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const kind: TransactionKind = entryType;
      if (kind !== "card_purchase" && !accountId) {
        throw new Error("Cadastre ou selecione uma conta antes de lançar.");
      }
      if (kind === "card_purchase" && !creditCardId) {
        throw new Error("Cadastre ou selecione um cartão de crédito.");
      }
      if (kind === "transfer" && (!destinationAccountId || destinationAccountId === accountId)) {
        throw new Error("Escolha uma conta de destino diferente da origem.");
      }

      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: `ui-${crypto.randomUUID()}`,
          kind,
          status: kind === "card_purchase" || kind === "transfer" ? "posted" : status,
          description: description.trim() || (kind === "transfer" ? "Transferência entre contas" : "Lançamento rápido"),
          amountInput,
          purchaseDate,
          accountId: kind === "card_purchase" ? undefined : accountId,
          destinationAccountId: kind === "transfer" ? destinationAccountId : undefined,
          creditCardId: kind === "card_purchase" ? creditCardId : undefined,
          categoryId: kind === "transfer" ? undefined : categoryId,
          installmentCount: kind === "card_purchase" ? installmentCount : 1,
          visibility,
        }),
      });

      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(payload.error ?? "Erro ao salvar lançamento.");
      }

      try {
        if (accountId) window.localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
        if (creditCardId) window.localStorage.setItem(LAST_CARD_KEY, creditCardId);
      } catch {
        // ignora
      }

      setAmountInput("");
      setDescription("");
      setInstallmentCount(1);
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao lançar.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-entry-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 shadow-xl sm:rounded-3xl sm:p-6">
        <div className="flex items-center justify-between">
          <h2 id="quick-entry-title" className="font-display text-lg font-bold">
            Lançamento rápido
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar lançamento rápido"
            className="rounded-xl p-2 text-[var(--vita-text-secondary)] hover:bg-[var(--vita-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tipo de operação */}
        <div className="mt-4 grid grid-cols-4 gap-1.5 rounded-2xl bg-[var(--vita-subtle)] p-1">
          {[
            { id: "expense", label: "Despesa" },
            { id: "card_purchase", label: "Cartão" },
            { id: "income", label: "Receita" },
            { id: "transfer", label: "Transf." },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                const next = tab.id as typeof entryType;
                setEntryType(next);
                if (next === "income") setCategoryId("cat-salario");
                if (next === "expense" || next === "card_purchase") setCategoryId("cat-supermercado");
              }}
              className={`rounded-xl py-2 text-xs font-semibold transition ${
                entryType === tab.id
                  ? "bg-[var(--vita-surface)] text-[var(--vita-text-primary)] shadow-xs"
                  : "text-[var(--vita-text-secondary)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Valor */}
          <div>
            <label htmlFor="qe-amount" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
              Valor (R$)
            </label>
            <input
              id="qe-amount"
              type="text"
              inputMode="decimal"
              required
              autoFocus
              placeholder="0,00"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="mt-1 w-full rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-4 py-3 font-display text-2xl font-bold tabular-nums outline-none focus:border-[var(--vita-brand)]"
            />
          </div>

          {/* Descrição */}
          <div>
            <label htmlFor="qe-desc" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
              Descrição / Estabelecimento
            </label>
            <input
              id="qe-desc"
              type="text"
              required
              placeholder={entryType === "income" ? "Ex: Salário mensal" : "Ex: Supermercado"}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={handleDescriptionBlur}
              className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--vita-brand)]"
            />
          </div>

          {/* Categorias rápidas */}
          {entryType !== "transfer" ? (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-[var(--vita-text-secondary)]">Categoria</p>
              <div className="flex flex-wrap gap-1.5">
                {quickCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      categoryId === cat.id
                        ? "border-[var(--vita-brand)] bg-[var(--vita-brand)] text-[var(--vita-on-brand)]"
                        : "border-[var(--vita-border)] bg-[var(--vita-canvas)] text-[var(--vita-text-secondary)]"
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
              <select
                aria-label="Todas as categorias"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-2 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {/* Conta / Cartão */}
          {entryType === "card_purchase" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="qe-card" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                  Cartão
                </label>
                <select
                  id="qe-card"
                  value={creditCardId}
                  onChange={(e) => setSelectedCreditCardId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                >
                  {dashboard.creditCards.length === 0 ? (
                    <option value="">Nenhum cartão cadastrado</option>
                  ) : (
                    dashboard.creditCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label htmlFor="qe-inst" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                  Parcelas
                </label>
                <input
                  id="qe-inst"
                  type="number"
                  min={1}
                  max={48}
                  value={installmentCount}
                  onChange={(e) => setInstallmentCount(Math.max(1, Number(e.target.value) || 1))}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="qe-account" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                  {entryType === "transfer" ? "Conta de origem" : "Conta"}
                </label>
                <select
                  id="qe-account"
                  value={accountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                >
                  {dashboard.accounts.length === 0 ? (
                    <option value="">Nenhuma conta cadastrada</option>
                  ) : (
                    dashboard.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {entryType === "transfer" ? (
                <div>
                  <label htmlFor="qe-dest" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                    Conta de destino
                  </label>
                  <select
                    id="qe-dest"
                    value={destinationAccountId}
                    onChange={(e) => setSelectedDestinationAccountId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                  >
                    <option value="">Selecione...</option>
                    {dashboard.accounts
                      .filter((a) => a.id !== accountId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label htmlFor="qe-status" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                    Situação
                  </label>
                  <select
                    id="qe-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as "posted" | "planned")}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                  >
                    <option value="posted">Realizado (liquidado)</option>
                    <option value="planned">Previsto (a pagar/receber)</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Data e Visibilidade */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="qe-date" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Data
              </label>
              <input
                id="qe-date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="qe-vis" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Visibilidade
              </label>
              <select
                id="qe-vis"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as Visibility)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="shared">Compartilhado (Família)</option>
                <option value="private">Pessoal (Somente eu)</option>
              </select>
            </div>
          </div>

          {error ? (
            <p role="alert" className="rounded-xl bg-[var(--vita-risk)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-risk-text)]">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-2xl bg-[var(--vita-brand)] py-3.5 text-sm font-semibold text-[var(--vita-on-brand)] transition hover:opacity-95 disabled:opacity-50"
          >
            {submitting ? "Salvando no ledger..." : "Confirmar lançamento"}
          </button>
        </form>
      </div>
    </div>
  );
}
