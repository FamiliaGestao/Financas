"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import type { AssetType, ValuationMethod } from "@/domain/types";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import type { SerializedPlanningOverview } from "@/lib/planning-types";

export function ObjetivosClient({ initialData }: { initialData: SerializedPlanningOverview }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reserva & Meta
  const [reserveName, setReserveName] = useState("");
  const [reserveBal, setReserveBal] = useState("");
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalMonthly, setGoalMonthly] = useState("");
  const [goalDeadline, setGoalDeadline] = useState("");

  // Alocação
  const [allocReserveId, setAllocReserveId] = useState(data.goals.reserves[0]?.id ?? "");
  const [allocGoalId, setAllocGoalId] = useState(data.goals.report.goals[0]?.goalId ?? "");
  const [allocAmount, setAllocAmount] = useState("");

  // RFPE
  const [rfpeName, setRfpeName] = useState("Viagem em família");
  const [rfpeTarget, setRfpeTarget] = useState("20000,00");
  const [rfpeMonths, setRfpeMonths] = useState(24);
  const [rfpeResult, setRfpeResult] = useState<{
    requiredMonthlySavingCents: string;
    monthlyGapCents: string;
    probableMonthsAtCurrentCapacity: number | null;
    isFeasibleAtCurrentPace: boolean;
    impactsOtherGoalsNote: string;
    options: Array<{ kind: string; title: string; description: string; feasible: boolean }>;
  } | null>(null);

  // Patrimônio (WEE)
  const [assetName, setAssetName] = useState("");
  const [assetType, setAssetType] = useState<AssetType>("vehicle");
  const [assetVal, setAssetVal] = useState("");
  const [assetSource, setAssetSource] = useState("Tabela FIPE");

  async function refresh() {
    const res = await fetch("/api/budgets", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as SerializedPlanningOverview);
    router.refresh();
  }

  async function handleCreateReserve(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_reserve", name: reserveName, balanceInput: reserveBal }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) return setError(body.error ?? "Erro ao criar reserva.");
    setReserveName("");
    setReserveBal("");
    setFeedback("Reserva protegida criada.");
    await refresh();
  }

  async function handleCreateGoal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_goal",
        name: goalName,
        targetInput: goalTarget,
        plannedMonthlyInput: goalMonthly || undefined,
        deadlineDate: goalDeadline || undefined,
      }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) return setError(body.error ?? "Erro ao criar meta.");
    setGoalName("");
    setGoalTarget("");
    setGoalMonthly("");
    setFeedback("Objetivo cadastrado.");
    await refresh();
  }

  async function handleAllocate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "allocate",
        reserveId: allocReserveId || data.goals.reserves[0]?.id,
        goalId: allocGoalId || data.goals.report.goals[0]?.goalId,
        amountInput: allocAmount,
      }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) return setError(body.error ?? "Erro na alocação.");
    setAllocAmount("");
    setFeedback("Recursos alocados com proteção contra dupla alocação.");
    await refresh();
  }

  async function handleReversePlan(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reverse_plan",
        name: rfpeName,
        targetInput: rfpeTarget,
        desiredMonths: rfpeMonths,
      }),
    });
    const body = (await res.json()) as typeof rfpeResult & { error?: string };
    if (!res.ok) return setError(body.error ?? "Erro no planejamento reverso.");
    setRfpeResult(body);
  }

  async function handleCreateAsset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const method: ValuationMethod = assetType === "vehicle" ? "fipe" : "manual_informed";
    const res = await fetch("/api/wealth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: assetName,
        assetType,
        valuationInput: assetVal,
        valuationDate: data.today,
        valuationSource: assetSource,
        valuationMethod: method,
        isEstimated: true,
      }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) return setError(body.error ?? "Erro ao registrar bem.");
    setAssetName("");
    setAssetVal("");
    setFeedback("Bem patrimonial registrado (identificado como valor estimado ilíquido).");
    await refresh();
  }

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Objetivos, Reservas &amp; Patrimônio</h1>
          <p className="text-sm text-[var(--vita-text-secondary)]">
            Acompanhe projetos sem dupla alocação de reservas, simule planejamento reverso e monitore seu patrimônio líquido.
          </p>
        </div>

        {feedback ? (
          <p className="rounded-2xl bg-[var(--vita-positive)]/10 px-4 py-2.5 text-xs font-semibold text-[var(--vita-positive-text)]">
            {feedback}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-2xl bg-[var(--vita-risk)]/10 px-4 py-2.5 text-xs font-semibold text-[var(--vita-risk-text)]">
            {error}
          </p>
        ) : null}

        {/* Reservas & Metas */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <h2 className="font-display text-base font-bold">Reservas Protegidas</h2>
            <form onSubmit={handleCreateReserve} className="flex flex-wrap gap-2">
              <input
                type="text"
                required
                placeholder="Nome da reserva"
                value={reserveName}
                onChange={(e) => setReserveName(e.target.value)}
                className="min-w-[140px] flex-1 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Saldo (R$)"
                value={reserveBal}
                onChange={(e) => setReserveBal(e.target.value)}
                className="w-28 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs tabular-nums"
              />
              <button type="submit" className="rounded-xl bg-[var(--vita-brand)] px-3 py-2 text-xs font-semibold text-[var(--vita-on-brand)]">
                Criar reserva
              </button>
            </form>

            {data.goals.reserves.length === 0 ? (
              <p className="text-xs text-[var(--vita-text-secondary)]">Nenhuma reserva cadastrada.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {data.goals.reserves.map((r) => (
                  <li key={r.id} className="flex justify-between rounded-2xl bg-[var(--vita-subtle)] px-3.5 py-2.5">
                    <span><strong>{r.name}</strong></span>
                    <span className="tabular-nums">
                      Livre: <strong>{formatCentsStrBrl(r.availableCents)}</strong> / Total: {formatCentsStrBrl(r.balanceCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {data.goals.reserves.length > 0 && data.goals.report.goals.length > 0 ? (
              <form onSubmit={handleAllocate} className="flex flex-wrap gap-2 border-t border-[var(--vita-border)] pt-3">
                <select
                  aria-label="Reserva origem"
                  value={allocReserveId || data.goals.reserves[0]?.id || ""}
                  onChange={(e) => setAllocReserveId(e.target.value)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-1.5 text-xs"
                >
                  {data.goals.reserves.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                <select
                  aria-label="Meta destino"
                  value={allocGoalId || data.goals.report.goals[0]?.goalId || ""}
                  onChange={(e) => setAllocGoalId(e.target.value)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-1.5 text-xs"
                >
                  {data.goals.report.goals.map((g) => (
                    <option key={g.goalId} value={g.goalId}>{g.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Alocar (R$)"
                  value={allocAmount}
                  onChange={(e) => setAllocAmount(e.target.value)}
                  className="w-24 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-1.5 text-xs tabular-nums"
                />
                <button type="submit" className="rounded-xl bg-[var(--vita-brand)] px-3 py-1.5 text-xs font-semibold text-[var(--vita-on-brand)]">
                  Alocar
                </button>
              </form>
            ) : null}
          </section>

          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <h2 className="font-display text-base font-bold">Projetos &amp; Metas</h2>
            <form onSubmit={handleCreateGoal} className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                placeholder="Nome do projeto"
                value={goalName}
                onChange={(e) => setGoalName(e.target.value)}
                className="col-span-2 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Meta (R$)"
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs tabular-nums"
              />
              <input
                type="text"
                placeholder="Aporte mensal (R$)"
                value={goalMonthly}
                onChange={(e) => setGoalMonthly(e.target.value)}
                className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs tabular-nums"
              />
              <input
                type="date"
                aria-label="Prazo da meta"
                value={goalDeadline}
                onChange={(e) => setGoalDeadline(e.target.value)}
                className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-xl bg-[var(--vita-brand)] px-3 py-2 text-xs font-semibold text-[var(--vita-on-brand)]">
                Criar meta
              </button>
            </form>

            {data.goals.report.goals.length === 0 ? (
              <p className="text-xs text-[var(--vita-text-secondary)]">Nenhum objetivo cadastrado.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {data.goals.report.goals.map((g) => (
                  <li key={g.goalId} className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                    <div className="flex justify-between font-semibold">
                      <span>{g.name} ({g.progressPercent.toFixed(0)}%)</span>
                      <span className="tabular-nums">
                        {formatCentsStrBrl(g.accumulatedCents)} / {formatCentsStrBrl(g.targetCents)}
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--vita-text-secondary)]">
                      Viabilidade: <strong>{g.viability}</strong>
                      {g.requiredMonthlyContributionCents
                        ? ` · Necessário/mês: ${formatCentsStrBrl(g.requiredMonthlyContributionCents)}`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Planejamento Reverso & Patrimônio Líquido */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3">
            <h2 className="font-display text-base font-bold">Planejamento Reverso (RFPE)</h2>
            <form onSubmit={handleReversePlan} className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                aria-label="Objetivo reverso"
                value={rfpeName}
                onChange={(e) => setRfpeName(e.target.value)}
                className="col-span-3 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                aria-label="Valor objetivo"
                value={rfpeTarget}
                onChange={(e) => setRfpeTarget(e.target.value)}
                className="col-span-2 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs tabular-nums"
              />
              <input
                type="number"
                min={1}
                max={600}
                aria-label="Meses desejados"
                value={rfpeMonths}
                onChange={(e) => setRfpeMonths(Number(e.target.value))}
                className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs tabular-nums"
              />
              <button type="submit" className="col-span-3 rounded-xl bg-[var(--vita-brand)] py-2 text-xs font-semibold text-[var(--vita-on-brand)]">
                Calcular plano reverso
              </button>
            </form>
            {rfpeResult ? (
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-3.5 text-xs space-y-1.5">
                <p>
                  Economia mensal necessária:{" "}
                  <strong className="tabular-nums">{formatCentsStrBrl(rfpeResult.requiredMonthlySavingCents)}</strong>
                </p>
                <p>
                  Diferença mensal:{" "}
                  <strong className="tabular-nums">{formatCentsStrBrl(rfpeResult.monthlyGapCents)}</strong>
                </p>
                <p className="text-[var(--vita-text-secondary)]">{rfpeResult.impactsOtherGoalsNote}</p>
                <ul className="space-y-1 pt-1">
                  {rfpeResult.options.slice(0, 3).map((opt) => (
                    <li key={opt.kind}>• <strong>{opt.title}:</strong> {opt.description}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Evolução Patrimonial (WEE)</h2>
              <DataNatureBadge nature={data.wealth.meta.dataNature} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                <p className="text-[var(--vita-text-secondary)]">Ativos</p>
                <p className="font-display text-base font-bold tabular-nums">{formatCentsStrBrl(data.wealth.report.totalAssetsCents)}</p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                <p className="text-[var(--vita-text-secondary)]">Passivos</p>
                <p className="font-display text-base font-bold tabular-nums text-[var(--vita-risk-text)]">
                  {formatCentsStrBrl(data.wealth.report.totalLiabilitiesCents)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                <p className="text-[var(--vita-text-secondary)]">Patrimônio líquido</p>
                <p className="font-display text-base font-bold tabular-nums text-[var(--vita-positive-text)]">
                  {formatCentsStrBrl(data.wealth.report.netWorthCents)}
                </p>
              </div>
            </div>

            <form onSubmit={handleCreateAsset} className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                placeholder="Bem (ex: Veículo)"
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs"
              />
              <select
                aria-label="Tipo de ativo"
                value={assetType}
                onChange={(e) => setAssetType(e.target.value as AssetType)}
                className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-1.5 text-xs"
              >
                <option value="vehicle">Veículo</option>
                <option value="real_estate">Imóvel</option>
                <option value="financial_investment">Investimento</option>
                <option value="equipment">Equipamento</option>
              </select>
              <input
                type="text"
                required
                placeholder="Valor estimado (R$)"
                value={assetVal}
                onChange={(e) => setAssetVal(e.target.value)}
                className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs tabular-nums"
              />
              <input
                type="text"
                required
                placeholder="Origem (ex: FIPE)"
                value={assetSource}
                onChange={(e) => setAssetSource(e.target.value)}
                className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs"
              />
              <button type="submit" className="col-span-2 rounded-xl bg-[var(--vita-brand)] py-2 text-xs font-semibold text-[var(--vita-on-brand)]">
                Registrar bem patrimonial
              </button>
            </form>

            {data.wealth.assets.length > 0 ? (
              <ul className="space-y-1.5 text-xs">
                {data.wealth.assets.map((a) => (
                  <li key={a.id} className="flex justify-between">
                    <span>{a.name} ({a.valuationSource}, {formatIsoDatePtBr(a.valuationDate)})</span>
                    <strong className="tabular-nums">{formatCentsStrBrl(a.currentValuationCents)}</strong>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
