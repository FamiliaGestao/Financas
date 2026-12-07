import { formatBrl, sumCents, type Cents } from "@/domain/money";
import type {
  BacktestEvaluationReport,
  FinancialGoal,
  FinancialHealthScoreResult,
  FinancialMission,
  FinancialTransaction,
  IntelligentMonthlyReport,
  RecommendationItem,
  SavingsOpportunity,
  SavingsVerificationResult,
  WeeklyFinancialSummary,
} from "@/domain/types";
import type { BudgetEvaluationReport } from "@/engines/bie/budget";
import type { DebtManagementReport } from "@/engines/dme/debt";
import type { SafeToSpendReport } from "@/engines/safe-to-spend/safe-to-spend";
import type { WealthReport } from "@/engines/wee/wealth";

export const REPORTS_VERSION = "rep-v1.0.0";

function shiftIsoDays(iso: string, deltaDays: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Resumo Financeiro Semanal Determinístico (Seção 21).
 */
export function buildWeeklyFinancialSummary(params: {
  today: string;
  transactions: readonly FinancialTransaction[];
  safeToSpend: SafeToSpendReport;
  budgetReport: BudgetEvaluationReport | null;
  goals: readonly FinancialGoal[];
  opportunities: readonly SavingsOpportunity[];
  missions: readonly FinancialMission[];
}): WeeklyFinancialSummary {
  const weekStart = shiftIsoDays(params.today, -7);
  const weekEnd = params.today;
  const next7 = shiftIsoDays(params.today, 7);

  const recentPosted = params.transactions.filter(
    (t) => t.status === "posted" && t.purchaseDate >= weekStart && t.purchaseDate <= weekEnd,
  );
  const recentInflowsCents = sumCents(
    recentPosted.filter((t) => t.kind === "income").map((t) => t.amountCents),
  );
  const recentOutflowsCents = sumCents(
    recentPosted
      .filter((t) => t.kind === "expense" || t.kind === "card_purchase" || t.kind === "fee_or_interest")
      .map((t) => t.amountCents),
  );

  const upcoming = params.transactions.filter(
    (t) => t.status === "planned" && (t.dueDate ?? t.purchaseDate) >= params.today && (t.dueDate ?? t.purchaseDate) <= next7,
  );
  const overdue = params.transactions.filter(
    (t) => t.status === "planned" && (t.dueDate ?? t.purchaseDate) < params.today,
  );

  let budgetUtilizationPercent: number | null = null;
  if (params.budgetReport && params.budgetReport.totalPlannedExpensesCents > 0n) {
    budgetUtilizationPercent = Number(
      ((params.budgetReport.totalRealizedExpensesCents * 1000n) / params.budgetReport.totalPlannedExpensesCents),
    ) / 10;
  }

  const activeGoals = params.goals.filter((g) => g.status === "active");
  const topGoal = activeGoals[0];
  const topGoalProgressNote = topGoal
    ? `${topGoal.name}: ${formatBrl(topGoal.allocatedCents)} de ${formatBrl(topGoal.targetCents)}`
    : "Nenhuma meta ativa definida.";

  const priorityOpp = params.opportunities.find((o) => o.status !== "rejected" && o.status !== "expired");
  const priorityMission = params.missions.find((m) => m.status === "active");

  const decisionsFocus: string[] = [];
  if (overdue.length > 0) {
    decisionsFocus.push(`Regularizar ${overdue.length} conta(s) em atraso.`);
  }
  if (params.safeToSpend.untilEndOfMonth.cashDeficitRiskCents > 0n) {
    decisionsFocus.push("Preservar liquidez diante de risco de déficit até o fim do mês.");
  }
  if (priorityMission) {
    decisionsFocus.push(`Executar missão prioritária: ${priorityMission.title}.`);
  }
  if (decisionsFocus.length === 0) {
    decisionsFocus.push("Manter lançamentos atualizados e acompanhar SafeToSpend.");
  }

  return {
    weekStart,
    weekEnd,
    safeToSpendMonthlyCents: params.safeToSpend.untilEndOfMonth.safeToSpendCents,
    recentInflowsCents,
    recentOutflowsCents,
    upcomingDueCount: upcoming.length,
    upcomingDueTotalCents: sumCents(upcoming.map((u) => u.amountCents)),
    overdueCount: overdue.length,
    riskSummary:
      params.safeToSpend.untilEndOfMonth.cashDeficitRiskCents > 0n
        ? `Risco de caixa negativo de ${formatBrl(params.safeToSpend.untilEndOfMonth.cashDeficitRiskCents)}.`
        : "Caixa sem alerta crítico de déficit nos próximos dias.",
    budgetUtilizationPercent,
    topGoalProgressNote,
    priorityOpportunityTitle: priorityOpp?.title ?? null,
    priorityMissionTitle: priorityMission?.title ?? null,
    decisionsFocus,
  };
}

/**
 * Relatório Mensal Inteligente Determinístico (Seção 22).
 * Distingue economia observada de causalidade definitiva e compara apenas períodos completos comparáveis.
 */
export function buildIntelligentMonthlyReport(params: {
  cycleYear: number;
  cycleMonth: number;
  validFullMonths: readonly string[];
  consolidatedMonthlyPotentialCents: Cents;
  savingsResults: readonly SavingsVerificationResult[];
  recommendations: readonly RecommendationItem[];
  missions: readonly FinancialMission[];
  wealthReport: WealthReport;
  debtReport: DebtManagementReport;
  fhs: FinancialHealthScoreResult;
  backtesting: BacktestEvaluationReport;
  plannedIncomeCents: Cents;
  averageExpenseCents: Cents;
}): IntelligentMonthlyReport {
  const ym = `${String(params.cycleYear).padStart(4, "0")}-${String(params.cycleMonth).padStart(2, "0")}`;
  const isComparablePeriod = params.validFullMonths.includes(ym);
  const observedSavingsCents = sumCents(
    params.savingsResults
      .filter((s) => s.classification === "observed" || s.classification === "validated_recurring")
      .map((s) => s.observedCents),
  );

  return {
    cycleYear: params.cycleYear,
    cycleMonth: params.cycleMonth,
    diagnosis: isComparablePeriod
      ? `Ciclo ${String(params.cycleMonth).padStart(2, "0")}/${params.cycleYear} elegível para comparação histórica.`
      : `Ciclo ${String(params.cycleMonth).padStart(2, "0")}/${params.cycleYear} parcial/incompleto: não interpretar lacuna como economia.`,
    historicalComparisonNote:
      params.validFullMonths.length >= 2
        ? `Base comparável abrange ${params.validFullMonths.length} mês(es) completo(s).`
        : "Aguardando ao menos 2 meses completos para comparação longitudinal consistente.",
    isComparablePeriod,
    potentialSavingsMonthlyCents: params.consolidatedMonthlyPotentialCents,
    observedSavingsCents,
    causalityCaveat:
      "Economia observada reflete variação medida em períodos comparáveis sem compensação equivalente; correlação não implica causalidade isolada definitiva.",
    acceptedRecommendationsCount: params.recommendations.filter(
      (r) => r.status === "accepted" || r.status === "completed" || r.status === "verified",
    ).length,
    completedMissionsCount: params.missions.filter((m) => m.status === "completed").length,
    netWorthCents: params.wealthReport.netWorthCents,
    totalDebtCents: params.debtReport.totalDebtBalanceCents,
    fhsScore: params.fhs.score,
    forecastRecommendedMethod: params.backtesting.recommendedMethod,
    nextMonthSuggestedIncomeCents: params.plannedIncomeCents,
    nextMonthSuggestedExpenseCeilingCents:
      params.averageExpenseCents > 0n
        ? params.averageExpenseCents
        : (params.plannedIncomeCents * 8n) / 10n,
  };
}
