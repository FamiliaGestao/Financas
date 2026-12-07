"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Lock, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import type { SerializedDashboard } from "@/lib/dashboard-types";

export function ConfiguracoesClient({ initialData }: { initialData: SerializedDashboard }) {
  const [aiConsent, setAiConsent] = useState(initialData.aiConsentEnabled);
  const [message, setMessage] = useState<string | null>(null);

  async function toggleAiConsent(nextValue: boolean) {
    setMessage(null);
    const res = await fetch("/api/privacy", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ aiConsentEnabled: nextValue }),
    });
    if (res.ok) {
      setAiConsent(nextValue);
      setMessage(
        nextValue
          ? "Consentimento habilitado para uso futuro no Ciclo D (sem chamadas ativas no Ciclo A)."
          : "Consentimento de IA desabilitado. Nenhuma chamada externa pode receber seus dados.",
      );
    }
  }

  async function handleReset() {
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset_empty" }),
    });
    if (res.ok) {
      setMessage("Base local redefinida para estado inicial vazio.");
    }
  }

  return (
    <AppShell householdName={initialData.householdName} isDemoData={initialData.isDemoData}>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Privacidade, Segurança &amp; LGPD</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Controle explícito dos seus dados, consentimento de IA e portabilidade.
          </p>
        </div>

        {message ? (
          <p className="rounded-2xl bg-[var(--vita-subtle)] px-4 py-3 text-xs font-medium">{message}</p>
        ) : null}

        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <Lock className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>Consentimento para IA generativa externa</span>
              </h2>
              <p className="mt-1 text-xs text-[var(--vita-text-secondary)]">
                Desabilitado por padrão. Nos Ciclos A, B e C todos os cálculos são 100% determinísticos e locais sem envio de dados a modelos generativos.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={aiConsent}
              onClick={() => toggleAiConsent(!aiConsent)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                aiConsent
                  ? "bg-[var(--vita-brand)] text-[var(--vita-on-brand)]"
                  : "bg-[var(--vita-subtle)] text-[var(--vita-text-secondary)]"
              }`}
            >
              {aiConsent ? "Habilitado" : "Desabilitado"}
            </button>
          </div>
        </section>

        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
          <h2 className="font-display text-base font-bold">Portabilidade e controle dos dados</h2>
          <div className="flex flex-wrap gap-3">
            <a
              href="/api/privacy"
              download="vita-finance-export.json"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
            >
              <Download className="h-4 w-4" />
              <span>Exportar dados autorizados (JSON)</span>
            </a>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--vita-risk)]/40 px-4 py-2 text-xs font-semibold text-[var(--vita-risk-text)]"
            >
              <Trash2 className="h-4 w-4" />
              <span>Limpar dados locais</span>
            </button>

            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--vita-subtle)] px-4 py-2 text-xs font-semibold"
            >
              <span>Autenticação &amp; Conta</span>
            </Link>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
