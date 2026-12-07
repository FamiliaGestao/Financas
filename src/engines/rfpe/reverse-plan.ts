import { divideAndRound, maxCents, type Cents } from "@/domain/money";
import type { EngineResult } from "@/engines/contracts";

export const RFPE_VERSION = "rfpe-v1.0.0";

export type ReversePlanOptionKind =
  | "keep_deadline_reorganize_flexible"
  | "extend_deadline"
  | "increase_income"
  | "reduce_project_cost"
  | "reprioritize_other_goals";

export interface ReversePlanOption {
  kind: ReversePlanOptionKind;
  title: string;
  description: string;
  monthlyAdjustmentCents: Cents;
  resultingMonths: number;
  qualityOfLifeImpact: "low" | "medium" | "high";
  feasible: boolean;
}

export interface ReversePlanReport {
  goalName: string;
  targetCents: Cents;
  alreadyAccumulatedCents: Cents;
  remainingCents: Cents;
  desiredMonths: number;
  requiredMonthlySavingCents: Cents;
  currentMonthlySavingCapacityCents: Cents;
  monthlyGapCents: Cents;
  probableMonthsAtCurrentCapacity: number | null;
  additionalIncomeNeededMonthlyCents: Cents;
  isFeasibleAtCurrentPace: boolean;
  impactsOtherGoalsNote: string;
  options: ReversePlanOption[];
}

/**
 * Motor de Planejamento Financeiro Reverso (M12 — RFPE):
 * parte de um objetivo futuro e calcula as mudanças necessárias no presente.
 * Não recomenda automaticamente uso de reservas protegidas e não oculta inviabilidade.
 */
