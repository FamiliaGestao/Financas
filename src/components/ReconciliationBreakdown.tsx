"use client";

import type { SerializedDashboard } from "@/lib/dashboard-types";
import { formatCentsStrBrl } from "@/lib/format";
import { DataNatureBadge } from "./DataNatureBadge";

export function ReconciliationBreakdown({
  threeViews,
}: {
  threeViews: SerializedDashboard["threeViews"];
}) {
  return (
    <section
      aria-labelledby="three-views-title"
      className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="three-views-title" className="font-display text-lg font-bold">
            As Três Visões Financeiras
          </h2>
          <p className="text-xs text-[var(--vita-text-secondary)]">
            Consumo, compromissos e caixa apurados de forma independente e reconciliável.
          </p>
        </div>
        <DataNatureBadge nature="realized" />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl bg-[var(--vita-subtle)] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--vita-text-secondary)]">
            V1 · Consumo do período
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">
            {formatCentsStrBrl(threeViews.v1Consumption.netConsumptionCents)}
          </p>
          <dl className="mt-3 space-y-1 text-xs text-[var(--vita-text-secondary)]">
            <div className="flex justify-between">
              <dt>Despesas em conta</dt>
              <dd className="tabular-nums">{formatCentsStrBrl(threeViews.v1Consumption.cashAndAccountExpensesCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Compras no cartão (integral)</dt>
              <dd className="tabular-nums">{formatCentsStrBrl(threeViews.v1Consumption.cardPurchasesFullCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Estornos deduzidos</dt>
              <dd className="tabular-nums text-[var(--vita-positive-text)]">
                -{formatCentsStrBrl(threeViews.v1Consumption.refundsAndCancellationsOffsetCents)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl bg-[var(--vita-subtle)] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--vita-text-secondary)]">
            V2 · Compromissos mensais
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">
            {formatCentsStrBrl(threeViews.v2MonthlyCommitments.totalCommitmentsCents)}
          </p>
          <dl className="mt-3 space-y-1 text-xs text-[var(--vita-text-secondary)]">
            <div className="flex justify-between">
              <dt>Contas fora do cartão</dt>
              <dd className="tabular-nums">{formatCentsStrBrl(threeViews.v2MonthlyCommitments.nonCardExpensesAndFeesCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Parcelas de cartão no mês</dt>
              <dd className="tabular-nums">{formatCentsStrBrl(threeViews.v2MonthlyCommitments.cardInstallmentsDueInMonthCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Comprometimento da renda</dt>
              <dd className="tabular-nums">
                {threeViews.v2MonthlyCommitments.commitmentRatioPercent !== null
                  ? `${threeViews.v2MonthlyCommitments.commitmentRatioPercent.toFixed(1)}%`
                  : "Sem renda prevista"}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl bg-[var(--vita-subtle)] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--vita-text-secondary)]">
            V3 · Fluxo de caixa realizado
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">
            {formatCentsStrBrl(threeViews.v3RealizedCashFlow.netCashFlowCents)}
          </p>
          <dl className="mt-3 space-y-1 text-xs text-[var(--vita-text-secondary)]">
            <div className="flex justify-between">
              <dt>Entradas liquidadas</dt>
              <dd className="tabular-nums text-[var(--vita-positive-text)]">
                {formatCentsStrBrl(threeViews.v3RealizedCashFlow.cashInflowsCents)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>Saídas liquidadas</dt>
              <dd className="tabular-nums">
                {formatCentsStrBrl(threeViews.v3RealizedCashFlow.cashOutflowsCents)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>Transf. internas (neutras)</dt>
              <dd className="tabular-nums">
                {formatCentsStrBrl(threeViews.v3RealizedCashFlow.internalTransfersExcludedCents)}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-[var(--vita-border)] px-4 py-3 text-xs text-[var(--vita-text-secondary)]">
        <span className="font-semibold text-[var(--vita-text-primary)]">Ponte V1 − Saídas V3:</span>{" "}
        <span className="font-semibold tabular-nums">
          {formatCentsStrBrl(threeViews.reconciliationBridge.v1MinusV3Cents)}
        </span>{" "}
        — {threeViews.reconciliationBridge.notes[0]}
      </div>
    </section>
  );
}
