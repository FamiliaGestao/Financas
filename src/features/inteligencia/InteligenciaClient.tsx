"use client";

import { useState, type KeyboardEvent } from "react";
import { PaginatedItems } from "./PaginatedItems";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Shield,
  Sparkles,
  Trash2,
  TrendingUp,
  Wallet,
  Bell,
  Bot,
  ChartNoAxesCombined,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import type { SerializedIntelligenceOverview } from "@/lib/intelligence-types";
import {
  CopilotTabPanel,
  SummaryAndNotificationsPanel,
} from "./CopilotAndReportsPanel";

type IntelTab =
  | "overview"
  | "opportunities"
  | "patterns"
  | "action_plan"
  | "evolution"
  | "learned"
  | "copilot"
  | "reports";

const TABS = [
  { id: "overview", label: "Visão geral", short: "Visão geral", icon: Activity, detail: "Seu diagnóstico financeiro, riscos e próximos passos." },
  { id: "opportunities", label: "Oportunidades", short: "Economia", icon: Wallet, detail: "Oportunidades reais, recomendações e economia comprovada." },
  { id: "patterns", label: "Padrões de consumo", short: "Padrões", icon: ChartNoAxesCombined, detail: "Recorrências, mudanças de custo e comportamentos observados." },
  { id: "action_plan", label: "Plano de ação", short: "Missões", icon: ClipboardCheck, detail: "Ações práticas para transformar recomendações em resultados." },
  { id: "evolution", label: "Evolução financeira", short: "Evolução", icon: TrendingUp, detail: "Histórico de saúde financeira e qualidade das previsões." },
  { id: "learned", label: "O que o Stravix aprendeu", short: "Aprendizado", icon: Brain, detail: "Qualidade dos dados, memória e controle das preferências." },
  { id: "copilot", label: "Stravix Copilot", short: "Copiloto", icon: Bot, detail: "Perguntas, simulações e propostas com dados autorizados." },
  { id: "reports", label: "Resumo & Notificações", short: "Relatórios", icon: Bell, detail: "Resumo semanal, alertas e relatório mensal." },
] satisfies Array<{ id: IntelTab; label: string; short: string; icon: typeof Activity; detail: string }>;

const FHS_STATUS_LABEL: Record<"unavailable" | "preliminary" | "regular", string> = {
  unavailable: "Indisponível (<50% cobertura)",
  preliminary: "Preliminar (50–84% cobertura)",
  regular: "Regular (≥85% cobertura)",
};

const TIER_LABEL: Record<"critical" | "intermediate" | "strategic", string> = {
  critical: "Prioridade máxima",
  intermediate: "Prioridade intermediária",
  strategic: "Prioridade estratégica",
};

const SAVINGS_CLASS_LABEL: Record<string, string> = {
  potential: "Potencial",
  accepted: "Aceita",
  planned: "Planejada",
  observed: "Observada",
  validated_recurring: "Recorrente validada",
  unproven: "Não comprovada",
};

