"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { DataNatureBadge } from "@/components/DataNatureBadge";
import type { BudgetPeriodType, DebtType, PaymentMethod, ScenarioType } from "@/domain/types";
import type { ForecastHorizonDays, ForecastScenario } from "@/engines/cffe/cash-flow";
import { formatCentsStrBrl, formatIsoDatePtBr } from "@/lib/format";
import type { SerializedPlanningOverview } from "@/lib/planning-types";

type PlanningTab = "budgets" | "cashflow" | "debts" | "cost_of_living" | "simulator" | "closure";

const TABS: Array<{ id: PlanningTab; label: string }> = [
  { id: "budgets", label: "Orçamentos" },
  { id: "cashflow", label: "Fluxo Futuro" },
  { id: "debts", label: "Dívidas" },
  { id: "cost_of_living", label: "Custo de Vida" },
  { id: "simulator", label: "Simulador & Compra" },
  { id: "closure", label: "Fechamento" },
];

const PURCHASE_CLASS_LABELS: Record<string, string> = {
  compatible: "Compatível com o planejamento",
  compatible_with_adjustments: "Compatível mediante ajustes",
  postpone_suggested: "Adiamento sugerido",
  relevant_financial_risk: "Risco financeiro relevante",
  insufficient_data: "Dados insuficientes",
};

