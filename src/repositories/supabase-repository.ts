import { createSupabaseServerClient } from "@/security/supabase/server";
import { isRemoteSupabaseConfigured } from "@/repositories/runtime-mode";
import { centsToJsonString, toCents, type Cents } from "@/domain/money";

export interface SupabaseLedgerPostingPayload {
  ledger_account_id: string;
  amount_cents: string;
}

export class RepositoryOperationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "RepositoryOperationError";
    this.code = code;
  }
}

/**
 * Repositório remoto para integração com Supabase PostgreSQL.
 * Todas as gravações contábeis passam pelas RPCs transacionais SECURITY DEFINER.
 * Valores monetários são transportados como strings inteiras para preservar BIGINT sem perda de precisão.
 */
export class SupabaseFinancialRepository {
  static isAvailable(): boolean {
    return isRemoteSupabaseConfigured();
  }

  async getAuthenticatedUserId(): Promise<string | null> {
    if (!SupabaseFinancialRepository.isAvailable()) {
      throw new RepositoryOperationError(
        "SUPABASE_NOT_CONFIGURED",
        "Supabase remoto não configurado.",
      );
    }
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return data.user.id;
  }

  async postJournalEntry(params: {
    householdId: string;
    entryDate: string;
    description: string;
    eventType: string;
    postings: Array<{ ledgerAccountId: string; amountCents: Cents }>;
    idempotencyKey?: string;
    visibility?: "shared" | "private";
  }): Promise<string> {
    const supabase = await createSupabaseServerClient();
    const payload: SupabaseLedgerPostingPayload[] = params.postings.map((p) => ({
      ledger_account_id: p.ledgerAccountId,
      amount_cents: centsToJsonString(p.amountCents),
    }));

    const { data, error } = await supabase.rpc("vita_post_journal_entry", {
      p_household_id: params.householdId,
      p_entry_date: params.entryDate,
      p_description: params.description,
      p_event_type: params.eventType,
      p_postings: payload,
      p_idempotency_key: params.idempotencyKey ?? null,
      p_visibility: params.visibility ?? "shared",
    });

    if (error) {
      throw new RepositoryOperationError("LEDGER_RPC_ERROR", `Erro ao contabilizar no Supabase: ${error.message}`);
    }
    return String(data);
  }

  async reverseJournalEntry(params: {
    householdId: string;
    entryId: string;
    reversalDate: string;
    reason: string;
  }): Promise<string> {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("vita_reverse_journal_entry", {
      p_household_id: params.householdId,
      p_entry_id: params.entryId,
      p_reversal_date: params.reversalDate,
      p_reason: params.reason,
    });

    if (error) {
      throw new RepositoryOperationError("LEDGER_REVERSAL_RPC_ERROR", `Erro ao estornar no Supabase: ${error.message}`);
    }
    return String(data);
  }

  async allocateReserveToGoal(params: {
    householdId: string;
    reserveId: string;
    goalId: string;
    amountCents: Cents;
  }): Promise<string> {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("vita_allocate_reserve_to_goal", {
      p_household_id: params.householdId,
      p_reserve_id: params.reserveId,
      p_goal_id: params.goalId,
      p_amount_cents: centsToJsonString(params.amountCents),
    });

    if (error) {
      throw new RepositoryOperationError("RESERVE_ALLOCATION_RPC_ERROR", `Erro ao alocar reserva no Supabase: ${error.message}`);
    }
    return String(data);
  }

  async fetchAccountBalances(householdId: string): Promise<
    Array<{
      accountId: string;
      name: string;
      calculatedBalanceCents: Cents;
      reconciledBalanceCents: Cents;
      reconciliationDiffCents: Cents;
    }>
  > {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("v_account_balances")
      .select("account_id, name, calculated_balance_cents, reconciled_balance_cents, reconciliation_diff_cents")
      .eq("household_id", householdId);

    if (error) {
      throw new RepositoryOperationError("FETCH_BALANCES_ERROR", error.message);
    }

    return (data ?? []).map((row) => ({
      accountId: String(row.account_id),
      name: String(row.name),
      calculatedBalanceCents: toCents(row.calculated_balance_cents as string | number),
      reconciledBalanceCents: toCents(row.reconciled_balance_cents as string | number),
      reconciliationDiffCents: toCents(row.reconciliation_diff_cents as string | number),
    }));
  }

