import type { HouseholdDataset } from "@/repositories/types";
import { assertActiveMember, type SecurityContext } from "@/security/auth";

export function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getMonthBounds(dateIso: string): { start: string; end: string } {
  const [y, m] = dateIso.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  const ym = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
  return { start: `${ym}-01`, end: `${ym}-${String(lastDay).padStart(2, "0")}` };
}

export function resolveDatasetSecurityContext(
  dataset: HouseholdDataset,
  sessionUserId?: string | null,
): SecurityContext {
  const effectiveUserId = sessionUserId === undefined ? dataset.currentUserId : sessionUserId;
  if (!effectiveUserId) {
    throw new Error("AUTH_UNAUTHENTICATED: sessão encerrada ou ausente.");
  }
  const member = assertActiveMember(dataset.members, effectiveUserId, dataset.householdId);
  return {
    userId: member.userId,
    householdId: dataset.householdId,
    role: member.role,
    aiConsentEnabled: dataset.aiConsentEnabled,
  };
}
