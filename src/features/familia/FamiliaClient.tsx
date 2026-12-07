"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Shield, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import type { HouseholdRole } from "@/domain/types";
import type { SerializedDashboard } from "@/lib/dashboard-types";

const ROLE_DESC: Record<HouseholdRole, string> = {
  owner: "Titular — controle integral do espaço familiar e membros.",
  partner: "Parceiro(a) — gestão completa compartilhada, respeitando dados pessoais.",
  member: "Integrante — registra e gerencia movimentações permitidas.",
  viewer: "Observador — somente leitura dos dados compartilhados.",
};

export function FamiliaClient({ initialData }: { initialData: SerializedDashboard }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<"partner" | "member" | "viewer">("partner");
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch("/api/dashboard", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as SerializedDashboard);
    router.refresh();
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/household", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName, role }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(body.error ?? "Erro ao adicionar integrante.");
      return;
    }
    setDisplayName("");
    await refresh();
  }

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Família &amp; Permissões</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Cooperação financeira com privacidade explícita: registros marcados como pessoais nunca vazam para totais ou gráficos de outro integrante.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
            <h2 className="flex items-center gap-2 font-display text-base font-bold">
              <Users className="h-4 w-4 text-[var(--vita-brand)]" />
              <span>Integrantes ativos</span>
            </h2>
            <ul className="mt-4 space-y-3">
              {data.members.map((m) => (
                <li key={m.id} className="rounded-2xl bg-[var(--vita-subtle)] p-3.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{m.displayName}</span>
                    <span className="rounded-full bg-[var(--vita-surface)] px-2.5 py-0.5 text-xs font-medium uppercase">
                      {m.role}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--vita-text-secondary)]">{ROLE_DESC[m.role]}</p>
                </li>
              ))}
            </ul>
          </section>

          <form
            onSubmit={handleAddMember}
            className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4"
          >
            <h2 className="flex items-center gap-2 font-display text-base font-bold">
              <Shield className="h-4 w-4 text-[var(--vita-brand)]" />
              <span>Adicionar integrante</span>
            </h2>
            <div>
              <label htmlFor="mem-name" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Nome
              </label>
              <input
                id="mem-name"
                type="text"
                required
                placeholder="Ex: Parceiro(a)"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="mem-role" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                Papel no espaço familiar
              </label>
              <select
                id="mem-role"
                value={role}
                onChange={(e) => setRole(e.target.value as "partner" | "member" | "viewer")}
                className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="partner">Partner (Gestão compartilhada)</option>
                <option value="member">Member (Lançamentos)</option>
                <option value="viewer">Viewer (Somente leitura)</option>
              </select>
            </div>
            {error ? <p className="text-xs text-[var(--vita-risk-text)]">{error}</p> : null}
            <button
              type="submit"
              className="w-full rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
            >
              Convidar / Adicionar
            </button>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
