import Link from "next/link";
import { isSupabaseServerConfigured } from "@/security/supabase/server";

export default function LoginPage() {
  const remoteConfigured = isSupabaseServerConfigured();

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--vita-canvas)] p-4">
      <div className="w-full max-w-md rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vita-brand)] font-display text-lg font-bold text-[var(--vita-on-brand)]">
            V
          </span>
          <div>
            <h1 className="font-display text-lg font-bold">VITA Finance</h1>
            <p className="text-xs text-[var(--vita-text-secondary)]">Acesso seguro</p>
          </div>
        </div>

        {!remoteConfigured ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl bg-[var(--vita-subtle)] p-4 text-xs text-[var(--vita-text-secondary)]">
              <p className="font-semibold text-[var(--vita-text-primary)]">Ambiente Local (Ciclo A)</p>
              <p className="mt-1">
                As variáveis de projeto Supabase remoto ainda não foram configuradas em <code>.env.local</code>. O sistema está operando com armazenamento local isolado para validação do Ciclo A.
              </p>
            </div>
            <Link
              href="/"
              className="block w-full rounded-xl bg-[var(--vita-brand)] py-3 text-center text-sm font-semibold text-[var(--vita-on-brand)]"
            >
              Continuar no painel local
            </Link>
          </div>
        ) : (
          <p className="mt-5 text-sm text-[var(--vita-text-secondary)]">
            Autenticação Supabase configurada. Utilize as rotas de sessão configuradas para acessar sua família.
          </p>
        )}
      </div>
    </main>
  );
}