export function PlanejamentoClient({ initialData }: { initialData: SerializedPlanningOverview }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [tab, setTab] = useState<PlanningTab>("budgets");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Orçamento
  const [budgetName, setBudgetName] = useState("Orçamento Mensal");
  const [periodType, setPeriodType] = useState<BudgetPeriodType>("monthly");
  const [plannedIncome, setPlannedIncome] = useState("7000,00");
  const [safetyMargin, setSafetyMargin] = useState("350,00");
  const [envCatId, setEnvCatId] = useState("cat-supermercado");
  const [envAmount, setEnvAmount] = useState("1200,00");
  const [seasonalName, setSeasonalName] = useState("");
  const [seasonalMonth, setSeasonalMonth] = useState(1);
  const [seasonalAmount, setSeasonalAmount] = useState("");

  // Fluxo de caixa
  const [horizonDays, setHorizonDays] = useState<ForecastHorizonDays>(30);
  const [scenario, setScenario] = useState<ForecastScenario>("realistic");

  // Dívidas
  const [debtCreditor, setDebtCreditor] = useState("");
  const [debtType, setDebtType] = useState<DebtType>("loan");
  const [debtBalance, setDebtBalance] = useState("");
  const [debtRate, setDebtRate] = useState("2.5");
  const [debtInstallment, setDebtInstallment] = useState("");
  const [debtDueDay, setDebtDueDay] = useState("15");

  // Simulador & Podemos comprar
  const [simName, setSimName] = useState("Compra notebook");
  const [simType, setSimType] = useState<ScenarioType>("installment_purchase");
  const [simAmount, setSimAmount] = useState("3600,00");
  const [simInstallments, setSimInstallments] = useState(6);
  const [simResult, setSimResult] = useState<Record<string, unknown> | null>(null);

  const [buyItem, setBuyItem] = useState("Geladeira nova");
  const [buyAmount, setBuyAmount] = useState("2400,00");
  const [buyMethod, setBuyMethod] = useState<PaymentMethod>("credit_card");
  const [buyInstallments, setBuyInstallments] = useState(6);
  const [buyUrgency, setBuyUrgency] = useState<"immediate" | "soon" | "flexible">("soon");
  const [buyNecessity, setBuyNecessity] = useState<"essential" | "important" | "desire">("important");
  const [buyResult, setBuyResult] = useState<{
    classification: string;
    reasons: string[];
    alternatives: string[];
    firstMonthImpactCents: string;
  } | null>(null);

  // Fechamento
  const [reopenReason, setReopenReason] = useState("");

  async function refresh(nextHorizon = horizonDays, nextScenario = scenario) {
    const res = await fetch(`/api/budgets?horizonDays=${nextHorizon}&scenario=${nextScenario}`, {
      cache: "no-store",
    });
    if (res.ok) {
      setData((await res.json()) as SerializedPlanningOverview);
    }
    router.refresh();
  }

  async function handleCreateBudget(e: React.FormEvent, approveImmediately: boolean) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const cat = data.categories.find((c) => c.id === envCatId);
    const [curYear, curMonth] = data.today.split("-").map(Number);

    const res = await fetch("/api/budgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_budget",
        name: budgetName,
        periodType,
        periodYear: curYear,
        periodMonth: periodType === "annual" ? null : curMonth,
        plannedIncomeInput: plannedIncome,
        safetyMarginInput: safetyMargin,
        approveImmediately,
        envelopes: [
          {
            categoryId: envCatId,
            envelopeName: cat?.name ?? "Supermercado",
            plannedInput: envAmount,
            isContinuous: true,
          },
        ],
      }),
    });
    const body = (await res.json()) as { error?: string; version?: number; status?: string };
    if (!res.ok) {
      setError(body.error ?? "Erro ao salvar orçamento.");
      return;
    }
    setFeedback(`Orçamento versão v${body.version} salvo (${body.status}).`);
    await refresh();
  }

  async function handleApproveBudget(budgetId: string) {
    setError(null);
    const res = await fetch("/api/budgets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ budgetId }),
    });
    if (res.ok) {
      setFeedback("Orçamento aprovado e integrado ao SafeToSpend V2.");
      await refresh();
    }
  }

  async function handleAddSeasonal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/budgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_seasonal",
        seasonal: {
          name: seasonalName,
          expectedMonth: seasonalMonth,
          expectedAmountInput: seasonalAmount,
        },
      }),
    });
    if (res.ok) {
      setSeasonalName("");
      setSeasonalAmount("");
      setFeedback("Evento sazonal registrado com provisão mensal.");
      await refresh();
    }
  }

  async function handleCreateDebt(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/debts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        creditor: debtCreditor,
        debtType,
        currentBalanceInput: debtBalance,
        monthlyInterestPercent: debtRate ? Number(debtRate.replace(",", ".")) : null,
        installmentAmountInput: debtInstallment || undefined,
        dueDay: debtDueDay ? Number(debtDueDay) : null,
      }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(body.error ?? "Erro ao cadastrar dívida.");
      return;
    }
    setDebtCreditor("");
    setDebtBalance("");
    setDebtInstallment("");
    setFeedback("Dívida registrada e incluída nos comparativos Avalanche/Bola de Neve.");
    await refresh();
  }

  async function handleRunWhatIf(saveScenario: boolean) {
    setError(null);
    const res = await fetch("/api/simulator", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "what_if",
        name: simName,
        scenarioType: simType,
        amountInput: simAmount,
        installmentCount: simInstallments,
        saveScenario,
      }),
    });
    const body = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      setError(String(body.error ?? "Erro na simulação."));
      return;
    }
    setSimResult(body);
    if (saveScenario) {
      setFeedback("Cenário simulado salvo sem alterar dados reais.");
      await refresh();
    }
  }

  async function handleCanBuy(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/simulator", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "can_buy",
        itemName: buyItem,
        amountInput: buyAmount,
        paymentMethod: buyMethod,
        installmentCount: buyInstallments,
        urgency: buyUrgency,
        necessity: buyNecessity,
        creditCardId: data.creditCards[0]?.id,
      }),
    });
    const body = (await res.json()) as typeof buyResult & { error?: string };
    if (!res.ok) {
      setError(body.error ?? "Erro ao avaliar compra.");
      return;
    }
    setBuyResult(body);
  }

  async function handleCloseMonth() {
    setError(null);
    const [y, m] = data.today.split("-").map(Number);
    const res = await fetch("/api/closures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cycleYear: y, cycleMonth: m }),
    });
    const body = (await res.json()) as { error?: string; version?: number; isReconciled?: boolean };
    if (!res.ok) {
      setError(body.error ?? "Erro ao fechar mês.");
      return;
    }
    setFeedback(
      `Fechamento mensal v${body.version} gerado (${body.isReconciled ? "conciliado" : "com pendências de conciliação"}).`,
    );
    await refresh();
  }

  async function handleReopenClosure(closureId: string) {
    setError(null);
    const res = await fetch("/api/closures", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ closureId, reason: reopenReason || "Revisão solicitada" }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(body.error ?? "Erro ao reabrir.");
      return;
    }
    setReopenReason("");
    setFeedback("Fechamento reaberto de forma auditada.");
    await refresh();
  }

  const chartData = data.cashFlowForecast.timeline.map((p) => ({
    date: p.date.slice(5),
    saldoReais: Number(BigInt(p.closingBalanceCents)) / 100,
  }));

  return (
    <AppShell householdName={data.householdName} isDemoData={data.isDemoData}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">Central de Planejamento</h1>
            <p className="text-sm text-[var(--vita-text-secondary)]">
              Orçamentos adaptativos, fluxo futuro (7–365d), dívidas, custo de vida, simulações e fechamento mensal.
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)] px-4 py-2 text-xs">
            <span className="text-[var(--vita-text-secondary)]">SafeToSpend mês: </span>
            <strong className="font-display text-sm tabular-nums">
              {formatCentsStrBrl(data.safeToSpend.untilEndOfMonthCents)}
            </strong>
          </div>
        </div>

        {/* Navegação de Abas */}
        <div role="tablist" aria-label="Módulos de planejamento" className="flex flex-wrap gap-1.5 rounded-2xl bg-[var(--vita-subtle)] p-1.5">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === item.id
                  ? "bg-[var(--vita-surface)] text-[var(--vita-text-primary)] shadow-xs"
                  : "text-[var(--vita-text-secondary)] hover:text-[var(--vita-text-primary)]"
              }`}
            >
              {item.label}
            </button>
          ))}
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

        {/* ABA 1: ORÇAMENTOS */}
        {tab === "budgets" ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <form
              onSubmit={(e) => handleCreateBudget(e, true)}
              className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3.5"
            >
              <h2 className="font-display text-base font-bold">Novo orçamento / revisão</h2>
              <div>
                <label htmlFor="bud-name" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Nome</label>
                <input
                  id="bud-name"
                  type="text"
                  value={budgetName}
                  onChange={(e) => setBudgetName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="bud-period" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Período</label>
                  <select
                    id="bud-period"
                    value={periodType}
                    onChange={(e) => setPeriodType(e.target.value as BudgetPeriodType)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                  >
                    <option value="monthly">Mensal</option>
                    <option value="quarterly">Trimestral</option>
                    <option value="annual">Anual</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="bud-inc" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Renda prevista</label>
                  <input
                    id="bud-inc"
                    type="text"
                    value={plannedIncome}
                    onChange={(e) => setPlannedIncome(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="bud-cat" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Envelope principal</label>
                  <select
                    id="bud-cat"
                    value={envCatId}
                    onChange={(e) => setEnvCatId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
                  >
                    {data.categories.filter((c) => c.kind === "expense").map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="bud-env-val" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Limite envelope</label>
                  <input
                    id="bud-env-val"
                    type="text"
                    value={envAmount}
                    onChange={(e) => setEnvAmount(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="bud-margin" className="block text-xs font-semibold text-[var(--vita-text-secondary)]">Margem de segurança (R$)</label>
                <input
                  id="bud-margin"
                  type="text"
                  value={safetyMargin}
                  onChange={(e) => setSafetyMargin(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[var(--vita-brand)] py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
                >
                  Aprovar orçamento
                </button>
                <button
                  type="button"
                  onClick={(e) => handleCreateBudget(e, false)}
                  className="rounded-xl bg-[var(--vita-subtle)] px-3 py-2 text-xs font-semibold"
                >
                  Rascunho
                </button>
              </div>
            </form>

            <div className="space-y-4 lg:col-span-2">
              <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold">Envelopes do período</h2>
                  <DataNatureBadge nature={data.budget.evaluation.isApproved ? "planned" : "estimated"} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
                  <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                    <p className="text-[var(--vita-text-secondary)]">Planejado</p>
                    <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                      {formatCentsStrBrl(data.budget.evaluation.totalPlannedExpensesCents)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                    <p className="text-[var(--vita-text-secondary)]">Realizado</p>
                    <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                      {formatCentsStrBrl(data.budget.evaluation.totalRealizedExpensesCents)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                    <p className="text-[var(--vita-text-secondary)]">Folga orçamentária</p>
                    <p className="mt-0.5 font-display text-base font-bold tabular-nums text-[var(--vita-positive-text)]">
                      {data.budget.evaluation.approvedBudgetSlackCents !== null
                        ? formatCentsStrBrl(data.budget.evaluation.approvedBudgetSlackCents)
                        : "Não aprovado"}
                    </p>
                  </div>
                </div>

                {data.budget.evaluation.envelopes.length === 0 ? (
                  <p className="mt-4 text-xs text-[var(--vita-text-secondary)]">
                    Nenhum envelope ativo neste mês. Crie ou aprove um orçamento ao lado.
                  </p>
                ) : (
                  <ul className="mt-4 space-y-2.5 text-xs">
                    {data.budget.evaluation.envelopes.map((env) => (
                      <li key={env.categoryId} className="rounded-2xl border border-[var(--vita-border)] p-3">
                        <div className="flex justify-between font-semibold">
                          <span>{env.envelopeName}</span>
                          <span className="tabular-nums">
                            {formatCentsStrBrl(env.realizedCents)} / {formatCentsStrBrl(env.plannedCents)}
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--vita-text-secondary)]">
                          Restante: <strong className="tabular-nums">{formatCentsStrBrl(env.remainingCents)}</strong> · Projeção:{" "}
                          <span className="tabular-nums">{formatCentsStrBrl(env.projectedEndCents)}</span>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                {data.budget.allBudgets.some((b) => b.status === "draft") ? (
                  <div className="mt-4 space-y-2 border-t border-[var(--vita-border)] pt-3">
                    <p className="text-xs font-semibold">Rascunhos aguardando aprovação</p>
                    {data.budget.allBudgets
                      .filter((b) => b.status === "draft")
                      .map((b) => (
                        <div key={b.id} className="flex items-center justify-between text-xs">
                          <span>{b.name} (v{b.version})</span>
                          <button
                            type="button"
                            onClick={() => handleApproveBudget(b.id)}
                            className="rounded-lg bg-[var(--vita-brand)] px-3 py-1 font-semibold text-[var(--vita-on-brand)]"
                          >
                            Aprovar versão
                          </button>
                        </div>
                      ))}
                  </div>
                ) : null}
              </section>

              {/* Provisões Sazonais */}
              <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5">
                <h2 className="font-display text-base font-bold">Despesas Sazonais (IPVA, IPTU, Seguros)</h2>
                <form onSubmit={handleAddSeasonal} className="mt-3 flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Ex: IPVA"
                    value={seasonalName}
                    onChange={(e) => setSeasonalName(e.target.value)}
                    className="min-w-[140px] flex-1 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    max={12}
                    aria-label="Mês previsto"
                    value={seasonalMonth}
                    onChange={(e) => setSeasonalMonth(Number(e.target.value))}
                    className="w-20 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs tabular-nums"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Valor anual (R$)"
                    value={seasonalAmount}
                    onChange={(e) => setSeasonalAmount(e.target.value)}
                    className="w-32 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs tabular-nums"
                  />
                  <button type="submit" className="rounded-xl bg-[var(--vita-brand)] px-3 py-1.5 text-xs font-semibold text-[var(--vita-on-brand)]">
                    Adicionar
                  </button>
                </form>
                {data.budget.seasonalEvents.length > 0 ? (
                  <ul className="mt-3 space-y-1.5 text-xs">
                    {data.budget.seasonalEvents.map((s) => (
                      <li key={s.id} className="flex justify-between">
                        <span>{s.name} (mês {s.expectedMonth})</span>
                        <span className="tabular-nums">
                          {formatCentsStrBrl(s.expectedAmountCents)} ({formatCentsStrBrl(s.monthlyProvisionCents)}/mês provisão)
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            </div>
          </div>
        ) : null}

        {/* ABA 2: FLUXO DE CAIXA FUTURO */}
        {tab === "cashflow" ? (
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold">Fluxo de Caixa Preditivo</h2>
                <DataNatureBadge nature="projected" />
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Horizonte"
                  value={horizonDays}
                  onChange={(e) => {
                    const h = Number(e.target.value) as ForecastHorizonDays;
                    setHorizonDays(h);
                    void refresh(h, scenario);
                  }}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs"
                >
                  {[7, 30, 60, 90, 180, 365].map((d) => (
                    <option key={d} value={d}>{d} dias</option>
                  ))}
                </select>
                <select
                  aria-label="Cenário"
                  value={scenario}
                  onChange={(e) => {
                    const s = e.target.value as ForecastScenario;
                    setScenario(s);
                    void refresh(horizonDays, s);
                  }}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs"
                >
                  <option value="conservative">Conservador</option>
                  <option value="realistic">Realista</option>
                  <option value="optimistic">Otimista</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                <p className="text-[var(--vita-text-secondary)]">Saldo inicial</p>
                <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                  {formatCentsStrBrl(data.cashFlowForecast.startingBalanceCents)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                <p className="text-[var(--vita-text-secondary)]">Saldo final projetado</p>
                <p className="mt-0.5 font-display text-base font-bold tabular-nums text-[var(--vita-projection-text)]">
                  {formatCentsStrBrl(data.cashFlowForecast.projectedEndBalanceCents)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                <p className="text-[var(--vita-text-secondary)]">Menor saldo no horizonte</p>
                <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                  {formatCentsStrBrl(data.cashFlowForecast.minProjectedBalanceCents)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-3">
                <p className="text-[var(--vita-text-secondary)]">Dias em risco</p>
                <p className="mt-0.5 font-display text-base font-bold tabular-nums text-[var(--vita-risk-text)]">
                  {data.cashFlowForecast.riskDaysCount}
                </p>
              </div>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <ReferenceLine y={0} stroke="#EF4444" strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="saldoReais" stroke="#2F65F5" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <p className="text-[11px] text-[var(--vita-text-secondary)]">
              {data.cashFlowForecast.meta.assumptions[0]}
            </p>
          </section>
        ) : null}

        {/* ABA 3: DÍVIDAS */}
        {tab === "debts" ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <form
              onSubmit={handleCreateDebt}
              className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3"
            >
              <h2 className="font-display text-base font-bold">Cadastrar dívida</h2>
              <input
                type="text"
                required
                placeholder="Credor (ex: Banco X)"
                value={debtCreditor}
                onChange={(e) => setDebtCreditor(e.target.value)}
                className="w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
              <select
                aria-label="Tipo de dívida"
                value={debtType}
                onChange={(e) => setDebtType(e.target.value as DebtType)}
                className="w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              >
                <option value="loan">Empréstimo</option>
                <option value="financing">Financiamento</option>
                <option value="card_revolving">Rotativo cartão</option>
                <option value="installment_renegotiation">Renegociação</option>
              </select>
              <input
                type="text"
                required
                placeholder="Saldo devedor (R$)"
                value={debtBalance}
                onChange={(e) => setDebtBalance(e.target.value)}
                className="w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm tabular-nums"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Juros % a.m."
                  value={debtRate}
                  onChange={(e) => setDebtRate(e.target.value)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-2 text-xs tabular-nums"
                />
                <input
                  type="text"
                  placeholder="Parcela (R$)"
                  value={debtInstallment}
                  onChange={(e) => setDebtInstallment(e.target.value)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-2 text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={1}
                  max={31}
                  placeholder="Dia"
                  value={debtDueDay}
                  onChange={(e) => setDebtDueDay(e.target.value)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
              <button type="submit" className="w-full rounded-xl bg-[var(--vita-brand)] py-2.5 text-xs font-semibold text-[var(--vita-on-brand)]">
                Adicionar dívida
              </button>
            </form>

            <div className="space-y-4 lg:col-span-2">
              <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3">
                <h2 className="font-display text-base font-bold">Comparativo Avalanche vs Bola de Neve</h2>
                <p className="text-xs text-[var(--vita-text-secondary)]">
                  Saldo devedor total:{" "}
                  <strong className="tabular-nums text-[var(--vita-text-primary)]">
                    {formatCentsStrBrl(data.debts.report.totalDebtBalanceCents)}
                  </strong>
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-2xl bg-[var(--vita-subtle)] p-4">
                    <p className="font-semibold">Avalanche (maiores juros primeiro)</p>
                    <p className="mt-1">Prazo: <strong>{data.debts.report.avalanche.monthsToDebtFree} meses</strong></p>
                    <p>Juros estimados: <strong className="tabular-nums">{formatCentsStrBrl(data.debts.report.avalanche.totalInterestPaidCents)}</strong></p>
                  </div>
                  <div className="rounded-2xl bg-[var(--vita-subtle)] p-4">
                    <p className="font-semibold">Bola de Neve (menores saldos primeiro)</p>
                    <p className="mt-1">Prazo: <strong>{data.debts.report.snowball.monthsToDebtFree} meses</strong></p>
                    <p>Juros estimados: <strong className="tabular-nums">{formatCentsStrBrl(data.debts.report.snowball.totalInterestPaidCents)}</strong></p>
                  </div>
                </div>
                <p className="text-xs text-[var(--vita-text-secondary)]">{data.debts.report.recommendedStrategyNote}</p>
              </section>
            </div>
          </div>
        ) : null}

        {/* ABA 4: CUSTO DE VIDA */}
        {tab === "cost_of_living" ? (
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Custo de Vida (CLE)</h2>
              <DataNatureBadge nature={data.costOfLiving.meta.dataNature} />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-4">
                <p className="text-xs text-[var(--vita-text-secondary)]">Custo mínimo de vida</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums">
                  {formatCentsStrBrl(data.costOfLiving.minimumMonthlyCostCents)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-4">
                <p className="text-xs text-[var(--vita-text-secondary)]">Custo equilibrado</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[var(--vita-positive-text)]">
                  {formatCentsStrBrl(data.costOfLiving.balancedMonthlyCostCents)}
                </p>
              </div>
              <div className="rounded-2xl bg-[var(--vita-subtle)] p-4">
                <p className="text-xs text-[var(--vita-text-secondary)]">Padrão atual observado</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums">
                  {formatCentsStrBrl(data.costOfLiving.currentStandardMonthlyCostCents)}
                </p>
              </div>
            </div>
            <div className="text-xs text-[var(--vita-text-secondary)] space-y-1">
              <p>Renda necessária para padrão desejado: <strong className="tabular-nums">{formatCentsStrBrl(data.costOfLiving.requiredIncomeForDesiredStandardCents)}</strong></p>
              <p>Renda necessária realizando projetos ativos: <strong className="tabular-nums">{formatCentsStrBrl(data.costOfLiving.requiredIncomeWithProjectsCents)}</strong></p>
            </div>
          </section>
        ) : null}

        {/* ABA 5: SIMULADOR & PODEMOS COMPRAR */}
        {tab === "simulator" ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Simulador E se? */}
            <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3">
              <h2 className="font-display text-base font-bold">Simulador &quot;E se?&quot; (Não destrutivo)</h2>
              <input
                type="text"
                aria-label="Nome do cenário"
                value={simName}
                onChange={(e) => setSimName(e.target.value)}
                className="w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  aria-label="Tipo de cenário"
                  value={simType}
                  onChange={(e) => setSimType(e.target.value as ScenarioType)}
                  className="col-span-2 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs"
                >
                  <option value="installment_purchase">Compra parcelada</option>
                  <option value="cash_purchase">Compra à vista</option>
                  <option value="income_loss">Perda de renda</option>
                  <option value="income_increase">Aumento de renda</option>
                  <option value="expense_reduction">Redução de despesas</option>
                  <option value="emergency">Emergência</option>
                </select>
                <input
                  type="text"
                  aria-label="Valor cenário"
                  value={simAmount}
                  onChange={(e) => setSimAmount(e.target.value)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs tabular-nums"
                />
              </div>
              <input
                type="number"
                min={1}
                max={60}
                aria-label="Parcelas simulação"
                value={simInstallments}
                onChange={(e) => setSimInstallments(Number(e.target.value))}
                className="w-28 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-1.5 text-xs tabular-nums"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleRunWhatIf(false)}
                  className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
                >
                  Simular impacto
                </button>
                <button
                  type="button"
                  onClick={() => handleRunWhatIf(true)}
                  className="rounded-xl bg-[var(--vita-subtle)] px-4 py-2 text-xs font-semibold"
                >
                  Simular e salvar
                </button>
              </div>
              {simResult ? (
                <div className="rounded-2xl bg-[var(--vita-subtle)] p-3.5 text-xs space-y-1">
                  <p className="font-semibold">
                    SafeToSpend após cenário:{" "}
                    <span className="tabular-nums">
                      {formatCentsStrBrl(
                        (simResult.simulated as { safeToSpendEndOfMonthCents: string }).safeToSpendEndOfMonthCents,
                      )}
                    </span>
                  </p>
                  <p>
                    Menor saldo 90d:{" "}
                    <span className="tabular-nums">
                      {formatCentsStrBrl(
                        (simResult.simulated as { minCash90DaysCents: string }).minCash90DaysCents,
                      )}
                    </span>
                  </p>
                  <p>{(simResult.alternatives as string[])[0]}</p>
                </div>
              ) : null}
            </section>

            {/* Podemos Comprar? */}
            <form
              onSubmit={handleCanBuy}
              className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-3"
            >
              <h2 className="font-display text-base font-bold">Podemos Comprar?</h2>
              <input
                type="text"
                aria-label="Produto ou serviço"
                value={buyItem}
                onChange={(e) => setBuyItem(e.target.value)}
                className="w-full rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  aria-label="Valor compra"
                  value={buyAmount}
                  onChange={(e) => setBuyAmount(e.target.value)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-3 py-2 text-xs tabular-nums"
                />
                <select
                  aria-label="Forma de pagamento"
                  value={buyMethod}
                  onChange={(e) => setBuyMethod(e.target.value as PaymentMethod)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-2 text-xs"
                >
                  <option value="credit_card">Cartão</option>
                  <option value="pix">PIX / À vista</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={48}
                  aria-label="Parcelas compra"
                  value={buyInstallments}
                  onChange={(e) => setBuyInstallments(Number(e.target.value))}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Urgência"
                  value={buyUrgency}
                  onChange={(e) => setBuyUrgency(e.target.value as typeof buyUrgency)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-2 text-xs"
                >
                  <option value="immediate">Urgente</option>
                  <option value="soon">Em breve</option>
                  <option value="flexible">Flexível</option>
                </select>
                <select
                  aria-label="Necessidade"
                  value={buyNecessity}
                  onChange={(e) => setBuyNecessity(e.target.value as typeof buyNecessity)}
                  className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-canvas)] px-2.5 py-2 text-xs"
                >
                  <option value="essential">Essencial</option>
                  <option value="important">Importante</option>
                  <option value="desire">Desejo</option>
                </select>
              </div>
              <button
                type="submit"
                className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
              >
                Avaliar compra
              </button>

              {buyResult ? (
                <div className="rounded-2xl bg-[var(--vita-subtle)] p-3.5 text-xs space-y-1">
                  <p className="font-bold">
                    {PURCHASE_CLASS_LABELS[buyResult.classification] ?? buyResult.classification}
                  </p>
                  <p>
                    Impacto inicial:{" "}
                    <span className="tabular-nums">{formatCentsStrBrl(buyResult.firstMonthImpactCents)}</span>
                  </p>
                  {buyResult.reasons.map((r) => (
                    <p key={r}>• {r}</p>
                  ))}
                  {buyResult.alternatives.map((a) => (
                    <p key={a} className="text-[var(--vita-text-secondary)]">→ {a}</p>
                  ))}
                </div>
              ) : null}
            </form>
          </div>
        ) : null}

        {/* ABA 6: FECHAMENTO MENSAL */}
        {tab === "closure" ? (
          <section className="rounded-3xl border border-[var(--vita-border)] bg-[var(--vita-surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold">Fechamento Mensal Guiado</h2>
                <p className="text-xs text-[var(--vita-text-secondary)]">
                  Gera snapshot versionado e verifica diferenças de conciliação antes de considerar o mês conciliado.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseMonth}
                className="rounded-xl bg-[var(--vita-brand)] px-4 py-2 text-xs font-semibold text-[var(--vita-on-brand)]"
              >
                Gerar fechamento do mês
              </button>
            </div>

            {data.closures.length === 0 ? (
              <p className="text-xs text-[var(--vita-text-secondary)]">Nenhum fechamento mensal registrado ainda.</p>
            ) : (
              <ul className="space-y-3">
                {data.closures.map((c) => (
                  <li key={c.id} className="rounded-2xl bg-[var(--vita-subtle)] p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        {String(c.cycleMonth).padStart(2, "0")}/{c.cycleYear} · Versão {c.version} · Status: {c.status}
                      </span>
                      <DataNatureBadge nature={c.isReconciled ? "realized" : "unreconciled"} />
                    </div>
                    <p>
                      Diferença de conciliação: <strong className="tabular-nums">{formatCentsStrBrl(c.reconciliationDiffCents)}</strong>
                      {c.closedAt ? ` · Fechado em ${formatIsoDatePtBr(c.closedAt.slice(0, 10))}` : ""}
                    </p>
                    {c.status === "closed" ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="Motivo para reabertura auditada"
                          value={reopenReason}
                          onChange={(e) => setReopenReason(e.target.value)}
                          className="min-w-[200px] flex-1 rounded-xl border border-[var(--vita-border)] bg-[var(--vita-surface)] px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleReopenClosure(c.id)}
                          className="rounded-xl border border-[var(--vita-border)] bg-[var(--vita-surface)] px-3 py-1.5 font-semibold"
                        >
                          Reabrir fechamento
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}
