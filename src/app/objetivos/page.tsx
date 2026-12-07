import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import { formatCentsStrBrl } from "@/lib/format";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function ObjetivosPage() {
  const data = getSerializedDashboard();
  const reserveAccounts = data.accounts.filter((a) => a.accountKind === "reserve" || a.isProtected);

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Objetivos &amp; Reservas</h1>
            <p className="text-sm text-[var(--vita-text-secondary)]">
              Proteção de reservas e fundação transacional contra alocação dupla.
            </p>
          </div>
          <DataNatureBadge nature={reserveAccounts.length > 0 ? "realized" : "unavailable"} />
        </div>

        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
          <h2 className="font-display text-base font-bold">Contas e reservas protegidas</h2>
          {reserveAccounts.length === 0 ? (
            <p className="mt-2 text-xs text-[var(--vita-text-secondary)]">
              Você ainda não cadastrou uma conta de reserva protegida.{" "}
              <Link href="/contas" className="font-semibold text-[var(--vita-brand)] hover:underline">
                Criar conta de reserva
              </Link>
            </p>
          ) : (
            <ul className="mt-3 space-y-2.5 text-sm">
              {reserveAccounts.map((acc) => (
                <li key={acc.id} className="flex items-center justify-between rounded-2xl bg-[var(--vita-subtle)] px-4 py-3">
                  <span className="font-medium">{acc.name}</span>
                  <span className="font-display font-bold tabular-nums text-[var(--vita-positive-text)]">
                    {formatCentsStrBrl(acc.calculatedBalanceCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-[var(--vita-text-secondary)]">
            A tabela transacional <code>goal_allocations</code> e a função <code>vita_allocate_reserve_to_goal</code> já estão ativas no schema SQL; a gestão completa de metas e planejamento reverso será liberada no Ciclo B.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
