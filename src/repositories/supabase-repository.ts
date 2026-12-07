import { createSupabaseServerClient, isSupabaseServerConfigured } from "@/security/supabase/server";
import type { Cents } from "@/domain/money";

export interface SupabaseLedgerPostingPayload {
  ledger_account_id: string;
  amount_cents: number | string;
}

/**
 * Repositório remoto para integração com Supabase PostgreSQL (quando configurado).
 * Todas as gravações contábeis passam pelas RPCs transacionais SECURITY DEFINER.
 */
export class SupabaseFinancialRepository {
  static isAvailable(): boolean {
    return isSupabaseServerConfigured();
  }

  async getAuthenticatedUserId(): Promise<string | null> {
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
    const { data, error } = await supabase.rpc("vita_post_journal_entry", {
      p_household_id: params.householdId,
      p_entry_date: params.entryDate,
      p_description: params.description,
      p_event_type: params.eventType,
      p_postings: params.postings.map((p) => ({
        ledger_account_id: p.ledgerAccountId,
        amount_cents: p.amountCents.toString(),
      })),
      p_idempotency_key: params.idempotencyKey ?? null,
      p_visibility: params.visibility ?? "shared",
    });

    if (error) {
      throw new Error(`Erro ao contabilizar no Supabase: ${error.message}`);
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
      throw new Error(`Erro ao estornar lançamento no Supabase: ${error.message}`);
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
      p_amount_cents: params.amountCents.toString(),
    });

    if (error) {
      throw new Error(`Erro ao alocar reserva no Supabase: ${error.message}`);
    }
    return String(data);
  }
}
