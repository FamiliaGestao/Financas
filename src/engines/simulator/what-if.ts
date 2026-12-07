import { maxCents, splitInstallments, type Cents } from "@/domain/money";
import type { ScenarioType } from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";
import { computeCashFlowForecast, type CashFlowForecastInput } from "@/engines/cffe/cash-flow";
import { computeSafeToSpend, type SafeToSpendInput } from "@/engines/safe-to-spend/safe-to-spend";

export const SIMULATOR_VERSION = "sim-v1.0.0";

export interface WhatIfScenarioInput {
  name: string;
  scenarioType: ScenarioType;
  amountCents: Cents;
  installmentCount?: number;
  monthlyImpactCents?: Cents;
  eventDate?: string;
  baselineSts: SafeToSpendInput;
  baselineCffe: Omit<CashFlowForecastInput, "horizonDays" | "scenario">;
  traceId?: string;
}

export interface WhatIfScenarioReport {
  scenarioName: string;
  scenarioType: ScenarioType;
  baseline: {
    safeToSpendEndOfMonthCents: Cents;
    minCash30DaysCents: Cents;
    minCash90DaysCents: Cents;
    projectedEnd90DaysCents: Cents;
    riskDays90Days: number;
  };
  simulated: {
    safeToSpendEndOfMonthCents: Cents;
    minCash30DaysCents: Cents;
    minCash90DaysCents: Cents;
    projectedEnd90DaysCents: Cents;
    riskDays90Days: number;
  };
  impact: {
    safeToSpendDeltaCents: Cents;
    minCash30DaysDeltaCents: Cents;
    minCash90DaysDeltaCents: Cents;
    recoveryMonthsEstimate: number | null;
    createsCashDeficitRisk: boolean;
  };
  alternatives: string[];
}

