import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function InteligenciaPage() {
  const userId = await requirePageSessionUserId();
  const data = getSerializedDashboard(undefined, userId);

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Inteligência Financeira</h1>
            <p className="text-sm text-[var(--vita-text-secondary)]">
              Motores determinísticos de planejamento ativos (custo zero de tokens de IA).
            </p>
          </div>
          <DataNatureBadge nature={data.safeToSpend.meta.dataNature} />
        </div>

        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3">
          <h2 className="flex items-center gap-2 font-display text-base font-bold">
            <ShieldCheck className="h-4 w-4 text-[var(--vita-positive-text)]" />
            <span>Ciclo B ativo: Núcleo + Planejamento Determinístico</span>
          </h2>
          <p className="text-xs text-[var(--vita-text-secondary)]">
            Estão ativos os motores FCE, SafeToSpend V2 ({data.safeToSpend.meta.version}), BIE, CFFE, DME, GPE, CLE, RFPE, WEE, Simulador &quot;E se?&quot; e Avaliação de Compras, com verificação de integridade do ledger igual a{" "}
            <strong className="tabular-nums">{data.ledgerIntegrityCheckCents} centavos</strong>.
          </p>
          <p className="text-xs text-[var(--vita-text-secondary)]">
            Padrões comportamentais, anomalias (MAD), oportunidades de economia e FHS entram no Ciclo C; o copiloto generativo (consentimento desligado por padrão) entra no Ciclo D.
          </p>
          <div className="flex flex-wrap gap-4">
            <Link
              href="/planejamento"
              className="inline-block text-xs font-semibold text-[var(--vita-brand)] hover:underline"
            >
              Abrir Central de Planejamento →
            </Link>
            <Link
              href="/configuracoes"
              className="inline-block text-xs font-semibold text-[var(--vita-brand)] hover:underline"
            >
              Revisar privacidade e consentimento de IA →
            </Link>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
