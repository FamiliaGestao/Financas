import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function InteligenciaPage() {
  const data = getSerializedDashboard();

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Inteligência Financeira</h1>
            <p className="text-sm text-[var(--vita-text-secondary)]">
              Diagnóstico determinístico ativo no Ciclo A (custo zero de tokens de IA).
            </p>
          </div>
          <DataNatureBadge nature={data.safeToSpend.meta.dataNature} />
        </div>

        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3">
          <h2 className="flex items-center gap-2 font-display text-base font-bold">
            <ShieldCheck className="h-4 w-4 text-[var(--vita-positive)]" />
            <span>Estágio atual: 1 — Conhecimento</span>
          </h2>
          <p className="text-xs text-[var(--vita-text-secondary)]">
            No Ciclo A estão ativos o núcleo contábil determinístico (FCE {data.safeToSpend.meta.version}) e o cálculo de disponibilidade segura (SafeToSpend), com verificação de integridade do ledger igual a{" "}
            <strong className="tabular-nums">{data.ledgerIntegrityCheckCents} centavos</strong>.
          </p>
          <p className="text-xs text-[var(--vita-text-secondary)]">
            Motores de padrões comportamentais, detecção de anomalias (MAD), oportunidades de economia e Financial Health Score (FHS) entram no Ciclo C; o copiloto generativo (com consentimento explícito desligado por padrão) entra no Ciclo D.
          </p>
          <Link
            href="/configuracoes"
            className="inline-block text-xs font-semibold text-[var(--vita-brand)] hover:underline"
          >
            Revisar privacidade e consentimento de IA →
          </Link>
        </section>
      </div>
    </AppShell>
  );
}
