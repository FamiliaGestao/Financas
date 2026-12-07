import type {
  FinancialMission,
  RecommendationItem,
  SavingsVerificationResult,
} from "@/domain/types";

export const FAE_VERSION = "fae-v1.0.0";
export const MAX_ACTIVE_MISSIONS = 3;

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function countActiveMissions(missions: readonly FinancialMission[]): number {
  return missions.filter((m) => m.status === "active").length;
}

export function canActivateMission(missions: readonly FinancialMission[]): boolean {
  return countActiveMissions(missions) < MAX_ACTIVE_MISSIONS;
}

/**
 * Seleciona apenas 1 missão prioritária ativa para destaque no Dashboard (Seção 14).
 */
export function selectDashboardPriorityMission(
  missions: readonly FinancialMission[],
): FinancialMission | null {
  const active = missions
    .filter((m) => m.status === "active")
    .slice()
    .sort((a, b) => b.priority - a.priority || a.dueDate.localeCompare(b.dueDate));
  return active[0] ?? null;
}

export function createMissionFromRecommendation(params: {
  id: string;
  recommendation: RecommendationItem;
  existingMissions: readonly FinancialMission[];
  today: string;
  dueDate?: string;
  assignedTo?: string | null;
}): FinancialMission {
  const { id, recommendation, existingMissions, today, dueDate, assignedTo = null } = params;

  if (!canActivateMission(existingMissions)) {
    throw new Error(
      `MISSION_LIMIT_REACHED: limite máximo de ${MAX_ACTIVE_MISSIONS} missões ativas simultaneamente neste contexto.`,
    );
  }

  const alreadyActive = existingMissions.find(
    (m) => m.recommendationId === recommendation.id && m.status === "active",
  );
  if (alreadyActive) {
    return alreadyActive;
  }

  return {
    id,
    householdId: recommendation.householdId,
    recommendationId: recommendation.id,
    goalId: recommendation.goalImpact?.goalId ?? null,
    title: recommendation.title,
    description: recommendation.summary,
    actionPlan: recommendation.suggestedAction,
    dueDate: dueDate ?? addDaysIso(today, 14),
    priority: Math.min(100, Math.max(1, Math.round(recommendation.priorityScore / 10))),
    potentialImpactCents: recommendation.potentialMonthlyCents,
    observedImpactCents: null,
    status: "active",
    assignedTo,
    verificationPending: true,
    evidence: recommendation.evidence,
    visibility: recommendation.visibility,
    ownerUserId: recommendation.ownerUserId,
    createdAt: today,
    completedAt: null,
  };
}

/**
 * Conclui uma missão financeira (C14).
 * Jamais gera economia validada automaticamente: marca `verificationPending = true`
 * e emite registro `unproven` aguardando comparação em período completo.
 */
export function completeMissionRecord(params: {
  mission: FinancialMission;
  today: string;
  verificationId: string;
  linkedOpportunityId?: string | null;
}): {
  updatedMission: FinancialMission;
  initialVerification: SavingsVerificationResult;
} {
  const { mission, today, verificationId, linkedOpportunityId = null } = params;

  const updatedMission: FinancialMission = {
    ...mission,
    status: "completed",
    completedAt: today,
    verificationPending: true,
  };

  const initialVerification: SavingsVerificationResult = {
    id: verificationId,
    householdId: mission.householdId,
    opportunityId: linkedOpportunityId,
    missionId: mission.id,
    classification: "unproven",
    potentialCents: mission.potentialImpactCents,
    observedCents: 0n,
    differenceCents: mission.potentialImpactCents,
    compensatedByOtherCategories: false,
    compensationDeltaCents: 0n,
    periodStart: today,
    periodEnd: today,
    coverageRatio: 0,
    externalFactors: [
      "Missão marcada como concluída pelo usuário; aguardando comparação de período completo para comprovar economia real.",
    ],
    summary: "Missão concluída. Economia real ainda não comprovada.",
    visibility: mission.visibility,
    ownerUserId: mission.ownerUserId,
    createdAt: today,
  };

  return { updatedMission, initialVerification };
}
