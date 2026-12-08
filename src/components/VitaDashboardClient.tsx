"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarClock, CreditCard, Landmark, PlusCircle, Sparkles } from "lucide-react";
import type { SerializedDashboard } from "@/lib/dashboard-types";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import { AppShell } from "./AppShell";
import { QuickEntrySheet } from "./QuickEntrySheet";
import { SafeToSpendHeroCard } from "./SafeToSpendHeroCard";

export function VitaDashboardClient({ initialData }: { initialData: SerializedDashboard }) {
  const router = useRouter();
  const [data, setData] = useState<SerializedDashboard>(initialData);
  const [quickOpen, setQuickOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch("/api/dashboard", { cache: "no-store" });
    if (res.ok) {
      setData((await res.json()) as SerializedDashboard);
    }
    router.refresh();
  }

  async function handleDemoAction(action: "load_demo" | "reset_empty") {
    setBusyAction(true);
    setActionError(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          confirmDestructiveReset: action === "reset_empty",
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(body.error ?? "Não foi possível executar esta ação.");
        return;
      }
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Erro ao processar ação.");
    } finally {
      setBusyAction(false);
    }
  }

  const isEmpty =
    data.accounts.length === 0 &&
    data.transactions.length === 0 &&
    data.creditCards.length === 0;

  return (
    <AppShell
      householdName={data.householdName}
      isDemoData={data.isDemoData}
      onQuickEntry={() => setQuickOpen(true)}
    >
      <div className="space-y-6">
        {/* Cabeçalho do painel */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Central Financeira
            </h1>
            <p className="text-sm text-[var(--vita-text-secondary)]">
              Controle claro do que entra, do que está comprometido e do que é seguro gastar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {data.onboarding.stage !== "completed" ? (
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--vita-brand)]/40 bg-[var(--vita-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--vita-brand)] hover:bg-[var(--vita-subtle)]"
              >
                <span>Continuar diagnóstico</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              className="hidden items-center gap-1.5 rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)] lg:inline-flex"
            >
              <PlusCircle className="h-4 w-4" />
              <span>Novo lançamento</span>
            </button>
          </div>
        </div>

        {/* Estado vazio didático (Seção 51) */}
        {actionError ? (
          <div
            role="alert"
            className="rounded-2xl border border-[var(--vita-risk)]/35 bg-[var(--vita-risk)]/10 px-4 py-2.5 text-xs font-medium text-[var(--vita-risk-text)]"
          >
            {actionError}
          </div>
        ) : null}

        {isEmpty ? (
          <section className="rounded-3xl border border-dashed border-[var(--vita-brand)]/45 bg-[var(--vita-surface)] p-6">
            <h2 className="font-display text-lg font-bold">
              Comece seu controle financeiro sem complicação
            </h2>
            <p className="mt-1.5 text-sm text-[var(--vita-text-secondary)]">
              Registre sua primeira conta e sua primeira receita para começarmos a construir seu planejamento financeiro com dados reais. Não inventamos valores nem preenchemos gráficos com estimativas fictícias.
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--vita-brand)] px-4 py-2.5 text-xs font-semibold text-[var(--vita-on-brand)]"
              >
                <span>Iniciar diagnóstico guiado</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/contas"
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-4 py-2.5 text-xs font-semibold"
              >
                <Landmark className="h-4 w-4" />
                <span>Cadastrar primeira conta</span>
              </Link>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleDemoAction("load_demo")}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--vita-subtle)] px-4 py-2.5 text-xs font-semibold text-[var(--vita-text-secondary)] hover:text-[var(--vita-text-primary)]"
              >
                <Sparkles className="h-4 w-4" />
                <span>Explorar cenário de demonstração</span>
              </button>
            </div>
          </section>
        ) : null}

        {data.isDemoData ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-[var(--vita-warning)]/45 bg-[var(--vita-warning)]/10 px-4 py-2.5 text-xs text-[var(--vita-warning-text)]">
            <span>
              <strong>Cenário de Demonstração ativo:</strong> os dados exibidos são fictícios apenas para avaliação do sistema.
            </span>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleDemoAction("reset_empty")}
              className="rounded-lg bg-[var(--vita-surface)] px-3 py-1 font-semibold text-[var(--vita-text-primary)] shadow-xs"
            >
              Limpar e usar dados reais
            </button>
          </div>
        ) : null}

        {/* Indicador Principal: SafeToSpend */}
        <SafeToSpendHeroCard safeToSpend={data.safeToSpend} />

        {/* Pulso de Inteligência (Ciclo C — progressivo, sem ofuscar o SafeToSpend) */}
        <section
          aria-label="Resumo de Inteligência Financeira"
          className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-bold">
                Pulso Stravix Intelligence
              </span>
              <span className="rounded-lg bg-[var(--vita-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--vita-projection-text)]">
                FHS:{" "}
                {data.intelligenceHighlight.fhsScore !== null
                  ? `${data.intelligenceHighlight.fhsScore}/100`
                  : "Indisponível"}{" "}
                ({data.intelligenceHighlight.fhsCoveragePercent}% cobertura)
              </span>
              <span className="rounded-lg bg-[var(--vita-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--vita-text-secondary)]">
                {data.intelligenceHighlight.stabilizationStageTitle}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Link
                href="/inteligencia?tab=copilot"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--vita-projection-text)] hover:underline"
              >
                <span>Perguntar ao Stravix Copilot</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/inteligencia"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--vita-brand)] hover:underline"
              >
                <span>Abrir Central de Inteligência</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {data.intelligenceHighlight.smartEmptyStateMessage ? (
            <p className="text-xs text-[var(--vita-text-secondary)]">
              {data.intelligenceHighlight.smartEmptyStateMessage}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
              <div className="rounded-2xl bg-[var(--vita-canvas)] p-3 border border-[var(--vita-border)]">
                <p className="font-semibold text-[var(--vita-text-secondary)]">
                  Economia potencial consolidada
                </p>
                <p className="mt-0.5 font-display text-base font-bold text-[var(--vita-positive-text)] tabular-nums">
                  {formatCentsStrBrl(data.intelligenceHighlight.consolidatedMonthlyPotentialCents)}/mês
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-canvas)] p-3 border border-[var(--vita-border)]">
                <p className="font-semibold text-[var(--vita-text-secondary)]">
                  {data.intelligenceHighlight.priorityMission
                    ? "Missão prioritária ativa"
                    : "Oportunidade prioritária"}
                </p>
                <p className="mt-0.5 font-semibold truncate">
                  {data.intelligenceHighlight.priorityMission?.title ??
                    data.intelligenceHighlight.priorityOpportunityTitle ??
                    "Base estável sem cortes sugeridos"}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-canvas)] p-3 border border-[var(--vita-border)]">
                <p className="font-semibold text-[var(--vita-text-secondary)]">Alerta / Segurança</p>
                <p
                  className={`mt-0.5 font-medium ${
                    data.intelligenceHighlight.riskAlert
                      ? "text-[var(--vita-risk-text)]"
                      : "text-[var(--vita-positive-text)]"
                  }`}
                >
                  {data.intelligenceHighlight.riskAlert ?? "Sem travas de risco críticas ativas."}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Resumo Operacional (Contas, Cartões, Próximos Vencimentos) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Contas */}
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <Landmark className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Contas</span>
              </h2>
              <Link href="/contas" className="text-xs font-semibold text-[var(--vita-brand)] hover:underline">
                Gerenciar
              </Link>
            </div>
            {data.accounts.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--vita-text-secondary)]">
                Nenhuma conta cadastrada ainda.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {data.accounts.slice(0, 4).map((acc) => (
                  <li key={acc.id} className="flex items-center justify-between text-sm">
                    <span className="truncate text-[var(--vita-text-secondary)]">{acc.name}</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        BigInt(acc.calculatedBalanceCents) < 0n
                          ? "text-[var(--vita-risk-text)]"
                          : "text-[var(--vita-text-primary)]"
                      }`}
                    >
                      {formatCentsStrBrl(acc.calculatedBalanceCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Cartões */}
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <CreditCard className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Cartões e faturas</span>
              </h2>
              <Link href="/cartoes" className="text-xs font-semibold text-[var(--vita-brand)] hover:underline">
                Ver faturas
              </Link>
            </div>
            {data.creditCards.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--vita-text-secondary)]">
                Nenhum cartão cadastrado ainda.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {data.creditCards.slice(0, 4).map((card) => (
                  <li key={card.id} className="text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{card.name}</span>
                      <span className="text-xs text-[var(--vita-text-secondary)] tabular-nums">
                        Disp: {formatCentsStrBrl(card.availableLimitCents)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--vita-text-secondary)] tabular-nums">
                      Utilizado: {formatCentsStrBrl(card.usedLimitCents)} de {formatCentsStrBrl(card.limitCents)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Próximos vencimentos */}
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <CalendarClock className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Próximos vencimentos</span>
              </h2>
              <Link href="/calendario" className="text-xs font-semibold text-[var(--vita-brand)] hover:underline">
                Calendário
              </Link>
            </div>
            {data.upcomingItems.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--vita-text-secondary)]">
                Nenhum vencimento pendente nos próximos 14 dias.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {data.upcomingItems.slice(0, 4).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.title}</p>
                      <p className={`text-xs ${item.isOverdue ? "text-[var(--vita-risk-text)]" : "text-[var(--vita-text-secondary)]"}`}>
                        {item.isOverdue ? "Vencida em " : "Vence em "}
                        {formatIsoDatePtBr(item.dueDate)}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {formatCentsStrBrl(item.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Próxima ação recomendada + integridade */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--vita-brand)]">
              Próxima ação prioritária
            </p>
            <p className="mt-1 text-sm font-medium">
              {isEmpty
                ? "Cadastre suas contas iniciais e sua renda prevista para ativar o SafeToSpend personalizado."
                : BigInt(data.safeToSpend.overdueObligationsCents) > 0n
                  ? "Regularize ou concilie as obrigações vencidas para liberar seu cálculo seguro de gastos."
                  : "Registre suas despesas do dia pelo botão + para manter a projeção sempre precisa."}
            </p>
          </div>
          <Link
            href="/movimentacoes"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--vita-subtle)] px-4 py-2 text-xs font-semibold hover:opacity-90"
          >
            <span>Ver movimentações e 3 visões</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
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
