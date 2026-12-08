"use client";

import { useCallback, useEffect, useState } from "react";
import { PaginatedItems } from "./PaginatedItems";
import {
  Bell,
  Bot,
  CalendarDays,
  Check,
  Download,
  EyeOff,
  FileText,
  History,
  ChevronDown,
  Lock,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import type {
  SerializedCopilotOverview,
  SerializedCopilotMessage,
  SerializedCopilotConversation,
  SerializedIntelligentMonthlyReport,
  SerializedNotificationsCenter,
  SerializedWeeklySummary,
} from "@/lib/copilot-types";

const GUIDED_SHORTCUTS = [
  "Como está o nosso saldo livre este mês?",
  "Qual nosso custo de vida mínimo e atual?",
  "Quais oportunidades reais de economia existem?",
  "Qual nossa previsão de fluxo para 90 dias?",
  "Podemos comprar uma geladeira de R$ 3.600 em 10x?",
  "Monte um plano para economizar R$ 500 por mês",
  "Compare este mês com o anterior",
];

const NATURE_META: Record<string, { label: string; cls: string }> = {
  confirmed_fact: {
    label: "Fato confirmado",
    cls: "bg-[var(--vita-positive)]/12 text-[var(--vita-positive-text)]",
  },
  estimate: {
    label: "Estimativa",
    cls: "bg-[var(--vita-warning)]/12 text-[var(--vita-warning-text)]",
  },
  projection: {
    label: "Projeção",
    cls: "bg-[var(--vita-projection)]/12 text-[var(--vita-projection-text)]",
  },
  recommendation: {
    label: "Recomendação",
    cls: "bg-[var(--vita-brand)]/12 text-[var(--vita-brand)]",
  },
  hypothesis: {
    label: "Hipótese",
    cls: "bg-[var(--vita-subtle)] text-[var(--vita-text-secondary)]",
  },
};

type CopilotInteraction = {
  id: string;
  conversationId: string;
  title: string;
  createdAt: string;
  messages: SerializedCopilotMessage[];
};

function groupInteractions(conversation: SerializedCopilotConversation): CopilotInteraction[] {
  const result: CopilotInteraction[] = [];
  for (const message of conversation.messages) {
    const previous = result.at(-1);
    if (message.role === "user" || !previous || previous.messages.some(m => m.role === "assistant")) {
      result.push({ id: message.id, conversationId: conversation.id, title: message.role === "user" ? message.content : conversation.title, createdAt: message.createdAt, messages: [message] });
    } else {
      previous.messages.push(message);
    }
  }
  return result;
}

function latestConversationId(overview: SerializedCopilotOverview) {
  return [...overview.conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id ?? null;
}

export function CopilotTabPanel({
  scope,
  onMutated,
}: {
  scope: "shared" | "personal";
  onMutated: () => Promise<void> | void;
}) {
  const [overview, setOverview] = useState<SerializedCopilotOverview | null>(null);
  const [question, setQuestion] = useState("");
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [openedInteractionId, setOpenedInteractionId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch(`/api/copilot?scope=${scope}`, { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as SerializedCopilotOverview;
      setOverview(body);
      setActiveConvId((prev) =>
        prev && body.conversations.some((c) => c.id === prev)
          ? prev
          : latestConversationId(body),
      );
    } catch {
      // Silencioso offline
    }
  }, [scope]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/copilot?scope=${scope}`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<SerializedCopilotOverview>) : null))
      .then((body) => {
        if (!cancelled && body) {
          setOverview(body);
          setActiveConvId((prev) =>
            prev && body.conversations.some((c) => c.id === prev)
              ? prev
              : latestConversationId(body),
          );
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [scope]);

  async function handleAsk(customQuestion?: string) {
    const q = (customQuestion ?? question).trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ask",
          scope,
          question: q,
          conversationId: activeConvId,
        }),
      });
      const body = (await res.json()) as {
        error?: string;
        conversation?: { id: string };
      };
      if (!res.ok) throw new Error(body.error ?? "Erro ao consultar Stravix Copilot.");
      if (!customQuestion) setQuestion("");
      setHistoryOpen(false);
      setOpenedInteractionId(null);
      if (body.conversation?.id) setActiveConvId(body.conversation.id);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao consultar o Copiloto.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDraftAction(draftId: string, action: "apply_draft" | "reject_draft") {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, draftId }),
      });
      const body = (await res.json()) as { error?: string; alreadyApplied?: boolean };
      if (!res.ok) throw new Error(body.error ?? "Não foi possível processar a proposta.");
      setFeedback(
        action === "apply_draft"
          ? body.alreadyApplied
            ? "Proposta já havia sido aplicada anteriormente."
            : "Proposta assistida aplicada ao planejamento com segurança."
          : "Proposta descartada sem alterar seu plano.",
      );
      await loadOverview();
      await onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar proposta.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConversationAction(
    conversationId: string,
    payload: Record<string, unknown>,
    msg: string,
  ) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, ...payload }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? "Falha ao atualizar conversa.");
      }
      setFeedback(msg);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro na conversa.");
    } finally {
      setBusy(false);
    }
  }

  const activeConv =
    overview?.conversations.find((c) => c.id === activeConvId) ??
    overview?.conversations.find(c => c.id === latestConversationId(overview)) ??
    null;
  const currentInteraction = activeConv ? groupInteractions(activeConv).at(-1) : undefined;
  const archivedInteractions = (overview?.conversations ?? []).flatMap(groupInteractions)
    .filter(item => item.id !== currentInteraction?.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  function renderMessage(msg: SerializedCopilotMessage) {
    return (
      <div
                key={msg.id}
                className={`rounded-2xl border p-4 space-y-2 ${
                  msg.role === "user"
                    ? "border-[var(--vita-brand)]/30 bg-[var(--vita-brand)]/5"
                    : "border-[var(--vita-border)] bg-[var(--vita-canvas)]"
                }`}
              >
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--vita-text-secondary)]">
                  {msg.role === "user" ? "Você" : "Stravix Copilot"}
                </p>
                <p className="whitespace-pre-line break-words text-sm leading-relaxed">{msg.content}</p>

                {msg.facts && msg.facts.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                    {msg.facts.map((fact) => {
                      const meta = NATURE_META[fact.nature] ?? NATURE_META.hypothesis!;
                      return (
                        <div
                          key={fact.factId}
                          className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}>
                              {meta.label}
                            </span>
                            <span className="text-[10px] text-[var(--vita-text-secondary)]">
                              {fact.sourceModule}
                            </span>
                          </div>
                          <p className="font-medium text-[var(--vita-text-secondary)]">{fact.label}</p>
                          <p className="font-display text-sm font-bold tabular-nums">{fact.valueText}</p>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="copilot-panel">
      {/* Cabeçalho e status de privacidade/cota */}
      <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-[var(--vita-brand)]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold">
              Stravix Copilot ({scope === "shared" ? "Espaço Compartilhado" : "Espaço Pessoal"})
            </h2>
          </div>
          {overview ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--vita-subtle)] px-3 py-1 text-xs font-semibold text-[var(--vita-text-secondary)]">
              <Lock className="h-3.5 w-3.5 text-[var(--vita-positive-text)]" aria-hidden="true" />
              <span>{overview.modeLabel}</span>
            </span>
          ) : null}
        </div>

        {overview ? (
          <div className="flex flex-wrap gap-3 text-xs text-[var(--vita-text-secondary)]">
            <span>
              Consentimento individual:{" "}
              <strong>{overview.aiConsentEnabled ? "Habilitado" : "Desligado (padrão seguro)"}</strong>
            </span>
            <span>·</span>
            <span>
              Cota mensal: {overview.quota.usedCallsThisMonth}/{overview.quota.monthlyCallLimit} chamadas
            </span>
            <span>·</span>
            <span>Provedor ativo: {overview.activeProviderId}</span>
          </div>
        ) : null}

        {feedback ? (
          <p className="rounded-xl bg-[var(--vita-positive)]/10 px-3 py-2 text-xs font-semibold text-[var(--vita-positive-text)]">
            {feedback}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl bg-[var(--vita-risk)]/10 px-3 py-2 text-xs font-semibold text-[var(--vita-risk-text)]">
            {error}
          </p>
        ) : null}

        {/* Atalhos guiados */}
        <div className="flex flex-wrap gap-2">
          {GUIDED_SHORTCUTS.map((shortcut) => (
            <button
              key={shortcut}
              type="button"
              disabled={busy}
              onClick={() => handleAsk(shortcut)}
              className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-left text-xs font-medium text-[var(--vita-text-primary)] hover:border-[var(--vita-brand)] disabled:opacity-50"
            >
              {shortcut}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
          className="flex flex-wrap gap-2 pt-1"
        >
          <input
            aria-label="Pergunta ao Stravix Copilot"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ex.: Quanto posso gastar este mês ou vale parcelar em 6x?"
            className="min-w-0 flex-1 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !question.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Perguntar ao Copiloto</span>
          </button>
        </form>
      </section>

      {/* Conversa ativa e fatos estruturados */}
      {activeConv ? (
        <section data-testid="copilot-current" className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold">Interação atual</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleConversationAction(
                    activeConv.id,
                    { action: "toggle_memory", memoryEnabled: !activeConv.memoryEnabled },
                    activeConv.memoryEnabled
                      ? "Memória desta conversa pausada."
                      : "Memória desta conversa reativada.",
                  )
                }
                className="rounded-lg border border-[var(--vita-border)] px-2.5 py-1 text-xs font-semibold"
              >
                Memória: {activeConv.memoryEnabled ? "Ativa" : "Desligada"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleConversationAction(
                    activeConv.id,
                    { action: "delete_conversation" },
                    "Conversa removida.",
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--vita-border)] px-2.5 py-1 text-xs font-semibold text-[var(--vita-risk-text)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpar conversa</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {currentInteraction ? currentInteraction.messages.map(renderMessage) : <p className="text-xs text-[var(--vita-text-secondary)]">Envie uma pergunta para começar.</p>}

          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-dashed border-[var(--vita-border)] bg-[var(--vita-surface)] p-6 text-center text-xs text-[var(--vita-text-secondary)]">
          Envie uma pergunta ou escolha um atalho acima para consultar seus números reais sem risco ao ledger.
        </section>
      )}

      {/* Propostas assistidas (DraftAction — nunca aplicadas automaticamente) */}
      {overview && overview.draftActions.length > 0 ? (
        <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold">
            <Sparkles className="h-4 w-4 text-[var(--vita-brand)]" aria-hidden="true" />
            <span>Planos e Propostas Assistidas (Exigem Confirmação Explícita)</span>
          </h3>
          <div className="space-y-3">
            <PaginatedItems items={overview.draftActions} label="propostas"  renderItem={(draft) => (
              <article
                key={draft.id}
                data-testid={`draft-card-${draft.status}`}
                className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-display text-sm font-bold">{draft.title}</p>
                  <span className="rounded-lg bg-[var(--vita-subtle)] px-2.5 py-0.5 text-xs font-semibold">
                    Status: {draft.status}
                  </span>
                </div>
                <p className="text-xs text-[var(--vita-text-secondary)]">{draft.justification}</p>
                <p className="text-xs font-semibold text-[var(--vita-positive-text)] tabular-nums">
                  Impacto estimado: {formatCentsStrBrl(draft.estimatedImpactCents)}/mês
                </p>
                {draft.status === "pending" ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDraftAction(draft.id, "apply_draft")}
                      className="inline-flex items-center gap-1 rounded-xl bg-[var(--vita-brand)] px-3 py-1.5 text-xs font-semibold text-[var(--vita-on-brand)]"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Aplicar proposta</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDraftAction(draft.id, "reject_draft")}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--vita-border)] px-3 py-1.5 text-xs font-semibold text-[var(--vita-risk-text)]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Descartar</span>
                    </button>
                  </div>
                ) : null}
              </article>
            )} />
          </div>
        </section>
      ) : null}

      {archivedInteractions.length > 0 && (
        <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4">
          <button type="button" aria-expanded={historyOpen} aria-controls="copilot-history-list"
            onClick={() => { setHistoryOpen(!historyOpen); setOpenedInteractionId(null); }}
            className="flex w-full items-center justify-between gap-3 text-left">
            <span className="flex min-w-0 items-center gap-2">
              <History className="h-5 w-5 shrink-0 text-[var(--vita-brand)]" aria-hidden="true" />
              <span><span className="block font-display text-sm font-bold">Histórico de consultas ({archivedInteractions.length})</span>
                <span className="block text-xs text-[var(--vita-text-secondary)]">Perguntas anteriores arquivadas automaticamente</span></span>
            </span>
            <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${historyOpen ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
          <div id="copilot-history-list" hidden={!historyOpen} className="mt-4 space-y-2">
            {historyOpen && <PaginatedItems items={archivedInteractions} label="consultas" defaultSize={6}
              getSearchText={item => [item.title, ...item.messages.map(m => m.content), new Date(item.createdAt).toLocaleDateString("pt-BR")].join(" ")}
              renderItem={item => (
                <article className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)]">
                  <button type="button" aria-expanded={openedInteractionId === item.id} aria-controls={`copilot-history-${item.id}`}
                    onClick={() => setOpenedInteractionId(openedInteractionId === item.id ? null : item.id)}
                    className="flex w-full items-center justify-between gap-3 p-3 text-left">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold break-words">{item.title}</span>
                      <span className="mt-1 block text-xs text-[var(--vita-text-secondary)]">{new Date(item.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}</span>
                    </span>
                    <ChevronDown className={`h-4 w-4 shrink-0 ${openedInteractionId === item.id ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                  <div id={`copilot-history-${item.id}`} hidden={openedInteractionId !== item.id} className="space-y-2 p-3 pt-0">
                    {openedInteractionId === item.id && item.messages.map(renderMessage)}
                  </div>
                </article>
              )} />}
          </div>
        </section>
      )}
    </div>
  );
}

