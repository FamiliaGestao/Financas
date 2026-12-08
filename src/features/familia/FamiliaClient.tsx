"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { KeyRound, Shield, UserCheck, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import type { HouseholdRole } from "@/domain/types";
import type { SerializedDashboard } from "@/lib/dashboard-types";

interface InvitationSummary {
  id: string;
  inviteCode: string;
  displayName: string;
  role: string;
  status: string;
  expiresAt: string;
}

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
  const [inviteEmail, setInviteEmail] = useState("");
  const [role, setRole] = useState<"partner" | "member" | "viewer">("partner");
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [inviteNameInput, setInviteNameInput] = useState("");
  const [generatedInviteCode, setGeneratedInviteCode] = useState<string | null>(null);
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);
  const [mode, setMode] = useState<"local" | "supabase">("local");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshHousehold() {
    const [dashRes, hhRes] = await Promise.all([
      fetch("/api/dashboard", { cache: "no-store" }),
      fetch("/api/household", { cache: "no-store" }),
    ]);
    if (dashRes.ok) setData((await dashRes.json()) as SerializedDashboard);
    if (hhRes.ok) {
      const hh = (await hhRes.json()) as {
        mode?: "local" | "supabase";
        invitations?: InvitationSummary[];
      };
      if (hh.mode) setMode(hh.mode);
      if (Array.isArray(hh.invitations)) setInvitations(hh.invitations);
    }
    router.refresh();
  }

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/household", { cache: "no-store" });
      if (!res.ok) return;
      const hh = (await res.json()) as {
        mode?: "local" | "supabase";
        invitations?: InvitationSummary[];
      };
      if (hh.mode) setMode(hh.mode);
      if (Array.isArray(hh.invitations)) setInvitations(hh.invitations);
    })();
  }, []);

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setGeneratedInviteCode(null);
    const res = await fetch("/api/household", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_invite", displayName, role, email: mode === "supabase" ? inviteEmail : undefined }),
    });
    const body = (await res.json()) as { error?: string; inviteCode?: string };
    if (!res.ok) {
      setError(body.error ?? "Erro ao adicionar integrante.");
      return;
    }
    setDisplayName("");
    setInviteEmail("");
    if (body.inviteCode) {
      setGeneratedInviteCode(body.inviteCode);
      setNotice("Convite gerado com validade de 7 dias. Compartilhe o código com o integrante.");
    } else {
      setNotice("Integrante adicionado ao espaço familiar.");
    }
    await refreshHousehold();
  }

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await fetch("/api/household", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "accept_invite",
        inviteCode: inviteCodeInput,
        displayName: inviteNameInput.trim() || undefined,
      }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(body.error ?? "Erro ao aceitar convite.");
      return;
    }
    setInviteCodeInput("");
    setInviteNameInput("");
    setNotice("Convite aceito com sucesso! Você agora faz parte da família.");
    await refreshHousehold();
  }

  async function handleUpdateMember(
    memberId: string,
    nextRole: "partner" | "member" | "viewer",
    nextStatus: "active" | "revoked",
  ) {
    setError(null);
    setNotice(null);
    const res = await fetch("/api/household", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, role: nextRole, status: nextStatus }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(body.error ?? "Erro ao atualizar integrante.");
      return;
    }
    setNotice(nextStatus === "revoked" ? "Acesso do integrante revogado." : "Papel atualizado.");
    await refreshHousehold();
  }

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Família &amp; Permissões</h1>
          <Link href="/acessos" className="mt-3 inline-flex rounded-lg border border-[var(--vita-border)] px-3 py-2 text-xs font-semibold">Abrir Gestão de Acessos</Link>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Cooperação financeira com privacidade explícita: registros marcados como pessoais nunca vazam para totais ou gráficos de outro integrante.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <h2 className="flex items-center gap-2 font-display text-base font-bold">
              <Users className="h-4 w-4 text-[var(--vita-brand)]" />
              <span>Integrantes da família</span>
            </h2>
            <ul className="space-y-3">
              {data.members.map((m) => (
                <li key={m.id} className="rounded-2xl bg-[var(--vita-subtle)] p-3.5 text-sm space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold">{m.displayName}</span>
                      <span className="ml-2 text-xs text-[var(--vita-text-secondary)]">({m.status})</span>
                    </div>
                    <span className="rounded-full bg-[var(--vita-surface)] px-2.5 py-0.5 text-xs font-medium uppercase">
                      {m.role}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--vita-text-secondary)]">{ROLE_DESC[m.role]}</p>
                  {m.role !== "owner" ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        aria-label={`Papel de ${m.displayName}`}
                        value={m.role}
                        onChange={(e) =>
                          handleUpdateMember(
                            m.id,
                            e.target.value as "partner" | "member" | "viewer",
                            m.status === "revoked" ? "revoked" : "active",
                          )
                        }
                        className="rounded-lg border border-[var(--vita-border)] bg-[var(--vita-surface)] px-2 py-1 text-xs"
                      >
                        <option value="partner">Partner</option>
                        <option value="member">Member</option>
                        <option value="viewer">Viewer</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateMember(
                            m.id,
                            m.role as "partner" | "member" | "viewer",
                            m.status === "revoked" ? "active" : "revoked",
                          )
                        }
                        className="rounded-lg border border-[var(--vita-border)] bg-[var(--vita-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--vita-text-secondary)] hover:bg-[var(--vita-canvas)]"
                      >
                        {m.status === "revoked" ? "Reativar" : "Revogar acesso"}
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>

            {invitations.length > 0 ? (
              <div className="pt-2 border-t border-[var(--vita-border)] space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--vita-text-secondary)]">
                  Convites gerados
                </h3>
                <ul className="space-y-2">
                  {invitations.map((inv) => (
                    <li
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--vita-subtle)] px-3 py-2 text-xs"
                    >
                      <span>
                        <strong>{inv.displayName}</strong> · {inv.role} · <code className="font-mono">{inv.inviteCode}</code>
                      </span>
                      <span className="rounded-full bg-[var(--vita-surface)] px-2 py-0.5 uppercase">{inv.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <div className="space-y-6">
            <form
              onSubmit={handleAddMember}
              className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4"
            >
              <h2 className="flex items-center gap-2 font-display text-base font-bold">
                <Shield className="h-4 w-4 text-[var(--vita-brand)]" />
                <span>{mode === "supabase" ? "Gerar convite familiar" : "Adicionar integrante"}</span>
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
              {mode === "supabase" ? <label className="block text-xs font-semibold">E-mail autorizado<input type="email" required value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm" /></label> : null}
              {generatedInviteCode ? (
                <div className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-subtle)] p-3 text-xs">
                  <p className="font-semibold flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-[var(--vita-brand)]" />
                    <span>Código de convite:</span>
                    <code className="font-mono select-all">{generatedInviteCode}</code>
                  </p>
                </div>
              ) : null}
              {error ? <p className="text-xs text-[var(--vita-risk-text)]">{error}</p> : null}
              {notice ? <p className="text-xs text-[var(--vita-positive-text)]">{notice}</p> : null}
              <button
                type="submit"
                className="w-full rounded-xl bg-[var(--vita-brand)] py-2.5 text-sm font-semibold text-[var(--vita-on-brand)]"
              >
                Convidar / Adicionar
              </button>
            </form>

            {mode === "supabase" ? (
              <form
                onSubmit={handleAcceptInvite}
                className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4"
              >
                <h2 className="flex items-center gap-2 font-display text-base font-bold">
                  <UserCheck className="h-4 w-4 text-[var(--vita-brand)]" />
                  <span>Aceitar convite de outra família</span>
                </h2>
                <div>
                  <label htmlFor="inv-code" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                    Código de convite
                  </label>
                  <input
                    id="inv-code"
                    type="text"
                    required
                    placeholder="Ex: VITA-A1B2C3D4E5"
                    value={inviteCodeInput}
                    onChange={(e) => setInviteCodeInput(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="inv-name" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">
                    Seu nome na família (opcional)
                  </label>
                  <input
                    id="inv-name"
                    type="text"
                    placeholder="Ex: Cônjuge"
                    value={inviteNameInput}
                    onChange={(e) => setInviteNameInput(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-subtle)] py-2.5 text-sm font-semibold text-[var(--vita-text-primary)]"
                >
                  Aceitar convite
                </button>
              </form>
            ) : null}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
