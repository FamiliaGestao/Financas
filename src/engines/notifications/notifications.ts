import { formatBrl } from "@/domain/money";
import type {
  CostCreepFinding,
  CreditCardStatement,
  FinancialGoal,
  FinancialMission,
  FinancialTransaction,
  NotificationEventType,
  NotificationItem,
  NotificationPreferences,
  SavingsOpportunity,
  Visibility,
} from "@/domain/types";
import type { BudgetEvaluationReport } from "@/engines/bie/budget";
import type { SafeToSpendReport } from "@/engines/safe-to-spend/safe-to-spend";

export const NOTIFICATIONS_VERSION = "notif-v1.0.0";

const PRIORITY_RANK: Record<NotificationItem["priority"], number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function isWithinQuietHours(hourUtc: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) {
    return hourUtc >= start && hourUtc < end;
  }
  // Ex: 22h -> 07h
  return hourUtc >= start || hourUtc < end;
}

/**
 * Gera notificações inteligentes deduplicadas respeitando estritamente o escopo (`shared` vs `private`),
 * mascaramento de valores sensíveis em prévia (tela bloqueada), silenciamento e prioridade mínima (Seção 20 & D15).
 */
export function buildScopedNotifications(params: {
  householdId: string;
  ownerUserId: string;
  visibility: Visibility;
  today: string;
  currentHour?: number;
  safeToSpend: SafeToSpendReport;
  transactions: readonly FinancialTransaction[];
  statements: readonly CreditCardStatement[];
  budgetReport: BudgetEvaluationReport | null;
  goals: readonly FinancialGoal[];
  missions: readonly FinancialMission[];
  opportunities: readonly SavingsOpportunity[];
  costCreepFindings: readonly CostCreepFinding[];
  preferences?: NotificationPreferences | null;
  existingReadKeys?: ReadonlySet<string>;
}): NotificationItem[] {
  const {
    householdId,
    ownerUserId,
    visibility,
    today,
    currentHour = 12,
    safeToSpend,
    transactions,
    statements,
    budgetReport,
    goals,
    missions,
    opportunities,
    costCreepFindings,
    preferences = null,
    existingReadKeys = new Set<string>(),
  } = params;

  const hideAmounts = preferences?.hideAmountsOnLockScreen ?? true;
  const mutedEvents = new Set<NotificationEventType>(preferences?.mutedEventTypes ?? []);
  const minRank = PRIORITY_RANK[preferences?.minPriority ?? "low"];
  const quietNow = preferences
    ? isWithinQuietHours(currentHour, preferences.quietHoursStart, preferences.quietHoursEnd)
    : false;

  const items: NotificationItem[] = [];
  const push = (n: {
    eventType: NotificationEventType;
    priority: NotificationItem["priority"];
    title: string;
    safePreview: string;
    detail: string;
    dedupKey: string;
  }) => {
    if (mutedEvents.has(n.eventType)) return;
    if (PRIORITY_RANK[n.priority] < minRank) return;
    if (quietNow && n.priority !== "critical") return;

    items.push({
      id: `notif-${n.dedupKey}`,
      householdId,
      eventType: n.eventType,
      priority: n.priority,
      title: n.title,
      // Prévia segura jamais expõe valores exatos por padrão (Seção 20)
      bodySafePreview: hideAmounts ? n.safePreview : n.detail,
      bodyDetail: n.detail,
      dedupKey: n.dedupKey,
      isRead: existingReadKeys.has(n.dedupKey),
      isMuted: false,
      visibility,
      ownerUserId,
      createdAt: `${today}T12:00:00.000Z`,
    });
  };

  if (safeToSpend.overdueObligationsCents > 0n) {
    push({
      eventType: "overdue_obligation",
      priority: "critical",
      title: "Obrigação vencida pendente",
      safePreview: "Há compromisso vencido exigindo atenção no seu painel.",
      detail: `Obrigações vencidas totalizam ${formatBrl(safeToSpend.overdueObligationsCents)}.`,
      dedupKey: `overdue-${today.slice(0, 7)}`,
    });
  }

  if (safeToSpend.untilEndOfMonth.cashDeficitRiskCents > 0n) {
    push({
      eventType: "cash_risk",
      priority: "critical",
      title: "Risco projetado de caixa negativo",
      safePreview: "Projeção indica necessidade de ajuste antes do próximo recebimento.",
      detail: `Déficit projetado até ${formatBrl(safeToSpend.untilEndOfMonth.cashDeficitRiskCents)}.`,
      dedupKey: `cash-risk-${today.slice(0, 7)}`,
    });
  }

  const upcomingDue = transactions.filter(
    (t) => t.status === "planned" && (t.dueDate ?? t.purchaseDate) >= today,
  );
  if (upcomingDue.length > 0) {
    push({
      eventType: "upcoming_due",
      priority: "medium",
      title: `${upcomingDue.length} conta(s) programada(s)`,
      safePreview: "Existem vencimentos próximos aguardando confirmação.",
      detail: `${upcomingDue.length} lançamento(s) planejado(s) no calendário atual.`,
      dedupKey: `upcoming-${today}`,
    });
  }

  const openStatements = statements.filter((s) => s.totalCents > s.paidCents);
  if (openStatements.length > 0) {
    push({
      eventType: "card_statement",
      priority: "medium",
      title: "Fatura de cartão em aberto",
      safePreview: "Confira o vencimento e o valor consolidado da sua fatura.",
      detail: `${openStatements.length} fatura(s) aberta(s) ou fechada(s) aguardando pagamento.`,
      dedupKey: `stmt-${openStatements[0]!.id}`,
    });
  }

  if (budgetReport) {
    const nearOrOver = budgetReport.envelopes.filter((e) => (e.utilizationPercent ?? 0) >= 85);
    if (nearOrOver.length > 0) {
      push({
        eventType: "budget_near_limit",
        priority: "high",
        title: "Orçamento próximo ou acima do limite",
        safePreview: `${nearOrOver.length} categoria(s) requerem acompanhamento no orçamento.`,
        detail: `Categorias em atenção/excesso: ${nearOrOver.map((e) => e.envelopeName).join(", ")}.`,
        dedupKey: `budget-limit-${today.slice(0, 7)}`,
      });
    }
  }

  const nearGoal = goals.find(
    (g) => g.status === "active" && g.targetCents > 0n && g.allocatedCents * 10n >= g.targetCents * 8n,
  );
  if (nearGoal) {
    push({
      eventType: "goal_milestone",
      priority: "low",
      title: `Meta "${nearGoal.name}" acima de 80%`,
      safePreview: "Um dos seus projetos está próximo de ser concluído.",
      detail: `Meta "${nearGoal.name}" atingiu ao menos 80% do valor planejado.`,
      dedupKey: `goal-80-${nearGoal.id}`,
    });
  }

  const activeMission = missions.find((m) => m.status === "active");
  if (activeMission) {
    push({
      eventType: "mission_due",
      priority: "medium",
      title: `Missão ativa: ${activeMission.title}`,
      safePreview: "Você possui uma missão prática em andamento para esta semana.",
      detail: `${activeMission.title} com prazo em ${activeMission.dueDate}.`,
      dedupKey: `mission-${activeMission.id}`,
    });
  }

  if (opportunities.length > 0) {
    push({
      eventType: "savings_opportunity",
      priority: "medium",
      title: "Oportunidade de economia identificada",
      safePreview: "O Stravix identificou uma oportunidade concreta para revisar gastos.",
      detail: `${opportunities[0]!.title} — potencial de ${formatBrl(opportunities[0]!.monthlyPotentialCents)}/mês.`,
      dedupKey: `opp-${opportunities[0]!.id}`,
    });
  }

  if (costCreepFindings.length > 0) {
    push({
      eventType: "expense_creep",
      priority: "high",
      title: `Aumento gradual observado em ${costCreepFindings[0]!.normalizedMerchant}`,
      safePreview: "Despesa recorrente apresentou elevação em comparação ao histórico.",
      detail: `${costCreepFindings[0]!.normalizedMerchant} subiu +${formatBrl(costCreepFindings[0]!.deltaCents)}.`,
      dedupKey: `creep-${costCreepFindings[0]!.id}`,
    });
  }

  return items;
}