export function SummaryAndNotificationsPanel({ scope }: { scope: "shared" | "personal" }) {
  const [weekly, setWeekly] = useState<SerializedWeeklySummary | null>(null);
  const [monthly, setMonthly] = useState<SerializedIntelligentMonthlyReport | null>(null);
  const [notifications, setNotifications] = useState<SerializedNotificationsCenter | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [wRes, mRes, nRes] = await Promise.all([
        fetch(`/api/reports?type=weekly&scope=${scope}`, { cache: "no-store" }),
        fetch(`/api/reports?type=monthly&scope=${scope}`, { cache: "no-store" }),
        fetch(`/api/notifications?scope=${scope}`, { cache: "no-store" }),
      ]);
      if (wRes.ok) setWeekly((await wRes.json()) as SerializedWeeklySummary);
      if (mRes.ok) setMonthly((await mRes.json()) as SerializedIntelligentMonthlyReport);
      if (nRes.ok) setNotifications((await nRes.json()) as SerializedNotificationsCenter);
    } catch {
      // Offline
    }
  }, [scope]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/reports?type=weekly&scope=${scope}`, { cache: "no-store" }),
      fetch(`/api/reports?type=monthly&scope=${scope}`, { cache: "no-store" }),
      fetch(`/api/notifications?scope=${scope}`, { cache: "no-store" }),
    ])
      .then(async ([wRes, mRes, nRes]) => {
        if (cancelled) return;
        if (wRes.ok) setWeekly((await wRes.json()) as SerializedWeeklySummary);
        if (mRes.ok) setMonthly((await mRes.json()) as SerializedIntelligentMonthlyReport);
        if (nRes.ok) setNotifications((await nRes.json()) as SerializedNotificationsCenter);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [scope]);

  async function toggleLockMask() {
    if (!notifications) return;
    setBusy(true);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_preferences",
          hideAmountsOnLockScreen: !notifications.preferences.hideAmountsOnLockScreen,
        }),
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function markRead(dedupKey: string) {
    setBusy(true);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_read", dedupKey }),
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="reports-notifications-panel">
      {/* Resumo Financeiro Semanal */}
      {weekly ? (
        <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-base font-bold">
              <CalendarDays className="h-4 w-4 text-[var(--vita-brand)]" aria-hidden="true" />
              <span>
                Resumo Financeiro Semanal ({formatIsoDatePtBr(weekly.weekStart)} a{" "}
                {formatIsoDatePtBr(weekly.weekEnd)})
              </span>
            </h2>
            <a
              href={`/api/reports?type=weekly&format=csv&scope=${scope}`}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--vita-border)] px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Exportar CSV semanal</span>
            </a>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3">
              <p className="text-[var(--vita-text-secondary)]">SafeToSpend Mensal</p>
              <p className="font-display text-base font-bold tabular-nums">
                {formatCentsStrBrl(weekly.safeToSpendMonthlyCents)}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3">
              <p className="text-[var(--vita-text-secondary)]">Entradas na semana</p>
              <p className="font-display text-base font-bold text-[var(--vita-positive-text)] tabular-nums">
                {formatCentsStrBrl(weekly.recentInflowsCents)}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3">
              <p className="text-[var(--vita-text-secondary)]">Saídas na semana</p>
              <p className="font-display text-base font-bold tabular-nums">
                {formatCentsStrBrl(weekly.recentOutflowsCents)}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3">
              <p className="text-[var(--vita-text-secondary)]">Vencimentos próximos (7d)</p>
              <p className="font-display text-base font-bold tabular-nums">
                {weekly.upcomingDueCount} ({formatCentsStrBrl(weekly.upcomingDueTotalCents)})
              </p>
            </div>
          </div>

          <p className="text-xs text-[var(--vita-text-secondary)]">
            {weekly.riskSummary} · Meta: {weekly.topGoalProgressNote}
          </p>
        </section>
      ) : null}

      {/* Central de Notificações */}
      {notifications ? (
        <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-base font-bold">
              <Bell className="h-4 w-4 text-[var(--vita-brand)]" aria-hidden="true" />
              <span>Central de Notificações ({notifications.unreadCount} não lidas)</span>
            </h2>
            <button
              type="button"
              disabled={busy}
              onClick={toggleLockMask}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--vita-border)] px-3 py-1.5 text-xs font-semibold"
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Tela bloqueada:{" "}
                {notifications.preferences.hideAmountsOnLockScreen ? "Valores ocultos" : "Valores visíveis"}
              </span>
            </button>
          </div>
          <p className="text-xs text-[var(--vita-text-secondary)]">
            Horário silencioso: {notifications.preferences.quietHoursStart}h às{" "}
            {notifications.preferences.quietHoursEnd}h · Escopo estrito:{" "}
            {scope === "shared" ? "somente compartilhado" : "somente pessoal"}
          </p>

          {notifications.items.length === 0 ? (
            <p className="text-xs text-[var(--vita-text-secondary)]">
              Nenhuma notificação pendente para este escopo no momento.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--vita-border)] text-xs">
              <PaginatedItems items={notifications.items} label="notificações" as="li" getSearchText={item => [item.title,item.bodyPreview,item.priority].join(" ")} renderItem={(item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {item.priority === "critical" || item.priority === "high" ? (
                        <ShieldAlert className="h-3.5 w-3.5 text-[var(--vita-warning-text)]" aria-hidden="true" />
                      ) : null}
                      <p className="font-semibold">{item.title}</p>
                      <span className="rounded bg-[var(--vita-subtle)] px-1.5 py-0.5 text-[10px]">
                        {item.priority}
                      </span>
                    </div>
                    <p className="text-[var(--vita-text-secondary)]">{item.bodyPreview}</p>
                  </div>
                  {!item.isRead ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => markRead(item.dedupKey)}
                      className="rounded-lg border border-[var(--vita-border)] px-2.5 py-1 font-semibold hover:bg-[var(--vita-subtle)]"
                    >
                      Marcar como lida
                    </button>
                  ) : (
                    <span className="text-[var(--vita-positive-text)] font-semibold">Lida</span>
                  )}
                </li>
              )} />
            </ul>
          )}
        </section>
      ) : null}

      {/* Relatório Mensal Inteligente */}
      {monthly ? (
        <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-base font-bold">
              <FileText className="h-4 w-4 text-[var(--vita-brand)]" aria-hidden="true" />
              <span>
                Relatório Mensal Inteligente ({String(monthly.cycleMonth).padStart(2, "0")}/
                {monthly.cycleYear})
              </span>
            </h2>
            <a
              href={`/api/reports?type=monthly&format=csv&scope=${scope}`}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--vita-border)] px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Exportar CSV mensal</span>
            </a>
          </div>
          <p className="text-xs font-semibold">{monthly.diagnosis}</p>
          <p className="text-xs text-[var(--vita-text-secondary)]">{monthly.historicalComparisonNote}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3">
              <p className="text-[var(--vita-text-secondary)]">Economia potencial vs observada</p>
              <p className="font-display text-sm font-bold tabular-nums">
                {formatCentsStrBrl(monthly.potentialSavingsMonthlyCents)} /{" "}
                {formatCentsStrBrl(monthly.observedSavingsCents)}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3">
              <p className="text-[var(--vita-text-secondary)]">Patrimônio líquido</p>
              <p className="font-display text-sm font-bold tabular-nums">
                {formatCentsStrBrl(monthly.netWorthCents)}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3">
              <p className="text-[var(--vita-text-secondary)]">Teto sugerido próximo ciclo</p>
              <p className="font-display text-sm font-bold tabular-nums">
                {formatCentsStrBrl(monthly.nextMonthSuggestedExpenseCeilingCents)}
              </p>
            </div>
          </div>
          <p className="text-xs text-[var(--vita-text-secondary)] italic">{monthly.causalityCaveat}</p>
        </section>
      ) : null}
    </div>
  );
}
