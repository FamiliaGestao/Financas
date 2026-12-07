import { createSupabaseServerClient } from "@/security/supabase/server";
import { isRemoteSupabaseConfigured } from "@/repositories/runtime-mode";
import { centsToJsonString, toCents, type Cents } from "@/domain/money";
import type {
  Account,
  AiQuotaConfig,
  AiUsageLedgerEntry,
  Asset,
  Budget,
  CopilotConversation,
  CopilotDraftAction,
  CreditCard,
  Debt,
  FinancialGoal,
  FinancialHealthScoreResult,
  FinancialMission,
  FinancialPattern,
  FinancialPreference,
  FinancialReserve,
  FinancialSnapshot,
  FinancialTransaction,
  ForecastRecord,
  HouseholdMember,
  ImportBatch,
  IncomeSource,
  MonthlyClosure,
  NotificationItem,
  NotificationPreferences,
  PurchaseEvaluationRecord,
  ReceiptItemRecord,
  RecommendationItem,
  RecurringTransaction,
  SavingsOpportunity,
  SavingsVerificationResult,
  SimulationScenario,
  Visibility,
} from "@/domain/types";
import type { FinancialPersistenceContract } from "./persistence-contract";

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
 * Repositório remoto para integração com Supabase PostgreSQL (Gate C+ completo).
 * - Nunca faz fallback silencioso para LocalStore (Caso D12).
 * - Toda gravação contábil e de cota/draft crítica passa pelas RPCs SECURITY DEFINER.
 * - Valores monetários transportados como strings inteiras para preservar BIGINT sem perda de precisão.
 */
export class SupabaseFinancialRepository implements FinancialPersistenceContract {
  readonly mode = "supabase" as const;

  static isAvailable(): boolean {
    return isRemoteSupabaseConfigured();
  }

  private assertConfigured(): void {
    if (!SupabaseFinancialRepository.isAvailable()) {
      throw new RepositoryOperationError(
        "SUPABASE_NOT_CONFIGURED",
        "Supabase remoto não configurado. Fallback silencioso para LocalStore é proibido.",
      );
    }
  }

  private async queryTable<T>(
    table: string,
    columns: string,
    householdId: string,
    errorCode: string,
  ): Promise<T[]> {
    this.assertConfigured();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .eq("household_id", householdId);
    if (error) {
      throw new RepositoryOperationError(errorCode, `${table}: ${error.message}`);
    }
    return (data ?? []) as unknown as T[];
  }

  async getAuthenticatedUserId(): Promise<string | null> {
    this.assertConfigured();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return data.user.id;
  }

