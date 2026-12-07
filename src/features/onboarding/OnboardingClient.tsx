"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { QuickEntrySheet } from "@/components/QuickEntrySheet";
import type { DataStatus, IncomeClassification, IncomePredictability } from "@/domain/types";
import type { SerializedDashboard } from "@/lib/dashboard-types";
import { formatCentsStrBrl } from "@/lib/format";

export function OnboardingClient({ initialData }: { initialData: SerializedDashboard }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [quickOpen, setQuickOpen] = useState(false);

  const [householdName, setHouseholdName] = useState(data.householdName);
  const [incomeName, setIncomeName] = useState("Salário");
  const [classification, setClassification] = useState<IncomeClassification>("fixed");
  const [predictability, setPredictability] = useState<IncomePredictability>("high");
  const [expectedDay, setExpectedDay] = useState("5");
  const [incomeAmount, setIncomeAmount] = useState("");
  const [incomeStatus, setIncomeStatus] = useState<DataStatus>("confirmed");

  const [essentialEstimate, setEssentialEstimate] = useState("");
  const [essentialStatus, setEssentialStatus] = useState<DataStatus>(data.onboarding.essentialDataStatus);
  const [hasConfirmedNoDebts, setHasConfirmedNoDebts] = useState(data.onboarding.hasConfirmedNoDebts);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch("/api/dashboard", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as SerializedDashboard);
    router.refresh();
  }

  async function handleSaveIncome(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_income_source",
        incomeSource: {
          name: incomeName,
          classification,
          predictability,
          expectedDay: expectedDay ? Number(expectedDay) : null,
          defaultAmountInput: incomeAmount || undefined,
          dataStatus: incomeStatus,
        },
      }),
    });
    if (res.ok) {
      setIncomeAmount("");
      setFeedback("Fonte de renda registrada no diagnóstico.");
      await refresh();
    }
  }

  async function handleSaveStage(stage: SerializedDashboard["onboarding"]["stage"]) {
    setFeedback(null);
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_step",
        householdName,
        stage,
        essentialMonthlyEstimateInput:
          essentialStatus === "unknown" || essentialStatus === "not_applicable"
            ? null
            : essentialEstimate || null,
        essentialDataStatus: essentialStatus,
        hasConfirmedNoDebts,
      }),
    });
    if (res.ok) {
      setFeedback("Diagnóstico atualizado. Você pode completar ou revisar qualquer etapa depois.");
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
          <h1 className="font-display text-2xl font-bold">Diagnóstico &amp; Onboarding Progressivo</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Informe o que já sabe hoje. Você pode marcar qualquer campo como desconhecido ou informar depois — o sistema nunca inventa valores.
          </p>
        </div>

        {feedback ? (
          <p className="rounded-2xl bg-[var(--vita-positive)]/10 px-4 py-3 text-xs font-semibold text-[var(--vita-positive-text)]">
            {feedback}
          </p>
        ) : null}

        {/* Etapa 1: Família e essência */}
        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
          <h2 className="font-display text-base font-bold">1. Identidade familiar e necessidades essenciais</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ob-hh" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Nome da família / espaço
              </label>
              <input
                id="ob-hh"
                type="text"
                value={householdName}
                onChange={(e) => setHouseholdName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="ob-ess-status" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Status dos gastos essenciais mensais
              </label>
              <select
                id="ob-ess-status"
                value={essentialStatus}
                onChange={(e) => setEssentialStatus(e.target.value as DataStatus)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="unknown">Informar depois / Desconhecido</option>
                <option value="estimated">Valor estimado</option>
                <option value="confirmed">Valor confirmado</option>
                <option value="not_applicable">Não aplicável (zero confirmado)</option>
              </select>
            </div>
          </div>

          {essentialStatus === "confirmed" || essentialStatus === "estimated" ? (
            <div>
              <label htmlFor="ob-ess-val" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Custo mensal essencial (R$)
              </label>
              <input
                id="ob-ess-val"
                type="text"
                inputMode="decimal"
                placeholder="Ex: 3500,00"
                value={essentialEstimate}
                onChange={(e) => setEssentialEstimate(e.target.value)}
                className="mt-1 w-full max-w-xs rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
              />
            </div>
          ) : null}

          <label className="flex items-center gap-2 text-xs text-[var(--vita-text-secondary)]">
            <input
              type="checkbox"
              checked={hasConfirmedNoDebts}
              onChange={(e) => setHasConfirmedNoDebts(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--vita-border)]"
            />
            <span>Confirmamos que não possuímos dívidas pendentes no momento (diferente de não informado)</span>
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleSaveStage("income")}
              className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
            >
              Salvar e avançar
            </button>
            <button
              type="button"
              onClick={() => handleSaveStage("completed")}
              className="rounded-xl bg-[var(--vita-subtle)] px-4 py-2 text-xs font-semibold"
            >
              Concluir diagnóstico agora
            </button>
          </div>
        </section>

        {/* Etapa 2: Fontes de renda */}
        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
          <h2 className="font-display text-base font-bold">2. Fontes de renda</h2>
          <form onSubmit={handleSaveIncome} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="inc-name" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Descrição
              </label>
              <input
                id="inc-name"
                type="text"
                required
                value={incomeName}
                onChange={(e) => setIncomeName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="inc-class" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Classificação
              </label>
              <select
                id="inc-class"
                value={classification}
                onChange={(e) => setClassification(e.target.value as IncomeClassification)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="fixed">Fixa</option>
                <option value="variable">Variável</option>
                <option value="extraordinary">Extraordinária</option>
              </select>
            </div>
            <div>
              <label htmlFor="inc-pred" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Previsibilidade
              </label>
              <select
                id="inc-pred"
                value={predictability}
                onChange={(e) => setPredictability(e.target.value as IncomePredictability)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="high">Alta</option>
                <option value="medium">Média</option>
                <option value="low">Baixa</option>
              </select>
            </div>
            <div>
              <label htmlFor="inc-day" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Dia previsto
              </label>
              <input
                id="inc-day"
                type="number"
                min={1}
                max={31}
                value={expectedDay}
                onChange={(e) => setExpectedDay(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="inc-val" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Valor previsto (R$)
              </label>
              <input
                id="inc-val"
                type="text"
                inputMode="decimal"
                placeholder="Opcional"
                value={incomeAmount}
                onChange={(e) => setIncomeAmount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="inc-status" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Natureza do dado
              </label>
              <select
                id="inc-status"
                value={incomeStatus}
                onChange={(e) => setIncomeStatus(e.target.value as DataStatus)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="confirmed">Confirmado</option>
                <option value="estimated">Estimado</option>
                <option value="unknown">Desconhecido</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
              >
                Adicionar fonte de renda
              </button>
            </div>
          </form>

          {data.incomeSources.length > 0 ? (
            <ul className="space-y-2 border-t border-[var(--vita-border)] pt-3 text-xs">
              {data.incomeSources.map((src) => (
                <li key={src.id} className="flex items-center justify-between">
                  <span>
                    <strong>{src.name}</strong> ({src.classification}, dia {src.expectedDay ?? "—"})
                  </span>
                  <span className="font-semibold tabular-nums">
                    {src.defaultAmountCents ? formatCentsStrBrl(src.defaultAmountCents) : "Valor a informar"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        {/* Primeiro Plano de Estabilização Financeira */}
        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
          <h2 className="font-display text-base font-bold">3. Primeiro Plano de Estabilização Financeira (Estágio 1 — Conhecimento)</h2>
          <ul className="mt-3 space-y-2 text-xs text-[var(--vita-text-secondary)]">
            <li className="flex items-center gap-2">
              <CheckCircle2 className={`h-4 w-4 ${data.accounts.length > 0 ? "text-[var(--vita-positive)]" : "opacity-40"}`} />
              <span>Contas cadastradas: {data.accounts.length}</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className={`h-4 w-4 ${data.incomeSources.length > 0 ? "text-[var(--vita-positive)]" : "opacity-40"}`} />
              <span>Fontes de renda mapeadas: {data.incomeSources.length}</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className={`h-4 w-4 ${data.transactions.length > 0 ? "text-[var(--vita-positive)]" : "opacity-40"}`} />
              <span>Movimentações registradas: {data.transactions.length}</span>
            </li>
          </ul>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href="/contas"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--vita-subtle)] px-3.5 py-2 text-xs font-semibold"
            >
              <span>Cadastrar contas</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/cartoes"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--vita-subtle)] px-3.5 py-2 text-xs font-semibold"
            >
              <span>Cadastrar cartões</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--vita-brand)] px-3.5 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
            >
              <span>Ir para o painel</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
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
