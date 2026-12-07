import { minCents, multiplyByBps, type Cents } from "@/domain/money";
import type {
  CreditCardStatement,
  Debt,
  FinancialGoal,
  FinancialTransaction,
  IncomeSource,
  Installment,
  RecurringTransaction,
  SeasonalEvent,
} from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import { expandRecurrencesInWindow } from "@/engines/fce/recurrence";
import type { AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";

export const CFFE_VERSION = "cffe-v1.0.0";

export type ForecastHorizonDays = 7 | 30 | 60 | 90 | 180 | 365;
export type ForecastScenario = "conservative" | "realistic" | "optimistic" | "custom";

export interface DailyCashFlowPoint {
  date: string;
  inflowsCents: Cents;
  outflowsCents: Cents;
  closingBalanceCents: Cents;
  isRiskDay: boolean;
  events: string[];
}

export interface CashFlowForecastReport {
  horizonDays: ForecastHorizonDays;
  scenario: ForecastScenario;
  startDate: string;
  endDate: string;
  startingBalanceCents: Cents;
  projectedEndBalanceCents: Cents;
  minProjectedBalanceCents: Cents;
  minProjectedDate: string;
  riskDaysCount: number;
  firstRiskDate: string | null;
  totalProjectedInflowsCents: Cents;
  totalProjectedOutflowsCents: Cents;
  timeline: DailyCashFlowPoint[];
}

export interface CashFlowForecastInput {
  today: string;
  horizonDays: ForecastHorizonDays;
  scenario?: ForecastScenario;
  /** Multiplicador em bps para receitas variáveis/incertas no cenário custom (ex: 8000 = 80%) */
  customVariableIncomeFactorBps?: bigint;
  /** Multiplicador em bps para despesas flexíveis no cenário custom */
  customExpenseFactorBps?: bigint;
  accounts: readonly AccountWithBalance[];
  statements: readonly CreditCardStatement[];
  installments: readonly Installment[];
  transactions: readonly FinancialTransaction[];
  incomeSources: readonly IncomeSource[];
  recurrences: readonly RecurringTransaction[];
  debts?: readonly Debt[];
  goals?: readonly FinancialGoal[];
  seasonalEvents?: readonly SeasonalEvent[];
  traceId?: string;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function enumerateMonthDaysForDay(startDate: string, endDate: string, dayOfMonth: number): string[] {
  const result: string[] = [];
  const [sy, sm] = startDate.split("-").map(Number);
  const [ey, em] = endDate.split("-").map(Number);
  let cursorY = sy!;
  let cursorM = sm!;

  while (cursorY < ey! || (cursorY === ey! && cursorM <= em!)) {
    const lastDay = new Date(Date.UTC(cursorY, cursorM, 0)).getUTCDate();
    const clamped = Math.min(dayOfMonth, lastDay);
    const iso = `${String(cursorY).padStart(4, "0")}-${String(cursorM).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
    if (iso >= startDate && iso <= endDate) {
      result.push(iso);
    }
    cursorM += 1;
    if (cursorM > 12) {
      cursorM = 1;
      cursorY += 1;
    }
  }
  return result;
}

/**
 * Motor de Fluxo de Caixa Preditivo (M06 — CFFE) para horizontes de 7 a 365 dias.
 */
export function computeCashFlowForecast(input: CashFlowForecastInput): EngineResult<CashFlowForecastReport> {
  const {
    today,
    horizonDays,
    scenario = "realistic",
    customVariableIncomeFactorBps = 10_000n,
    customExpenseFactorBps = 10_000n,
    accounts,
    statements,
    installments,
    transactions,
    incomeSources,
    recurrences,
    debts = [],
    goals = [],
    seasonalEvents = [],
    traceId = `cffe-${horizonDays}-${scenario}`,
  } = input;

  const endDate = addDaysIso(today, horizonDays - 1);

  const startingBalanceCents = accounts
    .filter((a) => !a.isArchived && a.accountKind !== "reserve" && !a.isProtected)
    .reduce((acc, a) => acc + a.calculatedBalanceCents, 0n);

  const variableIncomeFactorBps =
    scenario === "conservative"
      ? 0n
      : scenario === "realistic"
        ? 7500n
        : scenario === "optimistic"
          ? 10_000n
          : customVariableIncomeFactorBps;

  const expenseFactorBps =
    scenario === "conservative"
      ? 10_500n
      : scenario === "realistic"
        ? 10_000n
        : scenario === "optimistic"
          ? 9500n
          : customExpenseFactorBps;

  const dayMap = new Map<string, { inflows: Cents; outflows: Cents; events: string[] }>();
  for (let i = 0; i < horizonDays; i += 1) {
    dayMap.set(addDaysIso(today, i), { inflows: 0n, outflows: 0n, events: [] });
  }

  const pushEvent = (date: string, delta: Cents, label: string) => {
    const slot = dayMap.get(date);
    if (!slot) return;
    if (delta >= 0n) slot.inflows += delta;
    else slot.outflows += -delta;
    slot.events.push(label);
  };

  // Transações planejadas futuras
  for (const t of transactions) {
    if (t.status !== "planned") continue;
    const d = t.dueDate ?? t.purchaseDate;
    if (d < today || d > endDate) continue;
    if (t.kind === "income") {
      const eligible =
        t.dataStatus === "confirmed"
          ? t.amountCents
          : multiplyByBps(t.amountCents, variableIncomeFactorBps);
      pushEvent(d, eligible, `${t.description} (previsto)`);
    } else if (t.kind === "expense" || t.kind === "fee_or_interest" || t.kind === "debt_principal") {
      pushEvent(d, -t.amountCents, t.description);
    }
  }

  // Faturas com saldo remanescente
  const billedStatementKeys = new Set<string>();
  for (const st of statements) {
    const rem = st.totalCents > st.paidCents ? st.totalCents - st.paidCents : 0n;
    billedStatementKeys.add(st.id);
    if (rem > 0n && st.dueDate >= today && st.dueDate <= endDate) {
      pushEvent(st.dueDate, -rem, `Fatura ${String(st.cycleMonth).padStart(2, "0")}/${st.cycleYear}`);
    }
  }

  // Parcelas futuras ainda não somadas em faturas acima
  for (const inst of installments) {
    if (inst.status === "reversed" || inst.status === "paid") continue;
    if (inst.statementId && billedStatementKeys.has(inst.statementId)) continue;
    if (inst.dueDate >= today && inst.dueDate <= endDate) {
      pushEvent(inst.dueDate, -inst.amountCents, `Parcela ${inst.installmentNumber}/${inst.totalInstallments}`);
    }
  }

  // Recorrências ativas
  const materializedRecIds = new Set(
    transactions.filter((t) => t.recurringId && t.status !== "cancelled" && t.status !== "reversed").map((t) => t.recurringId!),
  );
  for (const occ of expandRecurrencesInWindow(recurrences, today, endDate)) {
    if (materializedRecIds.has(occ.recurringId)) continue;
    if (occ.kind === "income") {
      pushEvent(occ.dueDate, occ.amountCents, `${occ.description} (recorrente)`);
    } else if (!occ.creditCardId) {
      const adj = multiplyByBps(occ.amountCents, expenseFactorBps);
      pushEvent(occ.dueDate, -adj, `${occ.description} (recorrente)`);
    }
  }

  // Fontes de renda
  for (const src of incomeSources) {
    if (!src.isActive || !src.expectedDay || !src.defaultAmountCents || src.defaultAmountCents <= 0n) continue;
    const factor =
      src.classification === "fixed" && src.predictability === "high" && src.dataStatus === "confirmed"
        ? 10_000n
        : variableIncomeFactorBps;
    if (factor === 0n) continue;
    const amt = multiplyByBps(src.defaultAmountCents, factor);
    for (const dt of enumerateMonthDaysForDay(today, endDate, src.expectedDay)) {
      pushEvent(dt, amt, `${src.name} (renda prevista)`);
    }
  }

  // Dívidas ativas
  for (const debt of debts) {
    if (debt.status !== "active" || !debt.installmentAmountCents || !debt.dueDay || debt.currentBalanceCents <= 0n) {
      continue;
    }
    let remainingBal = debt.currentBalanceCents;
    for (const dt of enumerateMonthDaysForDay(today, endDate, debt.dueDay)) {
      if (remainingBal <= 0n) break;
      const pmt = minCents(debt.installmentAmountCents, remainingBal);
      pushEvent(dt, -pmt, `Parcela ${debt.creditor}`);
      remainingBal -= pmt;
    }
  }

  // Aportes mensais planejados para metas ativas (dia 10 por padrão)
  for (const goal of goals) {
    if (goal.status !== "active" || !goal.plannedMonthlyContributionCents || goal.plannedMonthlyContributionCents <= 0n) {
      continue;
    }
    for (const dt of enumerateMonthDaysForDay(today, endDate, 10)) {
      pushEvent(dt, -goal.plannedMonthlyContributionCents, `Aporte meta: ${goal.name}`);
    }
  }

  // Eventos sazonais anuais/pontuais
  for (const ev of seasonalEvents) {
    if (!ev.isActive) continue;
    const dates = Array.from(dayMap.keys()).filter((d) => {
      const [, m, day] = d.split("-").map(Number);
      return m === ev.expectedMonth && day === 15;
    });
    for (const dt of dates) {
      pushEvent(dt, -ev.expectedAmountCents, `Evento sazonal: ${ev.name}`);
    }
  }

  const timeline: DailyCashFlowPoint[] = [];
  let running = startingBalanceCents;
  let minProjectedBalanceCents = running;
  let minProjectedDate = today;
  let riskDaysCount = 0;
  let firstRiskDate: string | null = null;
  let totalProjectedInflowsCents = 0n;
  let totalProjectedOutflowsCents = 0n;

  for (const [date, slot] of dayMap.entries()) {
    // Ordem conservadora no mesmo dia: saídas checadas antes das entradas
    const afterOutflow = running - slot.outflows;
    const closing = afterOutflow + slot.inflows;
    const dayMin = afterOutflow < closing ? afterOutflow : closing;
    const isRiskDay = dayMin < 0n;

    if (dayMin < minProjectedBalanceCents) {
      minProjectedBalanceCents = dayMin;
      minProjectedDate = date;
    }
    if (isRiskDay) {
      riskDaysCount += 1;
      if (firstRiskDate === null) firstRiskDate = date;
    }

    totalProjectedInflowsCents += slot.inflows;
    totalProjectedOutflowsCents += slot.outflows;

    timeline.push({
      date,
      inflowsCents: slot.inflows,
      outflowsCents: slot.outflows,
      closingBalanceCents: closing,
      isRiskDay,
      events: slot.events,
    });
    running = closing;
  }

  return {
    meta: {
      engineId: "cffe.cash-flow",
      version: CFFE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: "projected",
      coverageRatio: incomeSources.length > 0 ? 0.9 : 0.6,
      assumptions: [
        `Cenário "${scenario}" com fator de renda variável em ${(Number(variableIncomeFactorBps) / 100).toFixed(0)}% e despesas recorrentes em ${(Number(expenseFactorBps) / 100).toFixed(0)}%.`,
        "No mesmo dia, saídas são consideradas antes de entradas para detectar gargalos intramês.",
      ],
      limitations: [
        "Projeções heurísticas baseadas em compromissos cadastrados; não representam garantia de fluxo.",
      ],
      traceId,
    },
    data: {
      horizonDays,
      scenario,
      startDate: today,
      endDate,
      startingBalanceCents,
      projectedEndBalanceCents: running,
      minProjectedBalanceCents,
      minProjectedDate,
      riskDaysCount,
      firstRiskDate,
      totalProjectedInflowsCents,
      totalProjectedOutflowsCents,
      timeline,
    },
  };
}