function addMonthsIso(dateIso: string, delta: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const total = y! * 12 + (m! - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}-${String(Math.min(d!, last)).padStart(2, "0")}`;
}

/**
 * Simulador de Decisões "E se?" (100% isolado e imutável em relação ao ledger real).
 */
export function runWhatIfSimulation(input: WhatIfScenarioInput): EngineResult<WhatIfScenarioReport> {
  const {
    name,
    scenarioType,
    amountCents,
    installmentCount = 1,
    monthlyImpactCents = 0n,
    eventDate = input.baselineSts.today,
    baselineSts,
    baselineCffe,
    traceId = `sim-${scenarioType}`,
  } = input;

  const baseSts = computeSafeToSpend(baselineSts);
  const base30 = computeCashFlowForecast({ ...baselineCffe, horizonDays: 30, scenario: "realistic" });
  const base90 = computeCashFlowForecast({ ...baselineCffe, horizonDays: 90, scenario: "realistic" });

  // Clonar arrays de entrada sem mutar o estado original
  const simTx = [...baselineSts.transactions];
  const simInstallments = [...baselineCffe.installments];
  const simRecurrences = [...baselineSts.recurrences];
  let simBudgetSlack = baselineSts.approvedBudgetSlackCents ?? null;

  if (scenarioType === "cash_purchase" || scenarioType === "emergency" || scenarioType === "travel") {
    simTx.push({
      id: "sim-tx-cash",
      householdId: "sim",
      kind: "expense",
      status: "planned",
      description: name,
      amountCents,
      purchaseDate: eventDate,
      dueDate: eventDate,
      paymentMethod: "pix",
      installmentCount: 1,
      dataStatus: "confirmed",
      visibility: "shared",
      ownerUserId: "sim",
      createdBy: "sim",
    });
    if (simBudgetSlack !== null) {
      simBudgetSlack = maxCents(0n, simBudgetSlack - amountCents);
    }
  } else if (scenarioType === "installment_purchase" || scenarioType === "new_financing") {
    const parts = splitInstallments(amountCents, Math.max(1, installmentCount));
    parts.forEach((part, idx) => {
      const due = addMonthsIso(eventDate, idx + 1);
      simInstallments.push({
        id: `sim-inst-${idx}`,
        householdId: "sim",
        transactionId: "sim-tx-inst",
        creditCardId: "sim-card",
        installmentNumber: idx + 1,
        totalInstallments: parts.length,
        amountCents: part,
        dueDate: due,
        status: "scheduled",
      });
      if (idx === 0) {
        simTx.push({
          id: "sim-tx-inst-m1",
          householdId: "sim",
          kind: "expense",
          status: "planned",
          description: `${name} (1/${parts.length})`,
          amountCents: part,
          purchaseDate: eventDate,
          dueDate: due,
          paymentMethod: "credit_card",
          installmentCount: 1,
          dataStatus: "confirmed",
          visibility: "shared",
          ownerUserId: "sim",
          createdBy: "sim",
        });
      }
    });
    if (simBudgetSlack !== null) {
      simBudgetSlack = maxCents(0n, simBudgetSlack - (parts[0] ?? 0n));
    }
  } else if (scenarioType === "income_loss") {
    const loss = monthlyImpactCents > 0n ? monthlyImpactCents : amountCents;
    for (let m = 0; m < 3; m += 1) {
      simTx.push({
        id: `sim-loss-${m}`,
        householdId: "sim",
        kind: "expense",
        status: "planned",
        description: "Impacto perda de renda",
        amountCents: loss,
        purchaseDate: addMonthsIso(eventDate, m),
        dueDate: addMonthsIso(eventDate, m),
        paymentMethod: "other",
        installmentCount: 1,
        dataStatus: "confirmed",
        visibility: "shared",
        ownerUserId: "sim",
        createdBy: "sim",
      });
    }
  } else if (scenarioType === "income_increase") {
    const gain = monthlyImpactCents > 0n ? monthlyImpactCents : amountCents;
    simRecurrences.push({
      id: "sim-gain",
      householdId: "sim",
      kind: "income",
      description: name,
      amountCents: gain,
      frequency: "monthly",
      nextDueDate: eventDate,
      visibility: "shared",
      ownerUserId: "sim",
      isActive: true,
    });
  } else if (scenarioType === "expense_reduction") {
    const saving = monthlyImpactCents > 0n ? monthlyImpactCents : amountCents;
    simRecurrences.push({
      id: "sim-save",
      householdId: "sim",
      kind: "income",
      description: `Economia simulada: ${name}`,
      amountCents: saving,
      frequency: "monthly",
      nextDueDate: eventDate,
      visibility: "shared",
      ownerUserId: "sim",
      isActive: true,
    });
    if (simBudgetSlack !== null) {
      simBudgetSlack = simBudgetSlack + saving;
    }
  } else if (scenarioType === "debt_payoff" || scenarioType === "goal_contribution_increase") {
    simTx.push({
      id: "sim-out",
      householdId: "sim",
      kind: scenarioType === "debt_payoff" ? "debt_principal" : "expense",
      status: "planned",
      description: name,
      amountCents,
      purchaseDate: eventDate,
      dueDate: eventDate,
      paymentMethod: "pix",
      installmentCount: 1,
      dataStatus: "confirmed",
      visibility: "shared",
      ownerUserId: "sim",
      createdBy: "sim",
    });
  }

  const simSts = computeSafeToSpend({
    ...baselineSts,
    transactions: simTx,
    recurrences: simRecurrences,
    approvedBudgetSlackCents: simBudgetSlack,
  });
  const sim30 = computeCashFlowForecast({
    ...baselineCffe,
    transactions: simTx,
    installments: simInstallments,
    recurrences: simRecurrences,
    horizonDays: 30,
    scenario: "realistic",
  });
  const sim90 = computeCashFlowForecast({
    ...baselineCffe,
    transactions: simTx,
    installments: simInstallments,
    recurrences: simRecurrences,
    horizonDays: 90,
    scenario: "realistic",
  });

  const createsCashDeficitRisk =
    sim30.data.minProjectedBalanceCents < 0n || sim90.data.minProjectedBalanceCents < 0n;

  const monthlyNet30 = sim30.data.totalProjectedInflowsCents - sim30.data.totalProjectedOutflowsCents;
  const recoveryMonthsEstimate =
    createsCashDeficitRisk && monthlyNet30 > 0n
      ? Number(
          ((-sim90.data.minProjectedBalanceCents) + monthlyNet30 - 1n) / monthlyNet30,
        )
      : createsCashDeficitRisk
        ? null
        : 0;

  const alternatives: string[] = [];
  if (createsCashDeficitRisk) {
    alternatives.push("O cenário gera risco de saldo negativo nos próximos 90 dias. Avalie parcelar em prazo maior ou adiar até após o próximo recebimento.");
  } else {
    alternatives.push("O cenário mantém saldo positivo no fluxo projetado de 90 dias.");
  }

  return {
    meta: {
      engineId: "simulator.what-if",
      version: SIMULATOR_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: "projected",
      coverageRatio: 1,
      assumptions: [
        "Simulação totalmente isolada; nenhum registro contábil ou saldo real foi modificado.",
      ],
      limitations: [],
      traceId,
    },
    data: {
      scenarioName: name,
      scenarioType,
      baseline: {
        safeToSpendEndOfMonthCents: baseSts.data.untilEndOfMonth.safeToSpendCents,
        minCash30DaysCents: base30.data.minProjectedBalanceCents,
        minCash90DaysCents: base90.data.minProjectedBalanceCents,
        projectedEnd90DaysCents: base90.data.projectedEndBalanceCents,
        riskDays90Days: base90.data.riskDaysCount,
      },
      simulated: {
        safeToSpendEndOfMonthCents: simSts.data.untilEndOfMonth.safeToSpendCents,
        minCash30DaysCents: sim30.data.minProjectedBalanceCents,
        minCash90DaysCents: sim90.data.minProjectedBalanceCents,
        projectedEnd90DaysCents: sim90.data.projectedEndBalanceCents,
        riskDays90Days: sim90.data.riskDaysCount,
      },
      impact: {
        safeToSpendDeltaCents:
          simSts.data.untilEndOfMonth.safeToSpendCents -
          baseSts.data.untilEndOfMonth.safeToSpendCents,
        minCash30DaysDeltaCents:
          sim30.data.minProjectedBalanceCents - base30.data.minProjectedBalanceCents,
        minCash90DaysDeltaCents:
          sim90.data.minProjectedBalanceCents - base90.data.minProjectedBalanceCents,
        recoveryMonthsEstimate,
        createsCashDeficitRisk,
      },
      alternatives,
    },
  };
}
