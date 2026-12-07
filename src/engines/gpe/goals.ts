import { divideAndRound, maxCents, sumCents, type Cents } from "@/domain/money";
import type { FinancialGoal, FinancialReserve } from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";

export const GPE_VERSION = "gpe-v1.0.0";

export type GoalViability = "viable" | "tight" | "unfeasible" | "paused" | "completed" | "no_deadline";

export interface GoalEvaluation {
  goalId: string;
  name: string;
  priority: number;
  status: FinancialGoal["status"];
  targetCents: Cents;
  accumulatedCents: Cents;
  remainingCents: Cents;
  progressPercent: number;
  plannedMonthlyContributionCents: Cents;
  requiredMonthlyContributionCents: Cents | null;
  monthsUntilDeadline: number | null;
  projectedMonthsAtPlannedRate: number | null;
  viability: GoalViability;
}

export interface GoalPlanningReport {
  totalReservesCents: Cents;
  totalAllocatedReservesCents: Cents;
  unallocatedReservesCents: Cents;
  totalPlannedMonthlyContributionsCents: Cents;
  availableMonthlySavingsCapacityCents: Cents;
  capacityConflict: boolean;
  goals: GoalEvaluation[];
}

function monthsBetweenDates(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const months = (ty! - fy!) * 12 + (tm! - fm!) + (td! >= fd! ? 0 : -1);
  return Math.max(1, months);
}

/**
 * Motor de Planejamento de Metas e Reservas (M05 — GPE):
 * não presume rendimentos futuros e protege contra alocação concorrente dupla.
 */
export function evaluateGoals(params: {
  today: string;
  goals: readonly FinancialGoal[];
  reserves: readonly FinancialReserve[];
  availableMonthlySavingsCapacityCents: Cents;
  traceId?: string;
}): EngineResult<GoalPlanningReport> {
  const { today, goals, reserves, availableMonthlySavingsCapacityCents, traceId = "gpe-report" } = params;

  const totalReservesCents = sumCents(reserves.map((r) => r.balanceCents));
  const totalAllocatedReservesCents = sumCents(reserves.map((r) => r.allocatedCents));
  const unallocatedReservesCents = maxCents(0n, totalReservesCents - totalAllocatedReservesCents);

  const evaluations: GoalEvaluation[] = goals
    .filter((g) => g.status !== "cancelled")
    .slice()
    .sort((a, b) => a.priority - b.priority)
    .map((g) => {
      const remainingCents = maxCents(0n, g.targetCents - g.allocatedCents);
      const progressPercent =
        g.targetCents > 0n
          ? Math.min(100, Number((g.allocatedCents * 10_000n) / g.targetCents) / 100)
          : 100;
      const planned = g.plannedMonthlyContributionCents ?? 0n;
      const monthsUntilDeadline = g.deadlineDate ? monthsBetweenDates(today, g.deadlineDate) : null;
      const requiredMonthly =
        monthsUntilDeadline !== null && remainingCents > 0n
          ? divideAndRound(remainingCents, BigInt(monthsUntilDeadline), "HALF_UP")
          : null;

      const projectedMonths =
        remainingCents === 0n
          ? 0
          : planned > 0n
            ? Number((remainingCents + planned - 1n) / planned)
            : null;

      let viability: GoalViability = "no_deadline";
      if (g.status === "completed" || remainingCents === 0n) {
        viability = "completed";
      } else if (g.status === "paused") {
        viability = "paused";
      } else if (requiredMonthly !== null) {
        if (planned >= requiredMonthly && requiredMonthly <= availableMonthlySavingsCapacityCents) {
          viability = "viable";
        } else if (requiredMonthly <= availableMonthlySavingsCapacityCents) {
          viability = "tight";
        } else {
          viability = "unfeasible";
        }
      }

      return {
        goalId: g.id,
        name: g.name,
        priority: g.priority,
        status: g.status,
        targetCents: g.targetCents,
        accumulatedCents: g.allocatedCents,
        remainingCents,
        progressPercent,
        plannedMonthlyContributionCents: planned,
        requiredMonthlyContributionCents: requiredMonthly,
        monthsUntilDeadline,
        projectedMonthsAtPlannedRate: projectedMonths,
        viability,
      };
    });

  const totalPlannedMonthlyContributionsCents = sumCents(
    evaluations.filter((e) => e.status === "active").map((e) => e.plannedMonthlyContributionCents),
  );

  return {
    meta: {
      engineId: "gpe.goals",
      version: GPE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: "projected",
      coverageRatio: 1,
      assumptions: [
        "Projeções de prazo não presumem rendimentos futuros de investimentos.",
        "Reservas protegidas nunca são alocadas além do saldo livre disponível.",
      ],
      limitations: [],
      traceId,
    },
    data: {
      totalReservesCents,
      totalAllocatedReservesCents,
      unallocatedReservesCents,
      totalPlannedMonthlyContributionsCents,
      availableMonthlySavingsCapacityCents,
      capacityConflict: totalPlannedMonthlyContributionsCents > availableMonthlySavingsCapacityCents,
      goals: evaluations,
    },
  };
}
