import { divideAndRound, minCents, sumCents, type Cents } from "@/domain/money";
import type { Debt } from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";

export const DME_VERSION = "dme-v1.0.0";

export type DebtStrategy = "avalanche" | "snowball";

export interface DebtDiagnostic {
  debtId: string;
  creditor: string;
  currentBalanceCents: Cents;
  monthlyInterestRateBps: number | null;
  installmentAmountCents: Cents | null;
  isIncompleteContract: boolean;
  isNegativeAmortization: boolean;
  estimatedMonthsToPayoff: number | null;
  estimatedTotalInterestCents: Cents | null;
  limitations: string[];
}

export interface StrategySimulationResult {
  strategy: DebtStrategy;
  monthlyExtraPaymentCents: Cents;
  payoffOrderCreditors: string[];
  monthsToDebtFree: number;
  firstReliefMonth: number | null;
  totalInterestPaidCents: Cents;
  interestSavedVsBaselineCents: Cents;
  isIncompleteSimulation: boolean;
  limitations: string[];
}

export interface DebtManagementReport {
  totalDebtBalanceCents: Cents;
  totalMonthlyInstallmentsCents: Cents;
  diagnostics: DebtDiagnostic[];
  avalanche: StrategySimulationResult;
  snowball: StrategySimulationResult;
  recommendedStrategyNote: string;
}

const MAX_SIMULATION_MONTHS = 360;

function simulateSingleDebt(
  debt: Debt,
  extraMonthlyCents = 0n,
): {
  months: number | null;
  totalInterestCents: Cents | null;
  isIncomplete: boolean;
  isNegativeAmortization: boolean;
  limitations: string[];
} {
  const limitations: string[] = [];
  if (debt.currentBalanceCents <= 0n || debt.status === "paid_off") {
    return { months: 0, totalInterestCents: 0n, isIncomplete: false, isNegativeAmortization: false, limitations };
  }
  if (debt.monthlyInterestRateBps === null || debt.installmentAmountCents === null || debt.installmentAmountCents <= 0n) {
    limitations.push("Dados contratuais incompletos (taxa de juros ou valor de parcela não informados).");
    return { months: null, totalInterestCents: null, isIncomplete: true, isNegativeAmortization: false, limitations };
  }

  let balance = debt.currentBalanceCents;
  const payment = debt.installmentAmountCents + extraMonthlyCents;
  const firstMonthInterest = divideAndRound(
    balance * BigInt(debt.monthlyInterestRateBps),
    10_000n,
    "HALF_UP",
  );

  if (debt.monthlyInterestRateBps > 0 && payment <= firstMonthInterest) {
    limitations.push(
      "Amortização negativa detectada: o pagamento mensal não cobre os juros do período.",
    );
    return { months: null, totalInterestCents: null, isIncomplete: false, isNegativeAmortization: true, limitations };
  }

  let months = 0;
  let totalInterest = 0n;
  while (balance > 0n && months < MAX_SIMULATION_MONTHS) {
    const interest = divideAndRound(
      balance * BigInt(debt.monthlyInterestRateBps),
      10_000n,
      "HALF_UP",
    );
    const totalDue = balance + interest;
    const paid = minCents(payment, totalDue);
    totalInterest += interest;
    balance = totalDue - paid;
    months += 1;
  }

  if (balance > 0n) {
    limitations.push("Prazo de quitação excede 360 meses.");
    return { months: null, totalInterestCents: totalInterest, isIncomplete: true, isNegativeAmortization: false, limitations };
  }

  return { months, totalInterestCents: totalInterest, isIncomplete: false, isNegativeAmortization: false, limitations };
}

