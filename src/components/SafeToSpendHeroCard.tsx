"use client";

import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, ShieldAlert } from "lucide-react";
import type { SerializedDashboard } from "@/lib/dashboard-types";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import { DataNatureBadge } from "./DataNatureBadge";

export function SafeToSpendHeroCard({
  safeToSpend,
}: {
  safeToSpend: SerializedDashboard["safeToSpend"];
}) {
  const [horizonView, setHorizonView] = useState<"until_next_income" | "until_end_of_month">(
    "until_next_income",
  );
  const [showBreakdown, setShowBreakdown] = useState(false);

  const active =
    horizonView === "until_next_income"
      ? safeToSpend.untilNextIncome
      : safeToSpend.untilEndOfMonth;

  const hasDeficitRisk = BigInt(active.cashDeficitRiskCents) > 0n;
  const isUnavailable = safeToSpend.status === "unavailable";

  return (
    <section
      aria-labelledby="safe-to-spend-title"
      className="overflow-hidden rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] shadow-sm"
    >
      <div className="bg-[image:var(--stravix-hero-gradient)] p-5 text-white sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-0.5 text-[11px] font-semibold text-[#6EE7B7]">
              Stravix Finance · SafeToSpend
            </span>
            <h2
              id="safe-to-spend-title"
              className="mt-2 font-display text-sm font-semibold uppercase tracking-wide text-[#CBD5E1]"
            >
              Quanto podemos gastar?
            </h2>
            <p className="mt-1.5 font-display text-3xl font-bold tracking-tight text-white tabular-nums sm:text-4xl">
              {isUnavailable ? "Indisponível" : formatCentsStrBrl(active.safeToSpendCents)}
            </p>
            <p className="mt-1 text-sm text-[#CBD5E1]">
              {horizonView === "until_next_income"
                ? active.hasConfirmedNextIncome
                  ? `Disponível com segurança até ${formatIsoDatePtBr(active.horizonEndDate)} (véspera do próximo recebimento)`
                  : `Horizonte conservador até ${formatIsoDatePtBr(active.horizonEndDate)}`
                : `Disponível com segurança até o fechamento do mês (${formatIsoDatePtBr(active.horizonEndDate)})`}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Horizonte do SafeToSpend"
            className="inline-flex rounded-xl border border-white/15 bg-[var(--stravix-sidebar-bg)]/55 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={horizonView === "until_next_income"}
              onClick={() => setHorizonView("until_next_income")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                horizonView === "until_next_income"
                  ? "bg-white text-[#101828] shadow-xs"
                  : "text-[#E2E8F0] hover:text-white"
              }`}
            >
              Até próximo recebimento
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={horizonView === "until_end_of_month"}
              onClick={() => setHorizonView("until_end_of_month")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                horizonView === "until_end_of_month"
                  ? "bg-white text-[#101828] shadow-xs"
                  : "text-[#E2E8F0] hover:text-white"
              }`}
            >
              Até fim do mês
            </button>
          </div>
        </div>
      </div>

      <div className="bg-[var(--vita-surface)] p-5 sm:px-7 sm:py-5">
        <div className="flex flex-wrap items-center gap-2">
          <DataNatureBadge nature={safeToSpend.meta.dataNature} />
          {safeToSpend.status === "preliminary" ? (
            <span className="rounded-full bg-[var(--vita-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--vita-text-secondary)]">
              Preliminar (sem orçamento aprovado)
            </span>
          ) : safeToSpend.status === "regular" ? (
            <span className="rounded-full bg-[var(--vita-positive)]/10 px-2.5 py-0.5 text-xs font-medium text-[var(--vita-positive-text)]">
              Integrado ao orçamento
            </span>
          ) : null}
        </div>

        {/* Alertas de risco de caixa ou saldo negativo */}
        {hasDeficitRisk ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-3 rounded-2xl border border-[var(--vita-risk)]/35 bg-[var(--vita-risk)]/10 p-3.5 text-sm text-[var(--vita-risk-text)]"
          >
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Risco de insuficiência de caixa de{" "}
                <span className="tabular-nums">{formatCentsStrBrl(active.cashDeficitRiskCents)}</span>
                {active.firstRiskDate ? ` a partir de ${formatIsoDatePtBr(active.firstRiskDate)}` : ""}
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                Há compromissos previstos antes da entrada esperada de receita. Revise os vencimentos antes de assumir novos gastos.
              </p>
            </div>
          </div>
        ) : null}

        {safeToSpend.warnings.length > 0 && !hasDeficitRisk ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[var(--vita-warning)]/35 bg-[var(--vita-warning)]/10 p-3 text-xs text-[var(--vita-warning-text)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              {safeToSpend.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </div>
          </div>
        ) : null}

        {/* Métricas de suporte */}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--vita-border)] pt-4 sm:grid-cols-4">
          <div>
            <p className="text-xs text-[var(--vita-text-secondary)]">Saldo líquido contas</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums">
              {formatCentsStrBrl(safeToSpend.consolidatedLiquidBalanceCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--vita-text-secondary)]">Reservas protegidas</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums">
              {formatCentsStrBrl(safeToSpend.protectedReservesExcludedCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--vita-text-secondary)]">Obrigações vencidas</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--vita-risk-text)]">
              {formatCentsStrBrl(safeToSpend.overdueObligationsCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--vita-text-secondary)]">Menor saldo projetado</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--vita-projection-text)]">
              {formatCentsStrBrl(active.minProjectedBalanceCents)}
            </p>
          </div>
        </div>

        {/* Memória de cálculo auditável */}
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--vita-brand)] hover:underline"
          >
            <span>{showBreakdown ? "Ocultar memória de cálculo" : "Ver memória de cálculo auditável"}</span>
            {showBreakdown ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          {showBreakdown ? (
            <div className="mt-3 rounded-2xl bg-[var(--vita-subtle)] p-4 text-xs">
              <ul className="space-y-1.5">
                {active.breakdown.map((item, idx) => (
                  <li key={`${item.label}-${idx}`} className="flex items-center justify-between gap-4">
                    <span className="text-[var(--vita-text-secondary)]">{item.label}</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        item.kind === "risk"
                          ? "text-[var(--vita-risk-text)]"
                          : item.kind === "inflow" || item.kind === "liquidity"
                            ? "text-[var(--vita-positive-text)]"
                            : "text-[var(--vita-text-primary)]"
                      }`}
                    >
                      {formatCentsStrBrl(item.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 border-t border-[var(--vita-border)] pt-2.5 text-[11px] text-[var(--vita-text-secondary)]">
                {safeToSpend.meta.limitations.map((lim) => (
                  <p key={lim}>• {lim}</p>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
