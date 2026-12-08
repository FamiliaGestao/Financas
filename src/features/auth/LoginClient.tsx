"use client";

import { useState } from "react";
import { FinanceBrandMark } from "@/components/FinanceBrandMark";
import { FinanceThemeToggle } from "@/components/FinanceThemeToggle";
import { useRouter } from "next/navigation";
import { KeyRound, LogIn, LogOut, ShieldCheck, UserPlus } from "lucide-react";
import type { HouseholdMember } from "@/domain/types";
import { createSupabaseBrowserClient } from "@/security/supabase/client";

export function LoginClient({
  authenticated,
  currentUserId,
  mode,
  members,
  initialMode,
  callbackError,
}: {
  authenticated: boolean;
  currentUserId: string | null;
  mode: "local" | "supabase";
  members: HouseholdMember[];
  initialMode?: "recovery";
  callbackError?: string;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(currentUserId ?? members[0]?.userId ?? "");
  const [authTab, setAuthTab] = useState<"signin" | "signup" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    callbackError ? "Link de autenticação inválido ou expirado. Solicite um novo acesso." : null,
  );
  const [busy, setBusy] = useState(false);

  async function handleSupabaseSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      if (authTab === "signin") {
        const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
        if (signInErr) throw new Error(signInErr.message);
        router.push("/");
        router.refresh();
        return;
      }
      if (authTab === "signup") {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
            data: { full_name: fullName.trim() || email.split("@")[0] },
          },
        });
        if (signUpErr) throw new Error(signUpErr.message);
        if (data.session) {
          router.push("/");
          router.refresh();
        } else {
          setNotice("Conta criada! Confirme o seu e-mail pelo link enviado antes de entrar.");
        }
        return;
      }
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=/login?mode=recovery`,
      });
      if (resetErr) throw new Error(resetErr.message);
      setNotice("Link de redefinição enviado para o seu e-mail.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na autenticação remota.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateRecoveredPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updErr) throw new Error(updErr.message);
      setNotice("Senha redefinida com sucesso! Redirecionando...");
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível redefinir a senha.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSupabaseLogout() {
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      await fetch("/api/auth", { method: "DELETE" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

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
          <FinanceBrandMark size={42} />
          <div>
            <h1 className="text-xl font-black tracking-tight">Stravix <span className="font-normal opacity-85">Finance</span></h1>
            <p className="text-xs text-[var(--vita-text-secondary)]">Controle de sessão e acesso</p>
          </div>
          <div className="ml-auto"><FinanceThemeToggle compact /></div>
        </div>

        {mode === "supabase" ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--vita-subtle)] p-4 text-xs text-[var(--vita-text-secondary)]">
              <p className="flex items-center gap-1.5 font-semibold text-[var(--vita-text-primary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--vita-positive-text)]" />
                <span>Autenticação Remota (Supabase Auth)</span>
              </p>
              <p className="mt-1">
                {authenticated
                  ? "Sessão remota autenticada. Você pode acessar o painel ou encerrar sua sessão."
                  : "Entre com seu e-mail e senha, crie uma conta familiar ou recupere seu acesso."}
              </p>
            </div>

            {authenticated && initialMode === "recovery" ? (
              <form onSubmit={handleUpdateRecoveredPassword} className="space-y-3">
                <div>
                  <label htmlFor="auth-new-password" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                    Nova senha
                  </label>
                  <input
                    id="auth-new-password"
                    type="password"
                    required
                    minLength={6}
                    placeholder="Mínimo 6 caracteres"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                  />
                </div>
                {error ? (
                  <p role="alert" className="rounded-xl bg-[var(--vita-risk)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-risk-text)]">
                    {error}
                  </p>
                ) : null}
                {notice ? (
                  <p role="status" className="rounded-xl bg-[var(--vita-positive)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-positive-text)]">
                    {notice}
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Salvar nova senha</span>
                </button>
              </form>
            ) : authenticated ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => router.push("/")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Ir para o painel</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSupabaseLogout}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--vita-border)] py-2.5 text-xs font-semibold text-[var(--vita-text-secondary)] hover:bg-[var(--vita-subtle)]"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Encerrar sessão (Logout)</span>
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--vita-subtle)] p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab("signin");
                      setError(null);
                      setNotice(null);
                    }}
                    className={`rounded-lg py-1.5 ${authTab === "signin" ? "bg-[var(--vita-surface)] text-[var(--vita-text-primary)] shadow-xs" : "text-[var(--vita-text-secondary)]"}`}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab("signup");
                      setError(null);
                      setNotice(null);
                    }}
                    className={`rounded-lg py-1.5 ${authTab === "signup" ? "bg-[var(--vita-surface)] text-[var(--vita-text-primary)] shadow-xs" : "text-[var(--vita-text-secondary)]"}`}
                  >
                    Criar conta
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab("reset");
                      setError(null);
                      setNotice(null);
                    }}
                    className={`rounded-lg py-1.5 ${authTab === "reset" ? "bg-[var(--vita-surface)] text-[var(--vita-text-primary)] shadow-xs" : "text-[var(--vita-text-secondary)]"}`}
                  >
                    Recuperar
                  </button>
                </div>

                <form onSubmit={handleSupabaseSubmit} className="space-y-3">
                  {authTab === "signup" ? (
                    <div>
                      <label htmlFor="auth-fullname" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                        Nome completo
                      </label>
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        placeholder="Ex: Maria Silva"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                      />
                    </div>
                  ) : null}

                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                      E-mail
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      placeholder="voce@exemplo.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                    />
                  </div>

                  {authTab !== "reset" ? (
                    <div>
                      <label htmlFor="auth-password" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                        Senha
                      </label>
                      <input
                        id="auth-password"
                        type="password"
                        required
                        minLength={6}
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                      />
                    </div>
                  ) : null}

                  {error ? (
                    <p role="alert" className="rounded-xl bg-[var(--vita-risk)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-risk-text)]">
                      {error}
                    </p>
                  ) : null}

                  {notice ? (
                    <p role="status" className="rounded-xl bg-[var(--vita-positive)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-positive-text)]">
                      {notice}
                    </p>
                  ) : null}

                  <button
                    type="submit"
                    disabled={busy}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
                  >
                    {authTab === "signup" ? <UserPlus className="h-4 w-4" /> : authTab === "reset" ? <KeyRound className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
                    <span>
                      {authTab === "signup"
                        ? "Criar conta familiar"
                        : authTab === "reset"
                          ? "Enviar link de recuperação"
                          : "Entrar no painel"}
                    </span>
                  </button>
                </form>
              </>
            )}
          </div>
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

            {authenticated && initialMode === "recovery" ? (
              <form onSubmit={handleUpdateRecoveredPassword} className="space-y-3">
                <div>
                  <label htmlFor="auth-new-password" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                    Nova senha
                  </label>
                  <input
                    id="auth-new-password"
                    type="password"
                    required
                    minLength={6}
                    placeholder="Mínimo 6 caracteres"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                  />
                </div>
                {error ? (
                  <p role="alert" className="rounded-xl bg-[var(--vita-risk)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-risk-text)]">
                    {error}
                  </p>
                ) : null}
                {notice ? (
                  <p role="status" className="rounded-xl bg-[var(--vita-positive)]/10 px-3 py-2 text-xs font-medium text-[var(--vita-positive-text)]">
                    {notice}
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Salvar nova senha</span>
                </button>
              </form>
            ) : authenticated ? (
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