  async getHouseholdMembers(householdId: string): Promise<HouseholdMember[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "household_members",
      "id, household_id, user_id, display_name, role, status",
      householdId,
      "FETCH_MEMBERS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      userId: String(r.user_id),
      displayName: String(r.display_name),
      role: r.role as HouseholdMember["role"],
      status: r.status as HouseholdMember["status"],
    }));
  }

  async listAccounts(householdId: string): Promise<Account[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "accounts",
      "id, household_id, name, account_kind, ledger_account_id, reconciled_balance_cents, reconciled_at, overdraft_limit_cents, is_protected, visibility, owner_user_id, is_archived",
      householdId,
      "FETCH_ACCOUNTS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      accountKind: r.account_kind as Account["accountKind"],
      ledgerAccountId: String(r.ledger_account_id),
      reconciledBalanceCents: toCents(r.reconciled_balance_cents as string | number),
      reconciledAt: (r.reconciled_at as string | null) ?? null,
      overdraftLimitCents: toCents((r.overdraft_limit_cents as string | number) ?? 0),
      isProtected: Boolean(r.is_protected),
      visibility: (r.visibility === "private" ? "private" : "shared"),
      ownerUserId: String(r.owner_user_id),
      isArchived: Boolean(r.is_archived),
    }));
  }

  async listIncomeSources(householdId: string): Promise<IncomeSource[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "income_sources",
      "id, household_id, name, classification, predictability, expected_day, default_amount_cents, account_id, data_status, visibility, owner_user_id, is_active",
      householdId,
      "FETCH_INCOME_SOURCES_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      classification: r.classification as IncomeSource["classification"],
      predictability: r.predictability as IncomeSource["predictability"],
      expectedDay: r.expected_day !== null && r.expected_day !== undefined ? Number(r.expected_day) : null,
      defaultAmountCents:
        r.default_amount_cents !== null && r.default_amount_cents !== undefined
          ? toCents(r.default_amount_cents as string | number)
          : null,
      accountId: (r.account_id as string | null) ?? null,
      dataStatus: r.data_status as IncomeSource["dataStatus"],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      isActive: Boolean(r.is_active),
    }));
  }

  async listCreditCards(householdId: string): Promise<CreditCard[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "credit_cards",
      "id, household_id, name, last4, limit_cents, closing_day, due_day, liability_ledger_account_id, default_payment_account_id, recognition_policy, visibility, owner_user_id, is_archived",
      householdId,
      "FETCH_CARDS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      last4: (r.last4 as string | null) ?? null,
      limitCents: toCents(r.limit_cents as string | number),
      closingDay: Number(r.closing_day),
      dueDay: Number(r.due_day),
      liabilityLedgerAccountId: String(r.liability_ledger_account_id),
      defaultPaymentAccountId: (r.default_payment_account_id as string | null) ?? null,
      recognitionPolicy: r.recognition_policy as CreditCard["recognitionPolicy"],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      isArchived: Boolean(r.is_archived),
    }));
  }

  async listTransactions(householdId: string): Promise<FinancialTransaction[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "transactions",
      "id, household_id, idempotency_key, kind, status, description, amount_cents, purchase_date, due_date, settled_date, payment_method, account_id, destination_account_id, credit_card_id, category_id, income_source_id, recurring_id, parent_transaction_id, reversed_transaction_id, journal_entry_id, installment_count, notes, data_status, visibility, owner_user_id, created_by",
      householdId,
      "FETCH_TRANSACTIONS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      idempotencyKey: (r.idempotency_key as string | null) ?? null,
      kind: r.kind as FinancialTransaction["kind"],
      status: r.status as FinancialTransaction["status"],
      description: String(r.description),
      amountCents: toCents(r.amount_cents as string | number),
      purchaseDate: String(r.purchase_date),
      dueDate: (r.due_date as string | null) ?? null,
      settledDate: (r.settled_date as string | null) ?? null,
      paymentMethod: r.payment_method as FinancialTransaction["paymentMethod"],
      accountId: (r.account_id as string | null) ?? null,
      destinationAccountId: (r.destination_account_id as string | null) ?? null,
      creditCardId: (r.credit_card_id as string | null) ?? null,
      categoryId: (r.category_id as string | null) ?? null,
      incomeSourceId: (r.income_source_id as string | null) ?? null,
      recurringId: (r.recurring_id as string | null) ?? null,
      parentTransactionId: (r.parent_transaction_id as string | null) ?? null,
      reversedTransactionId: (r.reversed_transaction_id as string | null) ?? null,
      journalEntryId: (r.journal_entry_id as string | null) ?? null,
      installmentCount: Number(r.installment_count ?? 1),
      notes: (r.notes as string | null) ?? null,
      dataStatus: r.data_status as FinancialTransaction["dataStatus"],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdBy: String(r.created_by),
    }));
  }

  async listRecurrences(householdId: string): Promise<RecurringTransaction[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "recurring_transactions",
      "id, household_id, kind, description, amount_cents, frequency, day_of_month, next_due_date, category_id, account_id, credit_card_id, visibility, owner_user_id, is_active",
      householdId,
      "FETCH_RECURRENCES_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      kind: r.kind === "income" ? "income" : "expense",
      description: String(r.description),
      amountCents: toCents(r.amount_cents as string | number),
      frequency: r.frequency as RecurringTransaction["frequency"],
      dayOfMonth: r.day_of_month !== null && r.day_of_month !== undefined ? Number(r.day_of_month) : null,
      nextDueDate: String(r.next_due_date),
      categoryId: (r.category_id as string | null) ?? null,
      accountId: (r.account_id as string | null) ?? null,
      creditCardId: (r.credit_card_id as string | null) ?? null,
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      isActive: Boolean(r.is_active),
    }));
  }

  async postJournalEntry(params: {
    householdId: string;
    entryDate: string;
    description: string;
    eventType: string;
    postings: Array<{ ledgerAccountId: string; amountCents: Cents }>;
    idempotencyKey?: string;
    visibility?: Visibility;
  }): Promise<string> {
    this.assertConfigured();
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
    this.assertConfigured();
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

  async recordInstallmentPurchase(params: {
    householdId: string;
    creditCardId: string;
    expenseLedgerAccountId: string;
    categoryId: string | null;
    description: string;
    amountCents: Cents;
    purchaseDate: string;
    installmentCount: number;
    idempotencyKey?: string;
    visibility?: Visibility;
  }): Promise<string> {
    this.assertConfigured();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("vita_record_installment_purchase", {
      p_household_id: params.householdId,
      p_credit_card_id: params.creditCardId,
      p_expense_ledger_account_id: params.expenseLedgerAccountId,
      p_category_id: params.categoryId,
      p_description: params.description,
      p_amount_cents: centsToJsonString(params.amountCents),
      p_purchase_date: params.purchaseDate,
      p_installment_count: params.installmentCount,
      p_idempotency_key: params.idempotencyKey ?? null,
      p_visibility: params.visibility ?? "shared",
    });
    if (error) {
      throw new RepositoryOperationError("INSTALLMENT_PURCHASE_RPC_ERROR", error.message);
    }
    return String(data);
  }

  async allocateReserveToGoal(params: {
    householdId: string;
    reserveId: string;
    goalId: string;
    amountCents: Cents;
  }): Promise<string> {
    this.assertConfigured();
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
    this.assertConfigured();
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

  async listBudgets(householdId: string): Promise<Budget[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "budgets",
      "id, household_id, name, period_type, period_year, period_month, version, status, planned_income_cents, safety_margin_cents, notes, approved_by, approved_at, visibility, owner_user_id, created_by, created_at",
      householdId,
      "FETCH_BUDGETS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      periodType: r.period_type as Budget["periodType"],
      periodYear: Number(r.period_year),
      periodMonth: r.period_month !== null && r.period_month !== undefined ? Number(r.period_month) : null,
      version: Number(r.version),
      status: r.status as Budget["status"],
      plannedIncomeCents: toCents(r.planned_income_cents as string | number),
      safetyMarginCents: toCents(r.safety_margin_cents as string | number),
      categories: [],
      notes: (r.notes as string | null) ?? null,
      approvedBy: (r.approved_by as string | null) ?? null,
      approvedAt: (r.approved_at as string | null) ?? null,
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdBy: String(r.created_by),
      createdAt: String(r.created_at),
    }));
  }

  async listDebts(householdId: string): Promise<Debt[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "debts",
      "id, household_id, creditor, debt_type, original_amount_cents, current_balance_cents, monthly_interest_rate_bps, annual_cet_bps, total_installments, remaining_installments, installment_amount_cents, due_day, informed_payoff_cents, contract_terms, status, data_status, visibility, owner_user_id",
      householdId,
      "FETCH_DEBTS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      creditor: String(r.creditor),
      debtType: r.debt_type as Debt["debtType"],
      originalAmountCents:
        r.original_amount_cents !== null && r.original_amount_cents !== undefined
          ? toCents(r.original_amount_cents as string | number)
          : null,
      currentBalanceCents: toCents(r.current_balance_cents as string | number),
      monthlyInterestRateBps:
        r.monthly_interest_rate_bps !== null && r.monthly_interest_rate_bps !== undefined
          ? Number(r.monthly_interest_rate_bps)
          : null,
      annualCetBps:
        r.annual_cet_bps !== null && r.annual_cet_bps !== undefined ? Number(r.annual_cet_bps) : null,
      totalInstallments:
        r.total_installments !== null && r.total_installments !== undefined
          ? Number(r.total_installments)
          : null,
      remainingInstallments:
        r.remaining_installments !== null && r.remaining_installments !== undefined
          ? Number(r.remaining_installments)
          : null,
      installmentAmountCents:
        r.installment_amount_cents !== null && r.installment_amount_cents !== undefined
          ? toCents(r.installment_amount_cents as string | number)
          : null,
      dueDay: r.due_day !== null && r.due_day !== undefined ? Number(r.due_day) : null,
      informedPayoffCents:
        r.informed_payoff_cents !== null && r.informed_payoff_cents !== undefined
          ? toCents(r.informed_payoff_cents as string | number)
          : null,
      contractTerms: (r.contract_terms as string | null) ?? null,
      status: r.status as Debt["status"],
      dataStatus: r.data_status as Debt["dataStatus"],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async listReserves(householdId: string): Promise<FinancialReserve[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "financial_reserves",
      "id, household_id, name, account_id, balance_cents, is_protected, visibility, owner_user_id",
      householdId,
      "FETCH_RESERVES_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      accountId: (r.account_id as string | null) ?? null,
      balanceCents: toCents((r.balance_cents as string | number) ?? 0),
      allocatedCents: 0n,
      isProtected: Boolean(r.is_protected),
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async listGoals(householdId: string): Promise<FinancialGoal[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "financial_goals",
      "id, household_id, name, target_cents, deadline_date, priority, status, visibility, owner_user_id",
      householdId,
      "FETCH_GOALS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      targetCents: toCents(r.target_cents as string | number),
      allocatedCents: 0n,
      deadlineDate: (r.deadline_date as string | null) ?? null,
      priority: Number(r.priority ?? 1),
      status: r.status as FinancialGoal["status"],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async listAssets(householdId: string): Promise<Asset[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "assets",
      "id, household_id, name, asset_type, current_valuation_cents, valuation_date, valuation_source, valuation_method, is_estimated, monthly_maintenance_cents, linked_debt_id, visibility, owner_user_id",
      householdId,
      "FETCH_ASSETS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      assetType: r.asset_type as Asset["assetType"],
      currentValuationCents: toCents(r.current_valuation_cents as string | number),
      valuationDate: String(r.valuation_date),
      valuationSource: String(r.valuation_source),
      valuationMethod: r.valuation_method as Asset["valuationMethod"],
      isEstimated: Boolean(r.is_estimated),
      monthlyMaintenanceCents: toCents((r.monthly_maintenance_cents as string | number) ?? 0),
      linkedDebtId: (r.linked_debt_id as string | null) ?? null,
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async listSimulations(householdId: string): Promise<SimulationScenario[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "simulation_scenarios",
      "id, household_id, name, scenario_type, parameters, result_snapshot, created_by, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_SIMULATIONS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      name: String(r.name),
      scenarioType: r.scenario_type as SimulationScenario["scenarioType"],
      parameters: (r.parameters as SimulationScenario["parameters"]) ?? {},
      resultSnapshot: (r.result_snapshot as SimulationScenario["resultSnapshot"]) ?? {},
      createdBy: String(r.created_by),
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async listPurchaseEvaluations(householdId: string): Promise<PurchaseEvaluationRecord[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "purchase_evaluations",
      "id, household_id, item_name, amount_cents, payment_method, installment_count, urgency, necessity, classification, reasons, evaluated_by, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_PURCHASE_EVALS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      itemName: String(r.item_name),
      amountCents: toCents(r.amount_cents as string | number),
      paymentMethod: r.payment_method as PurchaseEvaluationRecord["paymentMethod"],
      installmentCount: Number(r.installment_count ?? 1),
      urgency: r.urgency as PurchaseEvaluationRecord["urgency"],
      necessity: r.necessity as PurchaseEvaluationRecord["necessity"],
      classification: r.classification as PurchaseEvaluationRecord["classification"],
      reasons: Array.isArray(r.reasons) ? (r.reasons as string[]) : [],
      evaluatedBy: String(r.evaluated_by),
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async listImportBatches(householdId: string): Promise<ImportBatch[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "import_batches",
      "id, household_id, account_id, file_name, file_hash, status, total_rows, imported_rows, skipped_duplicates, ambiguous_rows, created_by, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_IMPORTS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      accountId: String(r.account_id),
      fileName: String(r.file_name),
      fileHash: String(r.file_hash),
      status: r.status as ImportBatch["status"],
      totalRows: Number(r.total_rows ?? 0),
      importedRows: Number(r.imported_rows ?? 0),
      skippedDuplicates: Number(r.skipped_duplicates ?? 0),
      ambiguousRows: Number(r.ambiguous_rows ?? 0),
      createdBy: String(r.created_by),
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async listMonthlyClosures(householdId: string): Promise<MonthlyClosure[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "monthly_closures",
      "id, household_id, cycle_year, cycle_month, version, status, reconciliation_diff_cents, is_reconciled, snapshot, closed_by, closed_at, reopened_by, reopened_at, reopen_reason, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_CLOSURES_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      cycleYear: Number(r.cycle_year),
      cycleMonth: Number(r.cycle_month),
      version: Number(r.version),
      status: r.status as MonthlyClosure["status"],
      reconciliationDiffCents: toCents((r.reconciliation_diff_cents as string | number) ?? 0),
      isReconciled: Boolean(r.is_reconciled),
      snapshot: (r.snapshot as Record<string, unknown>) ?? {},
      closedBy: (r.closed_by as string | null) ?? null,
      closedAt: (r.closed_at as string | null) ?? null,
      reopenedBy: (r.reopened_by as string | null) ?? null,
      reopenedAt: (r.reopened_at as string | null) ?? null,
      reopenReason: (r.reopen_reason as string | null) ?? null,
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async listFinancialSnapshots(householdId: string): Promise<FinancialSnapshot[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "financial_snapshots",
      "id, household_id, snapshot_date, period_year, period_month, engine_version, planned_vs_realized, data_quality_summary, maturity_levels, fhs_version, visibility, owner_user_id",
      householdId,
      "FETCH_SNAPSHOTS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      snapshotDate: String(r.snapshot_date),
      periodYear: Number(r.period_year),
      periodMonth: Number(r.period_month),
      engineVersion: String(r.engine_version),
      plannedVsRealized: (r.planned_vs_realized as Record<string, string>) ?? {},
      dataQualitySummary: (r.data_quality_summary as Record<string, unknown> | null) ?? null,
      maturityLevels: (r.maturity_levels as Record<string, number> | null) ?? null,
      fhsVersion: (r.fhs_version as string | null) ?? null,
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async listFinancialPatterns(householdId: string): Promise<FinancialPattern[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "financial_patterns",
      "id, household_id, pattern_type, normalized_merchant, category_id, frequency, average_cents, confirmation_status, engine_version, idempotency_key, evidence, visibility, owner_user_id",
      householdId,
      "FETCH_PATTERNS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      patternType: r.pattern_type as FinancialPattern["patternType"],
      normalizedMerchant: (r.normalized_merchant as string | null) ?? null,
      categoryId: (r.category_id as string | null) ?? null,
      frequency: (r.frequency as FinancialPattern["frequency"]) ?? null,
      averageCents: toCents((r.average_cents as string | number) ?? 0),
      confirmationStatus: r.confirmation_status as FinancialPattern["confirmationStatus"],
      engineVersion: String(r.engine_version),
      idempotencyKey: String(r.idempotency_key),
      summary: String(r.normalized_merchant ?? r.pattern_type),
      evidence: Array.isArray(r.evidence) ? (r.evidence as string[]) : [],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async listRecommendations(householdId: string): Promise<RecommendationItem[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "recommendations",
      "id, household_id, engine_version, source_engine, priority_tier, priority_score, dedup_key, title, summary, status, valid_until, evidence, goal_impact, visibility, owner_user_id",
      householdId,
      "FETCH_RECOMMENDATIONS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      engineVersion: String(r.engine_version),
      sourceEngine: String(r.source_engine),
      priorityTier: r.priority_tier as RecommendationItem["priorityTier"],
      priorityScore: Number(r.priority_score ?? 0),
      dedupKey: String(r.dedup_key),
      title: String(r.title),
      summary: String(r.summary),
      suggestedAction: String(r.summary),
      potentialMonthlyCents: 0n,
      confidence: "medium",
      status: r.status as RecommendationItem["status"],
      validUntil: String(r.valid_until),
      goalImpact: null,
      evidence: Array.isArray(r.evidence) ? (r.evidence as string[]) : [],
      limitations: [],
      dataFingerprint: "",
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async listSavingsOpportunities(householdId: string): Promise<SavingsOpportunity[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "savings_opportunities",
      "id, household_id, rule_id, engine_version, category_id, overlap_group_id, title, period_start, period_end, historical_cents, reference_cents, monthly_potential_cents, annual_potential_cents, is_recurring, confidence, difficulty, qol_impact, suggested_action, assumptions, risks, evidence, valid_until, status, idempotency_key, visibility, owner_user_id",
      householdId,
      "FETCH_OPPORTUNITIES_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      ruleId: String(r.rule_id),
      engineVersion: String(r.engine_version),
      categoryId: (r.category_id as string | null) ?? null,
      overlapGroupId: String(r.overlap_group_id),
      coveredTransactionIds: [],
      title: String(r.title),
      periodStart: String(r.period_start),
      periodEnd: String(r.period_end),
      historicalCents: toCents((r.historical_cents as string | number) ?? 0),
      referenceCents: toCents((r.reference_cents as string | number) ?? 0),
      monthlyPotentialCents: toCents((r.monthly_potential_cents as string | number) ?? 0),
      annualPotentialCents: toCents((r.annual_potential_cents as string | number) ?? 0),
      isRecurring: Boolean(r.is_recurring),
      executionCostCents: 0n,
      confidence: r.confidence as SavingsOpportunity["confidence"],
      difficulty: r.difficulty as SavingsOpportunity["difficulty"],
      qolImpact: r.qol_impact as SavingsOpportunity["qolImpact"],
      suggestedAction: String(r.suggested_action),
      assumptions: Array.isArray(r.assumptions) ? (r.assumptions as string[]) : [],
      risks: Array.isArray(r.risks) ? (r.risks as string[]) : [],
      evidence: Array.isArray(r.evidence) ? (r.evidence as string[]) : [],
      validUntil: String(r.valid_until),
      status: r.status as SavingsOpportunity["status"],
      idempotencyKey: String(r.idempotency_key),
      respectsProtectedCategory: true,
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async listSavingsResults(householdId: string): Promise<SavingsVerificationResult[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "savings_results",
      "id, household_id, opportunity_id, mission_id, classification, potential_cents, observed_cents, difference_cents, compensated_by_other_categories, period_start, period_end, coverage_ratio, external_factors, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_SAVINGS_RESULTS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      opportunityId: (r.opportunity_id as string | null) ?? null,
      missionId: (r.mission_id as string | null) ?? null,
      classification: r.classification as SavingsVerificationResult["classification"],
      potentialCents: toCents((r.potential_cents as string | number) ?? 0),
      observedCents: toCents((r.observed_cents as string | number) ?? 0),
      differenceCents: toCents((r.difference_cents as string | number) ?? 0),
      compensatedByOtherCategories: Boolean(r.compensated_by_other_categories),
      compensationDeltaCents: 0n,
      periodStart: String(r.period_start),
      periodEnd: String(r.period_end),
      coverageRatio: Number(r.coverage_ratio ?? 0),
      externalFactors: Array.isArray(r.external_factors) ? (r.external_factors as string[]) : [],
      summary: String(r.classification),
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async listFinancialHealthScores(householdId: string): Promise<FinancialHealthScoreResult[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "financial_health_scores",
      "id, household_id, period_year, period_month, engine_version, score, status, coverage_ratio, risk_cap_applied, stabilization_stage, dimensions, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_FHS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      periodYear: Number(r.period_year),
      periodMonth: Number(r.period_month),
      engineVersion: String(r.engine_version),
      score: r.score !== null && r.score !== undefined ? Number(r.score) : null,
      uncappedScore: r.score !== null && r.score !== undefined ? Number(r.score) : null,
      status: r.status as FinancialHealthScoreResult["status"],
      coverageRatio: Number(r.coverage_ratio ?? 0),
      eligibleWeightPercent: 100,
      riskCapApplied:
        r.risk_cap_applied !== null && r.risk_cap_applied !== undefined
          ? Number(r.risk_cap_applied)
          : null,
      capReasons: [],
      stabilizationStage: r.stabilization_stage as FinancialHealthScoreResult["stabilizationStage"],
      dimensions: Array.isArray(r.dimensions) ? (r.dimensions as FinancialHealthScoreResult["dimensions"]) : [],
      positiveFactors: [],
      attentionFactors: [],
      improvementOpportunities: [],
      educationalDisclaimer:
        "O FHS é um indicador educacional interno, experimental, e não constitui score de crédito ou certificação financeira.",
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async listFinancialMissions(householdId: string): Promise<FinancialMission[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "financial_missions",
      "id, household_id, recommendation_id, goal_id, title, description, action_plan, due_date, priority, potential_impact_cents, observed_impact_cents, status, assigned_to, evidence, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_MISSIONS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      recommendationId: String(r.recommendation_id),
      goalId: (r.goal_id as string | null) ?? null,
      title: String(r.title),
      description: String(r.description),
      actionPlan: String(r.action_plan),
      dueDate: String(r.due_date),
      priority: Number(r.priority ?? 1),
      potentialImpactCents: toCents((r.potential_impact_cents as string | number) ?? 0),
      observedImpactCents:
        r.observed_impact_cents !== null && r.observed_impact_cents !== undefined
          ? toCents(r.observed_impact_cents as string | number)
          : null,
      status: r.status as FinancialMission["status"],
      assignedTo: (r.assigned_to as string | null) ?? null,
      verificationPending: r.observed_impact_cents === null,
      evidence: Array.isArray(r.evidence) ? (r.evidence as string[]) : [],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async listFinancialForecasts(householdId: string): Promise<ForecastRecord[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "financial_forecasts",
      "id, household_id, generated_at, target_date, horizon_days, method, engine_version, category_id, income_source_id, predicted_cents, actual_cents, error_cents, data_quality_grade, visibility, owner_user_id",
      householdId,
      "FETCH_FORECASTS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      generatedAt: String(r.generated_at),
      targetDate: String(r.target_date),
      horizonDays: Number(r.horizon_days),
      method: r.method as ForecastRecord["method"],
      engineVersion: String(r.engine_version),
      categoryId: (r.category_id as string | null) ?? null,
      incomeSourceId: (r.income_source_id as string | null) ?? null,
      predictedCents: toCents(r.predicted_cents as string | number),
      actualCents:
        r.actual_cents !== null && r.actual_cents !== undefined
          ? toCents(r.actual_cents as string | number)
          : null,
      errorCents:
        r.error_cents !== null && r.error_cents !== undefined
          ? toCents(r.error_cents as string | number)
          : null,
      dataQualityGrade: r.data_quality_grade as ForecastRecord["dataQualityGrade"],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }

  async fetchFinancialPreferences(householdId: string): Promise<FinancialPreference[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "financial_preferences",
      "id, household_id, preference_key, preference_value, source, scope_type, confidence_status, is_inferred, is_protected_override, visibility, owner_user_id, updated_at",
      householdId,
      "FETCH_PREFERENCES_ERROR",
    );

    return rows.map((row) => ({
      id: String(row.id),
      householdId: String(row.household_id),
      preferenceKey: String(row.preference_key),
      preferenceValue:
        typeof row.preference_value === "string"
          ? row.preference_value
          : JSON.stringify(row.preference_value),
      source: row.source as FinancialPreference["source"],
      scopeType: (row.scope_type === "user" ? "user" : "household"),
      confidenceStatus: (row.confidence_status as FinancialPreference["confidenceStatus"]) ?? "explicit",
      isInferred: Boolean(row.is_inferred),
      isProtectedOverride: Boolean(row.is_protected_override),
      visibility: row.visibility === "private" ? "private" : "shared",
      ownerUserId: String(row.owner_user_id),
      updatedAt: String(row.updated_at),
    }));
  }

  async upsertFinancialPreference(params: {
    householdId: string;
    ownerUserId: string;
    visibility: Visibility;
    preferenceKey: string;
    preferenceValue: string;
    source: "explicit" | "category_correction" | "feedback";
    scopeType: "household" | "user";
    confidenceStatus: "explicit" | "inferred" | "hypothesis" | "proven";
    isInferred: boolean;
    isProtectedOverride?: boolean;
  }): Promise<void> {
    this.assertConfigured();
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

  async saveFinancialHealthScore(params: FinancialHealthScoreResult): Promise<void> {
    this.assertConfigured();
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
        risk_factors: params.capReasons,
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
    this.assertConfigured();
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

  async getAiQuotaConfig(householdId: string): Promise<AiQuotaConfig | null> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "ai_quota_configs",
      "household_id, monthly_budget_usd_micros, monthly_call_limit, per_operation_max_tokens, is_enabled, family_consent_granted, updated_at",
      householdId,
      "FETCH_AI_QUOTA_ERROR",
    );
    const r = rows[0];
    if (!r) return null;
    return {
      householdId: String(r.household_id),
      monthlyBudgetUsdMicros: toCents((r.monthly_budget_usd_micros as string | number) ?? 0),
      monthlyCallLimit: Number(r.monthly_call_limit ?? 0),
      perOperationMaxTokens: Number(r.per_operation_max_tokens ?? 4096),
      isEnabled: Boolean(r.is_enabled),
      familyConsentGranted: Boolean(r.family_consent_granted),
      updatedAt: String(r.updated_at),
    };
  }

  async consumeAiQuota(params: {
    householdId: string;
    model: string;
    provider: string;
    feature: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsdMicros: bigint;
    usageMonth: string;
    visibility?: Visibility;
  }): Promise<string> {
    this.assertConfigured();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("vita_consume_ai_quota", {
      p_household_id: params.householdId,
      p_model: params.model,
      p_provider: params.provider,
      p_feature: params.feature,
      p_input_tokens: params.inputTokens,
      p_output_tokens: params.outputTokens,
      p_estimated_cost_usd_micros: centsToJsonString(params.estimatedCostUsdMicros),
      p_usage_month: params.usageMonth,
      p_visibility: params.visibility ?? "shared",
    });
    if (error) {
      throw new RepositoryOperationError("AI_QUOTA_RPC_ERROR", error.message);
    }
    return String(data);
  }

  async listAiUsageLedger(householdId: string, usageMonth?: string): Promise<AiUsageLedgerEntry[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "ai_usage_ledger",
      "id, household_id, actor_user_id, model, provider, feature, calls_count, input_tokens, output_tokens, estimated_cost_usd_micros, billed_cost_usd_micros, usage_month, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_AI_USAGE_ERROR",
    );
    return rows
      .filter((r) => !usageMonth || String(r.usage_month) === usageMonth)
      .map((r) => ({
        id: String(r.id),
        householdId: String(r.household_id),
        actorUserId: String(r.actor_user_id),
        model: String(r.model),
        provider: String(r.provider),
        feature: String(r.feature),
        callsCount: Number(r.calls_count ?? 1),
        inputTokens: Number(r.input_tokens ?? 0),
        outputTokens: Number(r.output_tokens ?? 0),
        estimatedCostUsdMicros: toCents((r.estimated_cost_usd_micros as string | number) ?? 0),
        billedCostUsdMicros:
          r.billed_cost_usd_micros !== null && r.billed_cost_usd_micros !== undefined
            ? toCents(r.billed_cost_usd_micros as string | number)
            : null,
        usageMonth: String(r.usage_month),
        visibility: r.visibility === "private" ? "private" : "shared",
        ownerUserId: String(r.owner_user_id),
        createdAt: String(r.created_at),
      }));
  }

  async listCopilotConversations(householdId: string): Promise<CopilotConversation[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "copilot_conversations",
      "id, household_id, scope, title, memory_enabled, messages, visibility, owner_user_id, created_at, updated_at",
      householdId,
      "FETCH_COPILOT_CONVS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      scope: r.scope === "personal" ? "personal" : "shared",
      title: String(r.title),
      memoryEnabled: Boolean(r.memory_enabled),
      messages: Array.isArray(r.messages) ? (r.messages as CopilotConversation["messages"]) : [],
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async listCopilotDraftActions(householdId: string): Promise<CopilotDraftAction[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "copilot_draft_actions",
      "id, household_id, conversation_id, action_type, status, title, current_state, proposed_change, justification, estimated_impact_cents, risks, assumptions, consequences, alternatives, context_fingerprint, idempotency_key, expires_at, applied_by, applied_at, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_DRAFT_ACTIONS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      conversationId: (r.conversation_id as string | null) ?? null,
      actionType: r.action_type as CopilotDraftAction["actionType"],
      status: r.status as CopilotDraftAction["status"],
      title: String(r.title),
      currentState: (r.current_state as CopilotDraftAction["currentState"]) ?? {},
      proposedChange: (r.proposed_change as CopilotDraftAction["proposedChange"]) ?? {},
      justification: String(r.justification),
      estimatedImpactCents: toCents((r.estimated_impact_cents as string | number) ?? 0),
      risks: Array.isArray(r.risks) ? (r.risks as string[]) : [],
      assumptions: Array.isArray(r.assumptions) ? (r.assumptions as string[]) : [],
      consequences: Array.isArray(r.consequences) ? (r.consequences as string[]) : [],
      alternatives: Array.isArray(r.alternatives) ? (r.alternatives as string[]) : [],
      contextFingerprint: String(r.context_fingerprint),
      idempotencyKey: String(r.idempotency_key),
      expiresAt: String(r.expires_at),
      appliedBy: (r.applied_by as string | null) ?? null,
      appliedAt: (r.applied_at as string | null) ?? null,
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async applyDraftAction(params: {
    householdId: string;
    draftId: string;
    currentFingerprint: string;
  }): Promise<string> {
    this.assertConfigured();
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("vita_apply_draft_action", {
      p_household_id: params.householdId,
      p_draft_id: params.draftId,
      p_current_fingerprint: params.currentFingerprint,
    });
    if (error) {
      throw new RepositoryOperationError("APPLY_DRAFT_RPC_ERROR", error.message);
    }
    return String(data);
  }

  async listNotifications(householdId: string): Promise<NotificationItem[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "notifications",
      "id, household_id, event_type, priority, title, body_safe_preview, body_detail, dedup_key, is_read, is_muted, visibility, owner_user_id, created_at",
      householdId,
      "FETCH_NOTIFICATIONS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      eventType: r.event_type as NotificationItem["eventType"],
      priority: r.priority as NotificationItem["priority"],
      title: String(r.title),
      bodySafePreview: String(r.body_safe_preview),
      bodyDetail: String(r.body_detail),
      dedupKey: String(r.dedup_key),
      isRead: Boolean(r.is_read),
      isMuted: Boolean(r.is_muted),
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
      createdAt: String(r.created_at),
    }));
  }

  async getNotificationPreferences(householdId: string, userId: string): Promise<NotificationPreferences | null> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "notification_preferences",
      "id, household_id, user_id, quiet_hours_start, quiet_hours_end, frequency, min_priority, hide_amounts_on_lock_screen, muted_event_types, updated_at",
      householdId,
      "FETCH_NOTIF_PREFS_ERROR",
    );
    const r = rows.find((item) => String(item.user_id) === userId);
    if (!r) return null;
    return {
      id: String(r.id),
      householdId: String(r.household_id),
      userId: String(r.user_id),
      quietHoursStart: Number(r.quiet_hours_start ?? 22),
      quietHoursEnd: Number(r.quiet_hours_end ?? 7),
      frequency: (r.frequency as NotificationPreferences["frequency"]) ?? "immediate",
      minPriority: (r.min_priority as NotificationPreferences["minPriority"]) ?? "medium",
      hideAmountsOnLockScreen: Boolean(r.hide_amounts_on_lock_screen ?? true),
      mutedEventTypes: Array.isArray(r.muted_event_types)
        ? (r.muted_event_types as NotificationPreferences["mutedEventTypes"])
        : [],
      updatedAt: String(r.updated_at),
    };
  }

  async listReceiptItems(householdId: string): Promise<ReceiptItemRecord[]> {
    const rows = await this.queryTable<Record<string, unknown>>(
      "receipt_items",
      "id, household_id, transaction_id, merchant_normalized, product_name, quantity, raw_unit, normalized_unit, normalized_quantity, unit_price_cents, total_price_cents, discount_cents, purchase_date, category_id, visibility, owner_user_id",
      householdId,
      "FETCH_RECEIPT_ITEMS_ERROR",
    );
    return rows.map((r) => ({
      id: String(r.id),
      householdId: String(r.household_id),
      transactionId: (r.transaction_id as string | null) ?? null,
      merchantNormalized: String(r.merchant_normalized),
      productName: String(r.product_name),
      quantity: Number(r.quantity),
      rawUnit: String(r.raw_unit),
      normalizedUnit: r.normalized_unit as ReceiptItemRecord["normalizedUnit"],
      normalizedQuantity: Number(r.normalized_quantity),
      unitPriceCents: toCents(r.unit_price_cents as string | number),
      totalPriceCents: toCents(r.total_price_cents as string | number),
      discountCents: toCents((r.discount_cents as string | number) ?? 0),
      purchaseDate: String(r.purchase_date),
      categoryId: (r.category_id as string | null) ?? null,
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    }));
  }
}
