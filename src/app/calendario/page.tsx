import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function CalendarioPage() {
  const userId = await requirePageSessionUserId();
  const data = await runWithHouseholdDataset(userId, () =>
    getSerializedDashboard(undefined, userId),
  );

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Calendário Financeiro</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Ordem cronológica de recebimentos, contas vencendo, faturas e recorrências no período.
          </p>
        </div>

        {data.calendarEvents.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[var(--vita-border)] bg-[var(--vita-surface)] p-6 text-sm text-[var(--vita-text-secondary)]">
            Nenhum evento financeiro registrado para este mês.
          </div>
        ) : (
          <ul className="space-y-2.5">
            {data.calendarEvents.map((ev) => (
              <li
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] px-4 py-3.5 text-sm"
              >
                <div className="flex items-center gap-3">
                  <span className="rounded-xl bg-[var(--vita-subtle)] px-2.5 py-1 text-xs font-semibold tabular-nums">
                    {formatIsoDatePtBr(ev.date)}
                  </span>
                  <span className="font-medium">{ev.title}</span>
                  <DataNatureBadge nature={ev.status === "planned" ? "planned" : "realized"} />
                </div>
                <span className="font-display font-bold tabular-nums">
                  {formatCentsStrBrl(ev.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
