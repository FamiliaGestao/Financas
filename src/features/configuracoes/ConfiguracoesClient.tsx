"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Download, FileCheck, Lock, ShieldAlert, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import type { SerializedDashboard } from "@/lib/dashboard-types";

export function ConfiguracoesClient({ initialData }: { initialData: SerializedDashboard }) {
  const [aiConsent, setAiConsent] = useState(initialData.aiConsentEnabled);
  const [familyConsent, setFamilyConsent] = useState(false);
  const [confirmResetStep, setConfirmResetStep] = useState(false);
  const [backupInput, setBackupInput] = useState("");
  const [dryRunResult, setDryRunResult] = useState<{
    valid: boolean;
    checksumMatch: boolean;
    ledgerBalanced: boolean;
    error?: string;
    recordCounts?: Record<string, number>;
  } | null>(null);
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
          ? "Consentimento individual registrado. Chamadas externas permanecem bloqueadas até liberação remota."
          : "Consentimento de IA desabilitado. Nenhuma chamada externa pode receber seus dados.",
      );
    }
  }

  async function toggleFamilyConsent(nextValue: boolean) {
    setMessage(null);
    const res = await fetch("/api/privacy", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ familyAiConsentGranted: nextValue }),
    });
    if (res.ok) {
      setFamilyConsent(nextValue);
      setMessage(
        nextValue
          ? "Governança familiar de cota de IA habilitada para o núcleo."
          : "Governança familiar de IA mantida desligada.",
      );
    } else {
      setMessage("Somente o responsável pela família pode alterar a cota familiar de IA.");
    }
  }

  async function handleReset() {
    if (!confirmResetStep) {
      setConfirmResetStep(true);
      setMessage("Clique novamente para confirmar a exclusão definitiva dos dados locais.");
      return;
    }
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset_empty", confirmDestructiveReset: true }),
    });
    setConfirmResetStep(false);
    if (res.ok) {
      setMessage("Base local redefinida para estado inicial vazio.");
    } else {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(body.error ?? "Não foi possível limpar a base local.");
    }
  }

  async function handleDryRunRestore(e: React.FormEvent) {
    e.preventDefault();
    setDryRunResult(null);
    const res = await fetch("/api/privacy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "validate_restore_dry_run", backupJson: backupInput }),
    });
    const body = (await res.json()) as {
      valid: boolean;
      checksumMatch: boolean;
      ledgerBalanced: boolean;
      error?: string;
      recordCounts?: Record<string, number>;
    };
    setDryRunResult(body);
  }

  return (
    <AppShell householdName={initialData.householdName} isDemoData={initialData.isDemoData}>
      <div className="space-y-6">
        <Link href="/acessos" className="inline-flex rounded-lg border border-[var(--vita-border)] bg-[var(--vita-surface)] px-3 py-2 text-xs font-semibold">Gestão de Acessos</Link>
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

          <div className="flex items-start justify-between gap-4 border-t border-[var(--vita-border)] pt-4">
            <div>
              <h3 className="font-display text-sm font-bold">Governança familiar e teto mensal de IA</h3>
              <p className="mt-1 text-xs text-[var(--vita-text-secondary)]">
                Requer autorização explícita da família além do consentimento individual. Em desenvolvimento local, o Copiloto opera em modo determinístico gratuito.
              </p>
            </div>
            <button
              type="button"
              aria-pressed={familyConsent}
              onClick={() => toggleFamilyConsent(!familyConsent)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                familyConsent
                  ? "bg-[var(--vita-brand)] text-[var(--vita-on-brand)]"
                  : "bg-[var(--vita-subtle)] text-[var(--vita-text-secondary)]"
              }`}
            >
              {familyConsent ? "Família autorizou" : "Bloqueado"}
            </button>
          </div>
        </section>

        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
          <h2 className="font-display text-base font-bold">Portabilidade, backup SHA-256 e controle dos dados</h2>
          <div className="flex flex-wrap gap-3">
            <a
              href="/api/privacy?format=json"
              download="vita-finance-export.json"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
            >
              <Download className="h-4 w-4" />
              <span>Exportar backup JSON (SHA-256)</span>
            </a>

            <a
              href="/api/privacy?format=csv"
              download="vita-finance-export.csv"
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--vita-border)] px-4 py-2 text-xs font-semibold"
            >
              <Download className="h-4 w-4" />
              <span>Exportar lançamentos (CSV)</span>
            </a>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--vita-risk)]/40 px-4 py-2 text-xs font-semibold text-[var(--vita-risk-text)]"
            >
              <Trash2 className="h-4 w-4" />
              <span>
                {confirmResetStep ? "Confirmar limpeza definitiva" : "Limpar dados locais"}
              </span>
            </button>

            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--vita-subtle)] px-4 py-2 text-xs font-semibold"
            >
              <span>Autenticação &amp; Conta</span>
            </Link>
          </div>
        </section>

        <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
          <h2 className="flex items-center gap-2 font-display text-base font-bold">
            <FileCheck className="h-4 w-4 text-[var(--vita-brand)]" />
            <span>Validação de Backup e Restauração em Sandbox (Dry-Run)</span>
          </h2>
          <p className="text-xs text-[var(--vita-text-secondary)]">
            Valide o checksum SHA-256 e a integridade das partidas dobradas de um pacote JSON sem alterar os dados atuais.
          </p>
          <form onSubmit={handleDryRunRestore} className="space-y-3">
            <textarea
              aria-label="JSON de backup para validação isolada"
              rows={4}
              value={backupInput}
              onChange={(e) => setBackupInput(e.target.value)}
              placeholder='Cole aqui o conteúdo de vita-finance-export.json...'
              className="w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] p-3 font-mono text-xs"
            />
            <button
              type="submit"
              disabled={!backupInput.trim()}
              className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)] disabled:opacity-50"
            >
              Validar restauração isolada (Dry-Run)
            </button>
          </form>

          {dryRunResult ? (
            <div
              data-testid="backup-dryrun-result"
              className={`rounded-2xl p-4 text-xs space-y-1 ${
                dryRunResult.valid
                  ? "bg-[var(--vita-positive)]/10 text-[var(--vita-positive-text)]"
                  : "bg-[var(--vita-risk)]/10 text-[var(--vita-risk-text)]"
              }`}
            >
              <p className="flex items-center gap-1.5 font-bold">
                {dryRunResult.valid ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <ShieldAlert className="h-4 w-4" />
                )}
                <span>
                  {dryRunResult.valid
                    ? "Backup íntegro: checksum SHA-256 e ledger balanceados (nenhum dado ativo foi alterado)."
                    : `Backup inválido ou adulterado: ${dryRunResult.error ?? "falha na validação"}`}
                </span>
              </p>
              {dryRunResult.recordCounts ? (
                <p>
                  Registros validados: {dryRunResult.recordCounts.transactions ?? 0} lançamentos,{" "}
                  {dryRunResult.recordCounts.accounts ?? 0} contas.
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </AppShell>
  );
}
