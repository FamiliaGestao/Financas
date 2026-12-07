import type { Cents } from "@/domain/money";
import type { CopilotDraftAction, DraftActionType, Visibility } from "@/domain/types";

function addDaysIsoTimestamp(todayIso: string, days: number): string {
  const dt = new Date(`${todayIso}T23:59:59.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString();
}

export function buildDraftAction(params: {
  id: string;
  householdId: string;
  conversationId: string | null;
  actionType: DraftActionType;
  title: string;
  currentState: Record<string, string | number | boolean | null>;
  proposedChange: Record<string, string | number | boolean | null>;
  justification: string;
  estimatedImpactCents: Cents;
  risks: string[];
  assumptions: string[];
  consequences: string[];
  alternatives: string[];
  contextFingerprint: string;
  idempotencyKey: string;
  todayIso: string;
  visibility: Visibility;
  ownerUserId: string;
  validDays?: number;
}): CopilotDraftAction {
  return {
    id: params.id,
    householdId: params.householdId,
    conversationId: params.conversationId,
    actionType: params.actionType,
    status: "pending",
    title: params.title,
    currentState: params.currentState,
    proposedChange: params.proposedChange,
    justification: params.justification,
    estimatedImpactCents: params.estimatedImpactCents,
    risks: params.risks,
    assumptions: params.assumptions,
    consequences: params.consequences,
    alternatives: params.alternatives,
    contextFingerprint: params.contextFingerprint,
    idempotencyKey: params.idempotencyKey,
    expiresAt: addDaysIsoTimestamp(params.todayIso, params.validDays ?? 7),
    appliedBy: null,
    appliedAt: null,
    visibility: params.visibility,
    ownerUserId: params.ownerUserId,
    createdAt: `${params.todayIso}T12:00:00.000Z`,
  };
}

export interface DraftValidationDecision {
  canApply: boolean;
  alreadyApplied: boolean;
  nextStatus?: CopilotDraftAction["status"];
  error?: string;
}

/**
 * Revalida autorização, validade temporal e contexto financeiro antes de aplicar qualquer DraftAction (D06, D07).
 */
export function validateDraftActionForApplication(params: {
  draft: CopilotDraftAction;
  currentContextFingerprint: string;
  nowIso: string;
  actorCanWrite: boolean;
  actorUserId: string;
}): DraftValidationDecision {
  const { draft, currentContextFingerprint, nowIso, actorCanWrite, actorUserId } = params;

  if (!actorCanWrite) {
    return { canApply: false, alreadyApplied: false, error: "AUTH_FORBIDDEN: papel viewer não pode aplicar planos." };
  }
  if (draft.visibility === "private" && draft.ownerUserId !== actorUserId) {
    return { canApply: false, alreadyApplied: false, error: "AUTH_FORBIDDEN: rascunho pessoal pertence a outro integrante." };
  }
  if (draft.status === "applied") {
    return { canApply: true, alreadyApplied: true };
  }
  if (draft.status !== "pending") {
    return { canApply: false, alreadyApplied: false, error: `DRAFT_INVALID_STATUS: proposta está com status "${draft.status}".` };
  }
  if (nowIso > draft.expiresAt) {
    return {
      canApply: false,
      alreadyApplied: false,
      nextStatus: "expired",
      error: "DRAFT_EXPIRED: proposta expirou e precisa ser recalculada.",
    };
  }
  if (draft.contextFingerprint !== currentContextFingerprint) {
    return {
      canApply: false,
      alreadyApplied: false,
      nextStatus: "stale",
      error: "STALE_PROPOSAL: seus dados financeiros mudaram desde a geração da proposta. Recalcule antes de aplicar (D07).",
    };
  }

  return { canApply: true, alreadyApplied: false };
}
