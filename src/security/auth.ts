import type { HouseholdMember, HouseholdRole, Visibility } from "@/domain/types";

export interface SecurityContext {
  userId: string;
  householdId: string;
  role: HouseholdRole;
  aiConsentEnabled: boolean;
}

export interface ScopedRecord {
  householdId: string;
  visibility: Visibility;
  ownerUserId: string;
}

export function canWriteRole(role: HouseholdRole): boolean {
  return role === "owner" || role === "partner" || role === "member";
}

export function canManageHouseholdRole(role: HouseholdRole): boolean {
  return role === "owner" || role === "partner";
}

export function canAccessScopedRecord(ctx: SecurityContext, record: ScopedRecord): boolean {
  if (record.householdId !== ctx.householdId) {
    return false;
  }
  if (record.visibility === "shared") {
    return true;
  }
  return record.ownerUserId === ctx.userId;
}

/**
 * Filtra registros respeitando isolamento multi-tenant e privacidade individual (Seção 15).
 * Dados pessoais (`private`) de outro integrante nunca entram em gráficos, totais ou agregações compartilhadas.
 */
export function filterAuthorizedRecords<T extends ScopedRecord>(
  ctx: SecurityContext,
  records: readonly T[],
  options: { includePersonalOwned?: boolean } = {},
): T[] {
  const includePersonal = options.includePersonalOwned ?? true;
  return records.filter((rec) => {
    if (rec.householdId !== ctx.householdId) return false;
    if (rec.visibility === "shared") return true;
    return includePersonal && rec.ownerUserId === ctx.userId;
  });
}

/**
 * Valida acesso de leitura/escrita por membro ativo (exclui usuários revogados).
 */
export function assertActiveMember(
  members: readonly HouseholdMember[],
  userId: string,
  householdId: string,
): HouseholdMember {
  const found = members.find(
    (m) => m.householdId === householdId && m.userId === userId && m.status === "active",
  );
  if (!found) {
    throw new Error("AUTH_FORBIDDEN: usuário não é membro ativo desta família.");
  }
  return found;
}

/**
 * Guard obrigatório antes de qualquer chamada externa de IA (Caso de Aceitação H e Seção 42.2).
 * Consentimento é sempre false por padrão e nunca é contornado.
 */
export function assertAiConsentGranted(aiConsentEnabled: boolean): void {
  if (!aiConsentEnabled) {
    throw new Error(
      "AI_CONSENT_REQUIRED: consentimento de IA está desabilitado; nenhuma chamada externa é permitida.",
    );
  }
}