export function computeReverseFinancialPlan(params: {
  goalName: string;
  targetCents: Cents;
  alreadyAccumulatedCents: Cents;
  desiredMonths: number;
  currentMonthlySavingCapacityCents: Cents;
  flexibleExpensesMonthlyCents: Cents;
  otherActiveGoalsMonthlyNeedCents?: Cents;
  traceId?: string;
}): EngineResult<ReversePlanReport> {
  const {
    goalName,
    targetCents,
    alreadyAccumulatedCents,
    desiredMonths,
    currentMonthlySavingCapacityCents,
    flexibleExpensesMonthlyCents,
    otherActiveGoalsMonthlyNeedCents = 0n,
    traceId = "rfpe-plan",
  } = params;

  const safeMonths = Math.max(1, desiredMonths);
  const remainingCents = maxCents(0n, targetCents - alreadyAccumulatedCents);
  const requiredMonthlySavingCents =
    remainingCents === 0n
      ? 0n
      : divideAndRound(remainingCents + BigInt(safeMonths - 1), BigInt(safeMonths), "TRUNC");

  const capacity = maxCents(0n, currentMonthlySavingCapacityCents);
  const monthlyGapCents = maxCents(0n, requiredMonthlySavingCents - capacity);
  const isFeasibleAtCurrentPace = monthlyGapCents === 0n;

  const probableMonthsAtCurrentCapacity =
    remainingCents === 0n
      ? 0
      : capacity > 0n
        ? Number((remainingCents + capacity - 1n) / capacity)
        : null;

  const options: ReversePlanOption[] = [];

  if (remainingCents > 0n) {
    // 1. Estender prazo mantendo capacidade atual
    if (capacity > 0n && probableMonthsAtCurrentCapacity !== null) {
      options.push({
        kind: "extend_deadline",
        title: "Estender o prazo do objetivo",
        description: `Com a capacidade atual de economia, o projeto é concluído em cerca de ${probableMonthsAtCurrentCapacity} meses sem reduzir o padrão atual.`,
        monthlyAdjustmentCents: 0n,
        resultingMonths: probableMonthsAtCurrentCapacity,
        qualityOfLifeImpact: "low",
        feasible: true,
      });
    }

    // 2. Reorganizar despesas flexíveis
    if (monthlyGapCents > 0n) {
      const canCoverFromFlexible = flexibleExpensesMonthlyCents >= monthlyGapCents;
      options.push({
        kind: "keep_deadline_reorganize_flexible",
        title: "Ajustar gastos flexíveis no orçamento",
        description: canCoverFromFlexible
          ? "Reduzir gastos flexíveis cobre integralmente a diferença mantendo o prazo desejado."
          : "Mesmo zerando gastos flexíveis atuais, parte do prazo ou da renda precisará ser ajustada.",
        monthlyAdjustmentCents: monthlyGapCents,
        resultingMonths: canCoverFromFlexible ? safeMonths : (probableMonthsAtCurrentCapacity ?? safeMonths),
        qualityOfLifeImpact: canCoverFromFlexible ? "medium" : "high",
        feasible: canCoverFromFlexible,
      });
    }

    // 3. Reduzir custo do projeto
    if (monthlyGapCents > 0n) {
      const maxAffordableInDeadline = capacity * BigInt(safeMonths) + alreadyAccumulatedCents;
      options.push({
        kind: "reduce_project_cost",
        title: "Redimensionar escopo ou valor do projeto",
        description: `Para concluir exatamente em ${safeMonths} meses sem renda extra, o valor máximo comportado é de ${maxAffordableInDeadline.toString()} centavos.`,
        monthlyAdjustmentCents: maxCents(0n, targetCents - maxAffordableInDeadline),
        resultingMonths: safeMonths,
        qualityOfLifeImpact: "medium",
        feasible: maxAffordableInDeadline > alreadyAccumulatedCents,
      });
    }

    // 4. Renda adicional necessária
    if (monthlyGapCents > 0n) {
      options.push({
        kind: "increase_income",
        title: "Gerar renda adicional dedicada",
        description: "Complementar a renda familiar exclusivamente para este objetivo mantém o prazo e preserva o padrão atual.",
        monthlyAdjustmentCents: monthlyGapCents,
        resultingMonths: safeMonths,
        qualityOfLifeImpact: "medium",
        feasible: true,
      });
    }

    // 5. Repriorizar outros objetivos se houver concorrência
    if (otherActiveGoalsMonthlyNeedCents > 0n && monthlyGapCents > 0n) {
      options.push({
        kind: "reprioritize_other_goals",
        title: "Redistribuir aportes entre objetivos",
        description: "Direcionar temporariamente parte dos aportes de outras metas reduz o déficit mensal deste projeto, porém atrasa os demais.",
        monthlyAdjustmentCents: minCentsLocal(monthlyGapCents, otherActiveGoalsMonthlyNeedCents),
        resultingMonths: safeMonths,
        qualityOfLifeImpact: "low",
        feasible: otherActiveGoalsMonthlyNeedCents >= monthlyGapCents,
      });
    }
  }

  // Ordenar: viáveis primeiro, depois menor impacto na qualidade de vida
  const impactRank = { low: 1, medium: 2, high: 3 };
  options.sort((a, b) => {
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    return impactRank[a.qualityOfLifeImpact] - impactRank[b.qualityOfLifeImpact];
  });

  const totalGoalsNeed = requiredMonthlySavingCents + otherActiveGoalsMonthlyNeedCents;
  const impactsOtherGoalsNote =
    otherActiveGoalsMonthlyNeedCents === 0n
      ? "Sem outros objetivos ativos concorrendo no momento."
      : totalGoalsNeed > capacity
        ? "Atenção: somando este projeto aos demais objetivos ativos, a necessidade mensal supera sua capacidade atual de economia."
        : "Este projeto convive dentro da capacidade mensal atual junto aos demais objetivos.";

  return {
    meta: {
      engineId: "rfpe.reverse-plan",
      version: RFPE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: "projected",
      coverageRatio: 1,
      assumptions: [
        "Cálculo linear sem presumir rendimentos futuros sobre aportes.",
        "Reservas protegidas não são sugeridas automaticamente como fonte de resgate.",
      ],
      limitations: [
        capacity === 0n
          ? "Capacidade mensal atual de economia é zero ou desconhecida; informe renda e despesas para projeção de prazo."
          : "",
      ].filter(Boolean),
      traceId,
    },
    data: {
      goalName,
      targetCents,
      alreadyAccumulatedCents,
      remainingCents,
      desiredMonths: safeMonths,
      requiredMonthlySavingCents,
      currentMonthlySavingCapacityCents: capacity,
      monthlyGapCents,
      probableMonthsAtCurrentCapacity,
      additionalIncomeNeededMonthlyCents: monthlyGapCents,
      isFeasibleAtCurrentPace,
      impactsOtherGoalsNote,
      options,
    },
  };
}

function minCentsLocal(a: Cents, b: Cents): Cents {
  return a <= b ? a : b;
}