  async fetchFinancialPreferences(householdId: string): Promise<
    Array<{
      id: string;
      preferenceKey: string;
      preferenceValue: string;
      source: string;
      scopeType: string;
      confidenceStatus: string;
      isInferred: boolean;
      visibility: "shared" | "private";
      ownerUserId: string;
    }>
  > {
    if (!SupabaseFinancialRepository.isAvailable()) {
      throw new RepositoryOperationError("SUPABASE_NOT_CONFIGURED", "Supabase remoto não configurado.");
    }
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("financial_preferences")
      .select(
        "id, preference_key, preference_value, source, scope_type, confidence_status, is_inferred, visibility, owner_user_id",
      )
      .eq("household_id", householdId);

    if (error) {
      throw new RepositoryOperationError("FETCH_PREFERENCES_ERROR", error.message);
    }

    return (data ?? []).map((row) => ({
      id: String(row.id),
      preferenceKey: String(row.preference_key),
      preferenceValue: JSON.stringify(row.preference_value),
      source: String(row.source),
      scopeType: String(row.scope_type ?? "household"),
      confidenceStatus: String(row.confidence_status ?? "explicit"),
      isInferred: Boolean(row.is_inferred),
      visibility: row.visibility === "private" ? "private" : "shared",
      ownerUserId: String(row.owner_user_id),
    }));
  }

  async upsertFinancialPreference(params: {
    householdId: string;
    ownerUserId: string;
    visibility: "shared" | "private";
    preferenceKey: string;
    preferenceValue: unknown;
    source: "explicit" | "category_correction" | "feedback";
    scopeType: "household" | "user";
    confidenceStatus: "explicit" | "inferred" | "hypothesis" | "proven";
    isInferred: boolean;
    isProtectedOverride?: boolean;
  }): Promise<void> {
    if (!SupabaseFinancialRepository.isAvailable()) {
      throw new RepositoryOperationError("SUPABASE_NOT_CONFIGURED", "Supabase remoto não configurado.");
    }
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from("financial_preferences").upsert(
      {
        household_id: params.householdId,
        owner_user_id: params.ownerUserId,
        visibility: params.visibility,
        preference_key: params.preferenceKey,
        preference_value: params.preferenceValue,
        source: params.source,
        scope_type: params.scopeType,
        confidence_status: params.confidenceStatus,
        is_inferred: params.isInferred,
        is_protected_override: params.isProtectedOverride ?? false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "household_id,owner_user_id,visibility,preference_key" },
    );
    if (error) {
      throw new RepositoryOperationError("UPSERT_PREFERENCE_ERROR", error.message);
    }
  }

  async saveFinancialHealthScore(params: {
    householdId: string;
    ownerUserId: string;
    visibility: "shared" | "private";
    periodYear: number;
    periodMonth: number;
    engineVersion: string;
    score: number | null;
    status: "unavailable" | "preliminary" | "regular";
    coverageRatio: number;
    riskCapApplied: number | null;
    stabilizationStage: string;
    dimensions: unknown;
    riskFactors: unknown;
  }): Promise<void> {
    if (!SupabaseFinancialRepository.isAvailable()) {
      throw new RepositoryOperationError("SUPABASE_NOT_CONFIGURED", "Supabase remoto não configurado.");
    }
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from("financial_health_scores").upsert(
      {
        household_id: params.householdId,
        owner_user_id: params.ownerUserId,
        visibility: params.visibility,
        period_year: params.periodYear,
        period_month: params.periodMonth,
        engine_version: params.engineVersion,
        score: params.score,
        status: params.status,
        coverage_ratio: params.coverageRatio,
        risk_cap_applied: params.riskCapApplied,
        stabilization_stage: params.stabilizationStage,
        dimensions: params.dimensions,
        risk_factors: params.riskFactors,
      },
      { onConflict: "household_id,visibility,owner_user_id,period_year,period_month,engine_version" },
    );
    if (error) {
      throw new RepositoryOperationError("SAVE_FHS_ERROR", error.message);
    }
  }

  async saveRecommendationFeedback(params: {
    householdId: string;
    recommendationId: string;
    action: "accepted" | "rejected" | "snoozed" | "not_applicable" | "review_requested";
    reason?: string | null;
    dataFingerprint: string;
    actorUserId: string;
  }): Promise<void> {
    if (!SupabaseFinancialRepository.isAvailable()) {
      throw new RepositoryOperationError("SUPABASE_NOT_CONFIGURED", "Supabase remoto não configurado.");
    }
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from("recommendation_feedback").insert({
      household_id: params.householdId,
      recommendation_id: params.recommendationId,
      action: params.action,
      reason: params.reason ?? null,
      data_fingerprint: params.dataFingerprint,
      actor_user_id: params.actorUserId,
    });
    if (error) {
      throw new RepositoryOperationError("SAVE_FEEDBACK_ERROR", error.message);
    }
  }
}
