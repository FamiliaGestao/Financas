"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogIn, LogOut, ShieldCheck } from "lucide-react";
import type { HouseholdMember } from "@/domain/types";

export function LoginClient({
  authenticated,
  currentUserId,
  mode,
  members,
}: {
  authenticated: boolean;
  currentUserId: string | null;
  mode: "local" | "supabase";
  members: HouseholdMember[];
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(currentUserId ?? members[0]?.userId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: selectedId }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Falha ao entrar.");
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao entrar.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      await fetch("/api/auth", { method: "DELETE" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--vita-canvas)] p-4">
      <div className="w-full max-w-md rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-6 shadow-sm space-y-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vita-brand)] font-display text-lg font-bold text-[var(--vita-on-brand)]">
            V
          </span>
          <div>
            <h1 className="font-display text-lg font-bold">VITA Finance</h1>
            <p className="text-xs text-[var(--vita-text-secondary)]">Controle de sessão e acesso</p>
          </div>
        </div>

        {mode === "supabase" ? (
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Ambiente Supabase remoto ativo. Utilize a autenticação configurada para sua família.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--vita-subtle)] p-4 text-xs text-[var(--vita-text-secondary)]">
              <p className="flex items-center gap-1.5 font-semibold text-[var(--vita-text-primary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--vita-positive-text)]" />
                <span>Sessão Local Segura (Cookie HTTP-only)</span>
              </p>
              <p className="mt-1">
                {authenticated
                  ? "Sessão ativa. Você pode trocar de integrante para validar permissões e privacidade familiar ou encerrar a sessão."
                  : "Sessão encerrada. Escolha um integrante ativo para entrar."}
              </p>
            </div>

            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label htmlFor="auth-member" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                  Integrante da família
                </label>
                <select
                  id="auth-member"
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.userId}>
                      {m.displayName} ({m.role} · {m.status})
                    </option>
                  ))}
                </select>
              </div>

              {error ? (
                <p role="alert" className="rounded-xl bg-[var(--vita-risk)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-risk-text)]">
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={busy || !selectedId}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
              >
                <LogIn className="h-4 w-4" />
                <span>Entrar no painel</span>
              </button>
            </form>

            {authenticated ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--vita-border)] py-2.5 text-xs font-semibold text-[var(--vita-text-secondary)] hover:bg-[var(--vita-subtle)]"
              >
                <LogOut className="h-4 w-4" />
                <span>Encerrar sessão (Logout)</span>
              </button>
            ) : null}
          </div>
        )}
      </div>
    </main>
  );
}
