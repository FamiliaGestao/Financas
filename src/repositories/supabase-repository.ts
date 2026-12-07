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
}
