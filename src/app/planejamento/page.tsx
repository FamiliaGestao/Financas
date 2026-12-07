import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import { formatCentsStrBrl } from "@/lib/format";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function PlanejamentoPage() {
  const data = getSerializedDashboard();

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Planejamento Financeiro</h1>
            <p className="text-sm text-[var(--vita-text-secondary)]">
              Rendas previstas, compromissos do mês e preparação do orçamento por envelopes (Ciclo B).
            </p>
          </div>
          <DataNatureBadge nature={data.incomeSources.length > 0 ? "planned" : "unavailable"} />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
            <h2 className="font-display text-base font-bold">Fontes de renda mapeadas</h2>
            {data.incomeSources.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--vita-text-secondary)]">
                Nenhuma fonte de renda configurada.{" "}
                <Link href="/onboarding" className="font-semibold text-[var(--vita-brand)] hover:underline">
                  Informar no diagnóstico
                </Link>
              </p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {data.incomeSources.map((src) => (
                  <li key={src.id} className="flex items-center justify-between">
                    <span>
                      {src.name} <span className="text-xs text-[var(--vita-text-secondary)]">(dia {src.expectedDay ?? "—"})</span>
                    </span>
                    <span className="font-semibold tabular-nums">
                      {src.defaultAmountCents ? formatCentsStrBrl(src.defaultAmountCents) : "A informar"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
            <h2 className="font-display text-base font-bold">Compromissos do mês (Visão V2)</h2>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums">
              {formatCentsStrBrl(data.threeViews.v2MonthlyCommitments.totalCommitmentsCents)}
            </p>
            <p className="mt-1 text-xs text-[var(--vita-text-secondary)]">
              Renda prevista no mês:{" "}
              <span className="font-semibold tabular-nums">
                {formatCentsStrBrl(data.threeViews.v2MonthlyCommitments.expectedIncomeCents)}
              </span>
            </p>
            <p className="mt-3 rounded-xl bg-[var(--vita-subtle)] p-3 text-xs text-[var(--vita-text-secondary)]">
              No Ciclo A, o SafeToSpend opera em modo preliminar baseado em liquidez e compromissos. Orçamentos mensais adaptativos por envelopes e planejamento anual entram no Ciclo B.
            </p>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