function simulatePortfolio(
  debts: readonly Debt[],
  strategy: DebtStrategy,
  extraMonthlyCents: Cents,
): StrategySimulationResult {
  const active = debts.filter((d) => d.status === "active" && d.currentBalanceCents > 0n);
  if (active.length === 0) {
    return {
      strategy,
      monthlyExtraPaymentCents: extraMonthlyCents,
      payoffOrderCreditors: [],
      monthsToDebtFree: 0,
      firstReliefMonth: null,
      totalInterestPaidCents: 0n,
      interestSavedVsBaselineCents: 0n,
      isIncompleteSimulation: false,
      limitations: [],
    };
  }

  const ordered = active.slice().sort((a, b) => {
    if (strategy === "avalanche") {
      return (b.monthlyInterestRateBps ?? 0) - (a.monthlyInterestRateBps ?? 0);
    }
    if (a.currentBalanceCents === b.currentBalanceCents) return 0;
    return a.currentBalanceCents < b.currentBalanceCents ? -1 : 1;
  });

  const limitations: string[] = [];
  let isIncomplete = false;

  const state = ordered.map((d) => {
    if (d.monthlyInterestRateBps === null || !d.installmentAmountCents || d.installmentAmountCents <= 0n) {
      isIncomplete = true;
    }
    return {
      debt: d,
      balance: d.currentBalanceCents,
      rateBps: BigInt(d.monthlyInterestRateBps ?? 0),
      minPayment: d.installmentAmountCents ?? 0n,
      paidOffMonth: null as number | null,
    };
  });

  if (isIncomplete) {
    limitations.push("Algumas dívidas não possuem taxa de juros ou parcela informada; resultado parcial/incompleto.");
  }

  const runSimulation = (extra: Cents) => {
    const sim = state.map((s) => ({ ...s }));
    let month = 0;
    let totalInterest = 0n;
    let firstReliefMonth: number | null = null;
    const payoffOrder: string[] = [];

    while (sim.some((s) => s.balance > 0n) && month < MAX_SIMULATION_MONTHS) {
      month += 1;
      let freedPool = extra;

      // 1. Juros e pagamentos mínimos
      for (const item of sim) {
        if (item.balance <= 0n) {
          freedPool += item.minPayment;
          continue;
        }
        const interest = divideAndRound(item.balance * item.rateBps, 10_000n, "HALF_UP");
        totalInterest += interest;
        const due = item.balance + interest;
        const pay = item.minPayment > 0n ? minCents(item.minPayment, due) : 0n;
        item.balance = due - pay;
        if (item.balance === 0n && item.paidOffMonth === null) {
          item.paidOffMonth = month;
          payoffOrder.push(item.debt.creditor);
          if (firstReliefMonth === null) firstReliefMonth = month;
        }
      }

      // 2. Direciona extra + parcelas liberadas (efeito cascata) para a dívida prioritária
      for (const item of sim) {
        if (item.balance <= 0n || freedPool <= 0n) continue;
        const extraApplied = minCents(freedPool, item.balance);
        item.balance -= extraApplied;
        freedPool -= extraApplied;
        if (item.balance === 0n && item.paidOffMonth === null) {
          item.paidOffMonth = month;
          payoffOrder.push(item.debt.creditor);
          if (firstReliefMonth === null) firstReliefMonth = month;
        }
      }

      // Proteção contra loop infinito quando dívida tem parcela zero e extra zero
      if (month >= 2 && extra === 0n && sim.every((s) => s.balance > 0n && s.minPayment === 0n)) {
        isIncomplete = true;
        break;
      }
    }

    return { month, totalInterest, firstReliefMonth, payoffOrder };
  };

  const baseline = runSimulation(0n);
  const withExtra = runSimulation(extraMonthlyCents);
  const interestSaved =
    baseline.totalInterest > withExtra.totalInterest
      ? baseline.totalInterest - withExtra.totalInterest
      : 0n;

  return {
    strategy,
    monthlyExtraPaymentCents: extraMonthlyCents,
    payoffOrderCreditors: ordered.map((d) => d.creditor),
    monthsToDebtFree: withExtra.month,
    firstReliefMonth: withExtra.firstReliefMonth,
    totalInterestPaidCents: withExtra.totalInterest,
    interestSavedVsBaselineCents: interestSaved,
    isIncompleteSimulation: isIncomplete,
    limitations,
  };
}

/**
 * Motor de Gestão de Dívidas (M07 — DME):
 * diagnostica contratos individuais e compara estratégias Avalanche vs Bola de Neve.
 */
export function evaluateDebts(params: {
  debts: readonly Debt[];
  monthlyExtraPaymentCents?: Cents;
  traceId?: string;
}): EngineResult<DebtManagementReport> {
  const { debts, monthlyExtraPaymentCents = 0n, traceId = "dme-report" } = params;
  const active = debts.filter((d) => d.status === "active");

  const diagnostics: DebtDiagnostic[] = active.map((d) => {
    const sim = simulateSingleDebt(d, 0n);
    return {
      debtId: d.id,
      creditor: d.creditor,
      currentBalanceCents: d.currentBalanceCents,
      monthlyInterestRateBps: d.monthlyInterestRateBps,
      installmentAmountCents: d.installmentAmountCents,
      isIncompleteContract: sim.isIncomplete,
      isNegativeAmortization: sim.isNegativeAmortization,
      estimatedMonthsToPayoff: sim.months,
      estimatedTotalInterestCents: sim.totalInterestCents,
      limitations: sim.limitations,
    };
  });

  const avalanche = simulatePortfolio(active, "avalanche", monthlyExtraPaymentCents);
  const snowball = simulatePortfolio(active, "snowball", monthlyExtraPaymentCents);

  let recommendedStrategyNote = "Nenhuma dívida ativa registrada.";
  if (active.length > 0) {
    if (avalanche.totalInterestPaidCents < snowball.totalInterestPaidCents) {
      const diff = snowball.totalInterestPaidCents - avalanche.totalInterestPaidCents;
      recommendedStrategyNote = `Avalanche economiza ${diff.toString()} centavos a mais em juros; Bola de Neve pode gerar alívio inicial mais rápido em ${snowball.firstReliefMonth ?? "—"} meses.`;
    } else {
      recommendedStrategyNote = "Avalanche e Bola de Neve apresentam custo equivalente neste conjunto de dívidas.";
    }
  }

  return {
    meta: {
      engineId: "dme.debt",
      version: DME_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: diagnostics.some((d) => d.isIncompleteContract) ? "estimated" : "projected",
      coverageRatio:
        active.length === 0
          ? 1
          : diagnostics.filter((d) => !d.isIncompleteContract).length / active.length,
      assumptions: [
        "Avalanche prioriza maiores taxas de juros mensais informadas.",
        "Bola de Neve prioriza menores saldos devedores.",
        "Não são inventados juros nem descontos de quitação não informados pelo usuário.",
      ],
      limitations: diagnostics.flatMap((d) => d.limitations),
      traceId,
    },
    data: {
      totalDebtBalanceCents: sumCents(active.map((d) => d.currentBalanceCents)),
      totalMonthlyInstallmentsCents: sumCents(active.map((d) => d.installmentAmountCents ?? 0n)),
      diagnostics,
      avalanche,
      snowball,
      recommendedStrategyNote,
    },
  };
}