export function InteligenciaClient({
  initialData,
  initialTab = "overview",
}: {
  initialData: SerializedIntelligenceOverview;
  initialTab?: IntelTab;
}) {
  const router = useRouter();
  const [data, setData] = useState<SerializedIntelligenceOverview>(initialData);
  const [tab, setTab] = useState<IntelTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Memória explícita
  const [prefKey, setPrefKey] = useState("");
  const [prefValue, setPrefValue] = useState("");

  async function reloadScope(nextScope: "shared" | "personal", recompute = false) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/intelligence?scope=${nextScope}${recompute ? "&recompute=true" : ""}`,
        { cache: "no-store" },
      );
      const body = await res.json();
      if (!res.ok) throw new Error((body as { error?: string }).error ?? "Falha ao atualizar.");
      setData(body as SerializedIntelligenceOverview);
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao carregar inteligência.");
    } finally {
      setBusy(false);
    }
  }

  async function sendMutation(payload: Record<string, unknown>, successText: string) {
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch("/api/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error((body as { error?: string }).error ?? "Ação não autorizada ou inválida.");
      setFeedbackMsg(successText);
      await reloadScope(data.scope, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Falha ao processar solicitação.");
    } finally {
      setBusy(false);
    }
  }

  const currentTab = TABS.find(t => t.id === tab) ?? TABS[0]!;
  function selectTab(next: IntelTab) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "overview") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(window.history.state, "", url);
  }
  function handleTabKeys(event: KeyboardEvent<HTMLButtonElement>, id: IntelTab) {
    const index = TABS.findIndex(t => t.id === id);
    const next = event.key === "ArrowRight" ? (index + 1) % TABS.length : event.key === "ArrowLeft" ? (index + TABS.length - 1) % TABS.length : event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    const selected = TABS[next]!;
    selectTab(selected.id);
    document.getElementById(`intel-tab-${selected.id}`)?.focus();
  }
  const activeMissions = data.missions.filter((m) => m.status === "active");
  const isBaseEmpty = data.dataQuality.observationCount === 0;

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="intelligence-workspace space-y-4">
        {/* Cabeçalho + Alternador de Escopo */}
        <div className="intel-heading flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[.18em] text-[var(--vita-text-secondary)]">Stravix / Inteligência financeira</p>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Central Stravix Intelligence
            </h1>
            <p className="text-sm text-[var(--vita-text-secondary)]">
              Entenda suas finanças. Identifique oportunidades. Decida com clareza.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-1 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => reloadScope("shared")}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  data.scope === "shared"
                    ? "bg-[var(--vita-brand)] text-[var(--vita-on-brand)]"
                    : "text-[var(--vita-text-secondary)]"
                }`}
              >
                Família (Compartilhado)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => reloadScope("personal")}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  data.scope === "personal"
                    ? "bg-[var(--vita-brand)] text-[var(--vita-on-brand)]"
                    : "text-[var(--vita-text-secondary)]"
                }`}
              >
                Meu Espaço Pessoal
              </button>
            </div>
            <DataNatureBadge
              nature={
                data.fhs.status === "unavailable"
                  ? "unavailable"
                  : data.fhs.status === "preliminary"
                    ? "estimated"
                    : "realized"
              }
            />
          </div>
        </div>

        {/* Mensagens de retorno */}
        {feedbackMsg ? (
          <div
            role="status"
            className="rounded-2xl border border-[var(--vita-positive)]/35 bg-[var(--vita-positive)]/10 px-4 py-2.5 text-xs font-medium text-[var(--vita-positive-text)]"
          >
            {feedbackMsg}
          </div>
        ) : null}
        {errorMsg ? (
          <div
            role="alert"
            className="rounded-2xl border border-[var(--vita-risk)]/35 bg-[var(--vita-risk)]/10 px-4 py-2.5 text-xs font-medium text-[var(--vita-risk-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {/* Estado vazio inteligente (C01) */}
        {isBaseEmpty && tab === "overview" ? (
          <section className="rounded-3xl border border-dashed border-[var(--vita-brand)]/45 bg-[var(--vita-surface)] p-5 space-y-2">
            <h2 className="font-display text-base font-bold">
              Base sem histórico suficiente no escopo{" "}
              {data.scope === "shared" ? "compartilhado" : "pessoal"}
            </h2>
            <p className="text-xs text-[var(--vita-text-secondary)]">
              O Stravix não inventa padrões de consumo, oportunidades de economia nem previsões estatísticas enquanto não houver lançamentos reais neste escopo.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/movimentacoes"
                className="inline-flex items-center rounded-xl bg-[var(--vita-brand)] px-3.5 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
              >
                Registrar movimentações reais
              </Link>
              <Link
                href="/importacao"
                className="inline-flex items-center rounded-xl border border-[var(--vita-border)] px-3.5 py-2 text-xs font-semibold"
              >
                Importar extrato CSV
              </Link>
            </div>
          </section>
        ) : null}

        {/* Resumo executivo apenas na visão geral */}
        {tab === "overview" ? <section
          aria-label="Resumo estratégico de inteligência financeira"
          className="grid grid-cols-2 gap-2 xl:grid-cols-4"
        >
          <article className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-1.5">
            <p className="text-xs font-semibold text-[var(--vita-text-secondary)]">
              Saúde Financeira (FHS)
            </p>
            <p className="font-display text-xl sm:text-2xl font-bold tabular-nums">
              {data.fhs.score !== null ? `${data.fhs.score}/100` : "Indisponível"}
            </p>
            <p className="text-xs font-medium text-[var(--vita-projection-text)]">
              {FHS_STATUS_LABEL[data.fhs.status]} · {Math.round(data.fhs.coverageRatio * 100)}%
            </p>
            {data.fhs.riskCapApplied !== null ? (
              <p className="text-xs font-semibold text-[var(--vita-risk-text)]">
                Teto de risco ativo: máx. {data.fhs.riskCapApplied}
              </p>
            ) : null}
          </article>

          <article className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-1.5">
            <p className="text-xs font-semibold text-[var(--vita-text-secondary)]">
              Jornada de Estabilização
            </p>
            <p className="font-display text-lg font-bold">{data.stabilizationStage.title}</p>
            <p className="text-xs text-[var(--vita-text-secondary)]">
              {data.stabilizationStage.summary}
            </p>
          </article>

          <article className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-1.5">
            <p className="text-xs font-semibold text-[var(--vita-text-secondary)]">
              Economia Potencial Consolidada
            </p>
            <p className="font-display text-lg sm:text-xl font-bold text-[var(--vita-positive-text)] tabular-nums">
              {formatCentsStrBrl(data.savings.consolidatedMonthlyPotentialCents)}/mês
            </p>
            <p className="text-xs text-[var(--vita-text-secondary)] tabular-nums">
              Anual ajustada: {formatCentsStrBrl(data.savings.consolidatedAnnualPotentialCents)}
            </p>
            {BigInt(data.savings.overlapAvoidedMonthlyCents) > 0n ? (
              <p className="text-xs font-medium text-[var(--vita-projection-text)] tabular-nums">
                Sobreposição evitada: {formatCentsStrBrl(data.savings.overlapAvoidedMonthlyCents)}
              </p>
            ) : null}
          </article>

          <article className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-1.5">
            <p className="text-xs font-semibold text-[var(--vita-text-secondary)]">
              Próxima Ação / Missões
            </p>
            <p className="font-display text-sm font-bold">
              {activeMissions[0]?.title ??
                data.recommendations[0]?.title ??
                "Sem ação urgente no momento"}
            </p>
            <p className="text-xs text-[var(--vita-text-secondary)]">
              Missões ativas: {activeMissions.length}/{data.maxActiveMissions} · Impacto em metas:{" "}
              {data.goalAllocationsSummary.length > 0
                ? `${data.goalAllocationsSummary.length} meta(s)`
                : "aguardando metas"}
            </p>
          </article>
        </section> : null}

        {/* Navegação de Abas */}
        <div className="intel-tabbar sticky top-[60px] z-10 lg:top-0">
          <nav aria-label="Áreas da Central de Inteligência" role="tablist" className="flex gap-1 overflow-x-auto p-1.5 [scrollbar-width:thin]">
            {TABS.map(t => {
              const Icon = t.icon;
              return (
                <button key={t.id} id={`intel-tab-${t.id}`} type="button" role="tab"
                  aria-label={t.short === t.label ? t.label : `${t.short} — ${t.label}`} aria-selected={tab === t.id} aria-controls={`intel-panel-${t.id}`}
                  tabIndex={tab === t.id ? 0 : -1} onClick={() => selectTab(t.id)} onKeyDown={e => handleTabKeys(e, t.id)}
                  className={`intel-tab flex shrink-0 items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors ${tab === t.id ? "intel-tab-active" : "text-[var(--vita-text-secondary)] hover:bg-[var(--vita-subtle)]"}`}>
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{t.short}
                </button>
              );
            })}
          </nav>
        </div>
        {TABS.filter(t => t.id !== tab).map(t => <div key={t.id} id={`intel-panel-${t.id}`} role="tabpanel" aria-labelledby={`intel-tab-${t.id}`} hidden />)}
        <p className="text-xs text-[var(--vita-text-secondary)]">Escopo {data.scope === "shared" ? "compartilhado" : "pessoal"}</p>
        <div key={`${data.scope}-${tab}`} id={`intel-panel-${tab}`} role="tabpanel" aria-labelledby={`intel-tab-${tab}`} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--vita-text-secondary)]">{currentTab.detail}</p>
            {tab === "overview" ? <div className="flex gap-2"><button type="button" onClick={() => selectTab("opportunities")} className="rounded-lg border border-[var(--vita-border)] px-3 py-2 text-xs font-semibold">Ver oportunidades</button><button type="button" onClick={() => selectTab("copilot")} className="rounded-lg bg-[var(--vita-brand)] px-3 py-2 text-xs font-semibold text-[var(--vita-on-brand)]">Abrir Copiloto</button></div> : null}
          </div>

        {/* ABA 1: VISÃO GERAL */}
        {tab === "overview" ? (
          <div className="space-y-3">
            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-base font-bold">
                  <Activity className="h-4 w-4 text-[var(--vita-brand)]" />
                  <span>Dimensões do FHS ({data.fhs.engineVersion})</span>
                </h2>
                <span className="text-xs text-[var(--vita-text-secondary)]">
                  Peso elegível: {data.fhs.eligibleWeightPercent}% · Cobertura:{" "}
                  {Math.round(data.fhs.coverageRatio * 100)}%
                </span>
              </div>

              {data.fhs.capReasons.length > 0 ? (
                <div className="rounded-2xl border border-[var(--vita-risk)]/35 bg-[var(--vita-risk)]/10 p-3.5 text-xs text-[var(--vita-risk-text)] space-y-1">
                  <p className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4" />
                    <span>Travas de risco limitando a pontuação</span>
                  </p>
                  {data.fhs.capReasons.map((reason) => (
                    <p key={reason}>{reason}</p>
                  ))}
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {data.fhs.dimensions.map((dim) => (
                  <div
                    key={dim.key}
                    className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span>{dim.label}</span>
                      <span className="tabular-nums text-[var(--vita-text-secondary)]">
                        Peso {dim.weightPercent}%
                      </span>
                    </div>
                    <p className="font-display text-xl font-bold tabular-nums">
                      {dim.availability === "known" && dim.rawScore !== null
                        ? `${dim.rawScore}/100`
                        : dim.availability === "not_applicable"
                          ? "Não aplicável"
                          : "Desconhecido"}
                    </p>
                    <p className="text-xs text-[var(--vita-text-secondary)]">{dim.evidence}</p>
                  </div>
                ))}
              </div>

              <p className="text-xs text-[var(--vita-text-secondary)] border-t border-[var(--vita-border)] pt-3">
                {data.fhs.educationalDisclaimer}
              </p>
            </section>

            {/* Jornada de Estabilização */}
            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <Award className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Critérios da Jornada — {data.stabilizationStage.title}</span>
              </h2>
              {data.stabilizationStage.regressedFromPrevious ? (
                <p className="rounded-xl bg-[var(--vita-warning)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-warning-text)]">
                  O estágio foi ajustado de forma não punitiva para refletir as condições financeiras atuais observadas.
                </p>
              ) : null}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--vita-positive-text)]">
                    Critérios atendidos
                  </h3>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[var(--vita-text-secondary)]">
                    {data.stabilizationStage.metCriteria.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                    {data.stabilizationStage.metCriteria.length === 0 ? (
                      <li>Aguardando primeiros critérios observados.</li>
                    ) : null}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--vita-warning-text)]">
                    Próximos passos observados
                  </h3>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[var(--vita-text-secondary)]">
                    {data.stabilizationStage.pendingCriteria.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                    {data.stabilizationStage.pendingCriteria.length === 0 ? (
                      <li>Todos os requisitos do estágio estão atendidos.</li>
                    ) : null}
                  </ul>
                </div>
              </div>
            </section>

            {/* Educação Contextual Determinística */}
            {data.educationCards.length > 0 ? (
              <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
                <h2 className="flex items-center gap-2 font-display text-base font-bold">
                  <BookOpen className="h-4 w-4 text-[var(--vita-brand)]" />
                  <span>Educação Financeira Contextual</span>
                </h2>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <PaginatedItems items={data.educationCards} label="orientações"  renderItem={(card) => (
                    <article
                      key={card.id}
                      className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 space-y-1.5"
                    >
                      <h3 className="font-display text-sm font-bold">{card.title}</h3>
                      <p className="text-xs text-[var(--vita-text-secondary)]">{card.explanation}</p>
                      <p className="text-xs font-medium text-[var(--vita-projection-text)]">
                        Evidência: {card.evidence}
                      </p>
                      <p className="text-xs text-[var(--vita-positive-text)]">
                        Ação prática: {card.practicalAction}
                      </p>
                    </article>
                  )} />
                </div>
              </section>
            ) : null}
          </div>
        ) : null}

        {/* ABA 2: OPORTUNIDADES E RECOMENDAÇÕES */}
        {tab === "opportunities" ? (
          <div className="space-y-3">
            {data.savings.overlapGroups.length > 0 ? (
              <section className="rounded-2xl border border-[var(--vita-projection)]/30 bg-[var(--vita-subtle)] p-4 text-xs space-y-1">
                <p className="font-bold text-[var(--vita-projection-text)]">
                  Consolidação anti-dupla contagem ativa
                </p>
                <PaginatedItems items={data.savings.overlapGroups} label="consolidações"  renderItem={(g) => (
                  <p key={g.overlapGroupId} className="text-[var(--vita-text-secondary)]">
                    Soma bruta {formatCentsStrBrl(g.rawSumMonthlyCents)} → Consolidado real{" "}
                    <strong>{formatCentsStrBrl(g.consolidatedMonthlyCents)}</strong> (evitado{" "}
                    {formatCentsStrBrl(g.overlapEliminatedCents)}). {g.reason}
                  </p>
                )} />
              </section>
            ) : null}

            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold">
                  Central Unificada de Recomendações & Oportunidades
                </h2>
                <span className="text-xs text-[var(--vita-text-secondary)]">
                  Rejeitadas suprimidas até mudança de dados: {data.suppressedRejectedCount}
                </span>
              </div>

              {data.recommendations.length === 0 ? (
                <p className="text-xs text-[var(--vita-text-secondary)]">
                  Nenhuma recomendação ativa disponível para este escopo no momento.
                </p>
              ) : (
                <div className="space-y-3">
                  <PaginatedItems items={data.recommendations} label="recomendações" getSearchText={rec => [rec.title, rec.summary, rec.sourceEngine, ...rec.evidence].join(" ")} getFilterValue={rec => rec.priorityTier} filterOptions={Object.entries(TIER_LABEL).map(([value,label]) => ({value,label}))} renderItem={(rec) => (
                    <article
                      key={rec.id}
                      className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span
                            className={`inline-block rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                              rec.priorityTier === "critical"
                                ? "bg-[var(--vita-risk)]/15 text-[var(--vita-risk-text)]"
                                : rec.priorityTier === "intermediate"
                                  ? "bg-[var(--vita-warning)]/15 text-[var(--vita-warning-text)]"
                                  : "bg-[var(--vita-subtle)] text-[var(--vita-projection-text)]"
                            }`}
                          >
                            {TIER_LABEL[rec.priorityTier]} · {rec.sourceEngine.toUpperCase()}
                          </span>
                          <h3 className="mt-1 font-display text-sm font-bold">{rec.title}</h3>
                        </div>
                        <span className="text-xs font-semibold tabular-nums text-[var(--vita-positive-text)]">
                          {BigInt(rec.potentialMonthlyCents) > 0n
                            ? `${formatCentsStrBrl(rec.potentialMonthlyCents)}/mês`
                            : "Estabilidade / Qualidade"}
                        </span>
                      </div>

                      <p className="text-xs text-[var(--vita-text-secondary)]">{rec.summary}</p>

                      {rec.goalImpact ? (
                        <p className="text-xs font-medium text-[var(--vita-projection-text)]">
                          Simulação em meta ({rec.goalImpact.goalName}): aporte simulado{" "}
                          {formatCentsStrBrl(rec.goalImpact.allocatedMonthlySavingCents)}/mês
                          {rec.goalImpact.monthsSaved !== null
                            ? ` (${rec.goalImpact.monthsSaved} mês(es) a menos se observada)`
                            : ""}
                          .
                        </p>
                      ) : null}

                      {rec.evidence.length > 0 ? (
                        <p className="text-xs text-[var(--vita-text-secondary)]">
                          Evidência: {rec.evidence.join(" · ")}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap gap-2 pt-1">
                        {rec.status === "open" ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                sendMutation(
                                  {
                                    action: "recommendation_feedback",
                                    recommendationId: rec.id,
                                    decision: "accepted",
                                  },
                                  "Recomendação aceita.",
                                )
                              }
                              className="rounded-lg bg-[var(--vita-brand)] px-3 py-1.5 text-xs font-semibold text-[var(--vita-on-brand)]"
                            >
                              Aceitar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                sendMutation(
                                  {
                                    action: "recommendation_feedback",
                                    recommendationId: rec.id,
                                    decision: "rejected",
                                    reason: "Não compatível com prioridade familiar atual",
                                  },
                                  "Recomendação rejeitada e salva na memória.",
                                )
                              }
                              className="rounded-lg border border-[var(--vita-border)] px-3 py-1.5 text-xs font-semibold text-[var(--vita-risk-text)]"
                            >
                              Rejeitar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                sendMutation(
                                  {
                                    action: "recommendation_feedback",
                                    recommendationId: rec.id,
                                    decision: "snoozed",
                                    snoozeDays: 14,
                                  },
                                  "Recomendação adiada por 14 dias.",
                                )
                              }
                              className="rounded-lg border border-[var(--vita-border)] px-3 py-1.5 text-xs font-semibold"
                            >
                              Adiar
                            </button>
                          </>
                        ) : (
                          <span className="rounded-lg bg-[var(--vita-subtle)] px-2.5 py-1 text-xs font-semibold">
                            Status: {rec.status}
                          </span>
                        )}

                        {rec.status !== "in_progress" &&
                        rec.status !== "completed" &&
                        activeMissions.length < data.maxActiveMissions ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              sendMutation(
                                { action: "activate_mission", recommendationId: rec.id },
                                "Missão financeira ativada no Plano de ação.",
                              )
                            }
                            className="rounded-lg bg-[var(--vita-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--vita-projection-text)]"
                          >
                            Ativar missão
                          </button>
                        ) : null}
                      </div>
                    </article>
                  )} />
                </div>
              )}
            </section>

            {/* Verificação de Economia (Savings Verification) */}
            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <ClipboardCheck className="h-4 w-4 text-[var(--vita-positive-text)]" />
                <span>Verificação de Economia Realizada</span>
              </h2>
              {data.savings.verificationResults.length === 0 ? (
                <p className="text-xs text-[var(--vita-text-secondary)]">
                  Aceitar uma recomendação ou concluir uma missão não credita economia automaticamente até que períodos comparáveis confirmem redução real sem compensação em outras categorias.
                </p>
              ) : (
                <ul className="space-y-2">
                  <PaginatedItems items={data.savings.verificationResults} label="economias verificadas" as="li" renderItem={(v) => (
                    <li
                      key={v.id}
                      className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">
                          Classificação: {SAVINGS_CLASS_LABEL[v.classification] ?? v.classification}
                        </span>
                        <span className="tabular-nums text-[var(--vita-text-secondary)]">
                          Potencial: {formatCentsStrBrl(v.potentialCents)} · Observado:{" "}
                          {formatCentsStrBrl(v.observedCents)}
                        </span>
                      </div>
                      <p className="text-[var(--vita-text-secondary)]">{v.summary}</p>
                    </li>
                  )} />
                </ul>
              )}
            </section>
          </div>
        ) : null}

        {/* ABA 3: PADRÕES DE CONSUMO */}
        {tab === "patterns" ? (
          <div className="space-y-3">
            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
              <h2 className="font-display text-base font-bold">
                Recorrências Inteligentes Detectadas (requer confirmação)
              </h2>
              {data.patterns.detectedRecurrences.length === 0 ? (
                <p className="text-xs text-[var(--vita-text-secondary)]">
                  Nenhuma recorrência detectada até o momento neste escopo.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <PaginatedItems items={data.patterns.detectedRecurrences} label="recorrências" getSearchText={rec => [rec.normalizedMerchant, rec.frequency, rec.confirmationStatus].join(" ")} renderItem={(rec) => (
                    <div
                      key={rec.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3.5 text-xs"
                    >
                      <div className="space-y-0.5">
                        <p className="font-bold">
                          {rec.normalizedMerchant} ·{" "}
                          <span className="tabular-nums">{formatCentsStrBrl(rec.averageCents)}</span>{" "}
                          ({rec.frequency})
                        </p>
                        <p className="text-[var(--vita-text-secondary)]">
                          Status: {rec.confirmationStatus} · {rec.disclaimer}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            sendMutation(
                              {
                                action: "respond_recurrence",
                                patternId: rec.id,
                                decision: "confirmed",
                              },
                              "Recorrência confirmada.",
                            )
                          }
                          className="rounded-lg bg-[var(--vita-brand)] px-3 py-1.5 font-semibold text-[var(--vita-on-brand)]"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            sendMutation(
                              {
                                action: "respond_recurrence",
                                patternId: rec.id,
                                decision: "rejected",
                              },
                              "Recorrência descartada.",
                            )
                          }
                          className="rounded-lg border border-[var(--vita-border)] px-3 py-1.5 font-semibold"
                        >
                          Descartar
                        </button>
                      </div>
                    </div>
                  )} />
                </div>
              )}
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
                <h2 className="font-display text-base font-bold">
                  Cost Creep (Aumentos graduais observados)
                </h2>
                {data.patterns.costCreepFindings.length === 0 ? (
                  <p className="text-xs text-[var(--vita-text-secondary)]">
                    Sem aumento relevante detectado em recorrências comparáveis.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    <PaginatedItems items={data.patterns.costCreepFindings} label="aumentos" as="li" renderItem={(c) => (
                      <li
                        key={c.id}
                        className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 space-y-1"
                      >
                        <p className="font-bold">
                          {c.normalizedMerchant}: {formatCentsStrBrl(c.previousAverageCents)} →{" "}
                          {formatCentsStrBrl(c.recentAverageCents)} (+
                          {formatCentsStrBrl(c.deltaCents)} / +{c.percentageIncrease.toFixed(1)}%)
                        </p>
                        <p className="text-[var(--vita-text-secondary)]">{c.disclaimer}</p>
                      </li>
                    )} />
                  </ul>
                )}
              </section>

              <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
                <h2 className="font-display text-base font-bold">
                  Anomalias Estatísticas (Mediana + MAD)
                </h2>
                {data.patterns.anomalies.length === 0 ? (
                  <p className="text-xs text-[var(--vita-text-secondary)]">
                    Nenhuma anomalia identificada nas séries observadas.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    <PaginatedItems items={data.patterns.anomalies} label="anomalias" as="li" renderItem={(a) => (
                      <li
                        key={a.id}
                        className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 space-y-1"
                      >
                        <p className="font-bold">
                          {a.normalizedMerchant} ({formatIsoDatePtBr(a.date)}):{" "}
                          {formatCentsStrBrl(a.amountCents)} vs mediana{" "}
                          {formatCentsStrBrl(a.baselineMedianCents)}
                        </p>
                        <p className="text-[var(--vita-text-secondary)]">
                          Método: {a.method} (n={a.sampleSize}) · {a.disclaimer}
                        </p>
                      </li>
                    )} />
                  </ul>
                )}
              </section>
            </div>
          </div>
        ) : null}

        {/* ABA 4: PLANO DE AÇÃO (MISSÕES MÁX. 3) */}
        {tab === "action_plan" ? (
          <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <CheckCircle2 className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Missões Financeiras Executáveis</span>
              </h2>
              <span className="text-xs font-semibold tabular-nums text-[var(--vita-text-secondary)]">
                Ativas: {activeMissions.length}/{data.maxActiveMissions}
              </span>
            </div>

            {data.missions.length === 0 ? (
              <p className="text-xs text-[var(--vita-text-secondary)]">
                Ative até 3 missões prioritárias diretamente da aba Oportunidades para transformar diagnósticos em ações práticas semanais.
              </p>
            ) : (
              <div className="space-y-3">
                <PaginatedItems items={data.missions} label="missões"  renderItem={(m) => (
                  <article
                    key={m.id}
                    className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold">{m.title}</h3>
                      <span className="rounded-lg bg-[var(--vita-subtle)] px-2.5 py-0.5 text-xs font-semibold">
                        Status: {m.status}
                        {m.verificationPending ? " · Economia pendente de verificação" : ""}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--vita-text-secondary)]">{m.actionPlan}</p>
                    <p className="text-xs text-[var(--vita-text-secondary)] tabular-nums">
                      Prazo: {formatIsoDatePtBr(m.dueDate)} · Impacto potencial:{" "}
                      {formatCentsStrBrl(m.potentialImpactCents)}
                    </p>
                    {m.status === "active" ? (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            sendMutation(
                              { action: "complete_mission", missionId: m.id },
                              "Missão concluída. Economia registrada como pendente de verificação real.",
                            )
                          }
                          className="rounded-lg bg-[var(--vita-brand)] px-3 py-1.5 text-xs font-semibold text-[var(--vita-on-brand)]"
                        >
                          Concluir missão
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            sendMutation(
                              { action: "dismiss_mission", missionId: m.id },
                              "Missão dispensada.",
                            )
                          }
                          className="rounded-lg border border-[var(--vita-border)] px-3 py-1.5 text-xs font-semibold"
                        >
                          Dispensar
                        </button>
                      </div>
                    ) : null}
                  </article>
                )} />
              </div>
            )}
          </section>
        ) : null}

        {/* ABA 5: EVOLUÇÃO FINANCEIRA & BACKTESTING */}
        {tab === "evolution" ? (
          <div className="space-y-3">
            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <TrendingUp className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Histórico Versionado de Saúde Financeira (FHS)</span>
              </h2>
              <p className="text-xs text-[var(--vita-text-secondary)]">
                {data.fhs.comparison.note}
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--vita-border)] text-[var(--vita-text-secondary)]">
                      <th className="py-2 pr-3">Período</th>
                      <th className="py-2 pr-3">Versão</th>
                      <th className="py-2 pr-3">Score</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Estágio</th>
                    </tr>
                  </thead>
                  <tbody>
                    <PaginatedItems items={data.fhsHistory} label="histórico de saúde" as="tr" columns={5} defaultSize={12} renderItem={(h) => (
                      <tr key={h.id} className="border-b border-[var(--vita-border)]/50">
                        <td className="py-2 pr-3 tabular-nums">
                          {String(h.periodMonth).padStart(2, "0")}/{h.periodYear}
                        </td>
                        <td className="py-2 pr-3">{h.engineVersion}</td>
                        <td className="py-2 pr-3 font-bold tabular-nums">
                          {h.score !== null ? h.score : "Indisponível"}
                        </td>
                        <td className="py-2 pr-3">{h.status}</td>
                        <td className="py-2">{h.stabilizationStage}</td>
                      </tr>
                    )} />
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
              <h2 className="font-display text-base font-bold">
                Avaliação Walk-Forward de Previsões ({data.backtesting.engineVersion})
              </h2>
              <p className="text-xs text-[var(--vita-text-secondary)]">
                Meses completos elegíveis: {data.backtesting.eligibleMonthsCount} · Passos avaliados:{" "}
                {data.backtesting.evaluatedStepsCount}
                {data.backtesting.recommendedMethod
                  ? ` · Melhor baseline fora da amostra: ${data.backtesting.recommendedMethod}`
                  : ""}
              </p>
              {data.backtesting.methods.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--vita-border)] text-[var(--vita-text-secondary)]">
                        <th className="py-2 pr-3">Método</th>
                        <th className="py-2 pr-3">Passos</th>
                        <th className="py-2 pr-3">MAE</th>
                        <th className="py-2 pr-3">Viés médio</th>
                        <th className="py-2">WAPE</th>
                      </tr>
                    </thead>
                    <tbody>
                      <PaginatedItems items={data.backtesting.methods} label="métodos de previsão" as="tr" columns={5} renderItem={(m) => (
                        <tr key={m.method} className="border-b border-[var(--vita-border)]/50">
                          <td className="py-2 pr-3 font-semibold">{m.label}</td>
                          <td className="py-2 pr-3 tabular-nums">{m.sampleCount}</td>
                          <td className="py-2 pr-3 tabular-nums">{formatCentsStrBrl(m.maeCents)}</td>
                          <td className="py-2 pr-3 tabular-nums">{formatCentsStrBrl(m.biasCents)}</td>
                          <td className="py-2 tabular-nums">
                            {m.wapePercent !== null ? `${m.wapePercent.toFixed(1)}%` : "Suprimido (denom. zero)"}
                          </td>
                        </tr>
                      )} />
                    </tbody>
                  </table>
                </div>
              ) : null}
              <ul className="list-disc pl-4 text-xs text-[var(--vita-text-secondary)]">
                {data.backtesting.limitations.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </section>
          </div>
        ) : null}

        {/* ABA 6: O QUE O VITA APRENDEU */}
        {tab === "learned" ? (
          <div className="space-y-3">
            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <Database className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Qualidade dos Dados & Maturidade por Capacidade</span>
              </h2>
              <p className="text-xs text-[var(--vita-text-secondary)]">
                Observações: {data.dataQuality.observationCount} · Categorização:{" "}
                {Math.round(data.dataQuality.categorizedRatio * 100)}% · Conciliação:{" "}
                {Math.round(data.dataQuality.reconciliationRatio * 100)}% · Grau:{" "}
                <strong>{data.dataQuality.grade}</strong>
              </p>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <PaginatedItems items={data.dataQuality.maturityByCapability} label="capacidades"  renderItem={(cap) => (
                  <div
                    key={cap.capability}
                    className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between font-bold">
                      <span>{cap.label}</span>
                      <span className="text-[var(--vita-projection-text)]">{cap.levelLabel}</span>
                    </div>
                    <p className="text-[var(--vita-text-secondary)]">{cap.reason}</p>
                  </div>
                )} />
              </div>
            </section>

            {/* Preferências e Controle de Memória */}
            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-4">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <Brain className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Memória Financeira & Controle do Usuário</span>
              </h2>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!prefKey.trim() || !prefValue.trim()) return;
                  sendMutation(
                    {
                      action: "save_preference",
                      preferenceKey: prefKey.trim(),
                      preferenceValue: prefValue.trim(),
                      visibility: data.scope === "personal" ? "private" : "shared",
                    },
                    "Preferência financeira salva na memória.",
                  );
                  setPrefKey("");
                  setPrefValue("");
                }}
                className="grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                <div>
                  <label htmlFor="pref-key" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                    Chave da preferência
                  </label>
                  <input
                    id="pref-key"
                    value={prefKey}
                    onChange={(e) => setPrefKey(e.target.value)}
                    placeholder="Ex: meta_poupanca_minima"
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="pref-value" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                    Valor / Diretriz
                  </label>
                  <input
                    id="pref-value"
                    value={prefValue}
                    onChange={(e) => setPrefValue(e.target.value)}
                    placeholder="Ex: 15% da renda"
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={busy || !prefKey.trim() || !prefValue.trim()}
                    className="w-full rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
                  >
                    Salvar preferência explícita
                  </button>
                </div>
              </form>

              {data.memory.preferences.length === 0 ? (
                <p className="text-xs text-[var(--vita-text-secondary)]">
                  Nenhuma preferência ou aprendizado registrado neste escopo ainda.
                </p>
              ) : (
                <ul className="space-y-2 text-xs">
                  <PaginatedItems items={data.memory.preferences} label="preferências" as="li" getSearchText={pref => [pref.preferenceKey,pref.preferenceValue].join(" ")} renderItem={(pref) => (
                    <li
                      key={pref.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3"
                    >
                      <div>
                        <p className="font-bold">
                          {pref.preferenceKey} ·{" "}
                          <span className="font-normal text-[var(--vita-text-secondary)]">
                            {pref.isInferred ? "Inferida" : "Explícita"} ({pref.visibility})
                          </span>
                        </p>
                        <p className="text-[var(--vita-text-secondary)]">{pref.preferenceValue}</p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          sendMutation(
                            { action: "delete_preference", preferenceId: pref.id },
                            "Aprendizado removido da memória.",
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--vita-border)] px-2.5 py-1 text-xs font-semibold text-[var(--vita-risk-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Excluir aprendizado</span>
                      </button>
                    </li>
                  )} />
                </ul>
              )}
            </section>

            {/* Categorias Protegidas + Contrato Ciclo D */}
            <section className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-4 space-y-3">
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <Shield className="h-4 w-4 text-[var(--vita-positive-text)]" />
                <span>Proteção de Categorias Prioritárias</span>
              </h2>
              <div className="flex flex-wrap gap-2">
                <PaginatedItems items={data.memory.categories} label="categorias" getSearchText={c => c.name} defaultSize={12} renderItem={(c) => (
                  <button
                    key={c.id}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      sendMutation(
                        {
                          action: "toggle_category_protection",
                          categoryId: c.id,
                          isProtected: !c.isProtected,
                        },
                        `Proteção de "${c.name}" atualizada.`,
                      )
                    }
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                      c.isProtected
                        ? "border-[var(--vita-positive)] bg-[var(--vita-positive)]/10 text-[var(--vita-positive-text)]"
                        : "border-[var(--vita-border)] bg-[var(--vita-canvas)] text-[var(--vita-text-secondary)]"
                    }`}
                  >
                    {c.name} {c.isProtected ? "(Protegida)" : "(Flexível)"}
                  </button>
                )} />
              </div>
              <p className="pt-2 text-xs text-[var(--vita-text-secondary)] flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[var(--vita-brand)]" />
                <span>
                  Preparação Ciclo D (Copiloto): {data.copilotPrep.consentGranted ? "Autorizado" : "Bloqueado (consentimento desligado por padrão)"} · Integridade do ledger: {data.ledgerIntegrityCheckCents} centavos.
                </span>
              </p>
            </section>
          </div>
        ) : null}

        {tab === "copilot" ? (
          <CopilotTabPanel
            scope={data.scope}
            onMutated={() => reloadScope(data.scope, true)}
          />
        ) : null}

        {tab === "reports" ? <SummaryAndNotificationsPanel scope={data.scope} /> : null}
        </div>
      </div>
    </AppShell>
  );
}
