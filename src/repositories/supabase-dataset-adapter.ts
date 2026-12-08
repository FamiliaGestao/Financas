import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES } from "@/domain/categories";
import { centsToJsonString, toCents, type Cents } from "@/domain/money";
import type {
  Account,
  AiUsageLedgerEntry,
  Asset,
  AssetValuationRecord,
  Budget,
  Category,
  CopilotConversation,
  CopilotDraftAction,
  CreditCard,
  CreditCardStatement,
  CreditCardStatementPayment,
  DataStatus,
  Debt,
  DebtPayment,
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
  Installment,
  LedgerAccount,
  LedgerJournalEntry,
  LedgerPosting,
  MerchantCategoryMapping,
  MonthlyClosure,
  NotificationEventType,
  NotificationItem,
  NotificationPreferences,
  PurchaseEvaluationRecord,
  ReceiptItemRecord,
  RecommendationFeedbackRecord,
  RecommendationItem,
  RecurringTransaction,
  SavingsOpportunity,
  SavingsVerificationResult,
  SeasonalEvent,
  SimulationScenario,
} from "@/domain/types";
import { createSupabaseServerClient } from "@/security/supabase/server";
import { RepositoryOperationError } from "./supabase-repository";
import type { AuditLogRecord, HouseholdDataset } from "./types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOMINAL_ALIASES: Record<string, string> = {
  INCOME_NOMINAL: "la-income-nominal",
  EXPENSE_NOMINAL: "la-expense-nominal",
  EQUITY_OPENING: "la-equity-opening",
  LIABILITY_DEBT: "la-debt-nominal",
};

const SEEDED_CATEGORY_NAME_TO_KEY: Record<string, string> = {
  "moradia": "moradia",
  "agua, energia e internet": "utilidades",
  "utilidades e contas": "utilidades",
  "alimentacao": "alimentacao",
  "supermercado": "supermercado",
  "alimentacao / supermercado": "supermercado",
  "transporte": "transporte",
  "combustivel": "combustivel",
  "saude": "saude",
  "educacao": "educacao",
  "lazer": "lazer",
  "lazer e viagens": "lazer",
  "restaurantes e delivery": "restaurantes",
  "compras pessoais": "compras_pessoais",
  "compras e vestuario": "compras_pessoais",
  "assinaturas": "assinaturas",
  "assinaturas e servicos": "assinaturas",
  "pets": "pets",
  "manutencao": "manutencao",
  "manutencao e casa": "manutencao",
  "impostos": "impostos",
  "impostos e taxas": "impostos",
  "dividas": "dividas",
  "financiamentos": "financiamentos",
  "projetos": "projetos",
  "outros": "outros",
  "salario": "salario",
  "pro-labore": "pro_labore",
  "comissao": "comissao",
  "trabalhos adicionais": "renda_extra",
  "renda extra": "renda_extra",
  "rendimentos": "rendimentos",
  "outras receitas": "outras_receitas",
  "reembolsos": "outras_receitas",
};

function normalizeLabel(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

export class IdCodec {
  private readonly logicalToDb = new Map<string, string>();
  private readonly dbToLogical = new Map<string, string>();

  constructor(private readonly householdId: string) {}

  registerAlias(logicalId: string, dbUuid: string): void {
    const normalizedDb = dbUuid.toLowerCase();
    this.logicalToDb.set(logicalId, normalizedDb);
    if (!this.dbToLogical.has(normalizedDb)) {
      this.dbToLogical.set(normalizedDb, logicalId);
    }
  }

  toDb(id: string): string {
    if (UUID_REGEX.test(id)) return id.toLowerCase();
    const mapped = this.logicalToDb.get(id);
    if (mapped) return mapped;
    const hash = crypto.createHash("sha256").update(`${this.householdId}:${id}`).digest();
    hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x40;
    hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
    const hex = hash.subarray(0, 16).toString("hex");
    const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
    this.registerAlias(id, uuid);
    return uuid;
  }

  toDbOrNull(id: string | null | undefined): string | null {
    if (!id) return null;
    return this.toDb(id);
  }

  toLogical(dbId: string): string {
    return this.dbToLogical.get(dbId.toLowerCase()) ?? dbId;
  }

  toLogicalOrNull(dbId: string | null | undefined): string | null {
    if (!dbId) return null;
    return this.toLogical(dbId);
  }
}

export interface RemoteDatasetHandle {
  userId: string;
  householdId: string;
  codec: IdCodec;
  before: HouseholdDataset;
}

type DbRow = Record<string, unknown>;

async function fetchRows(
  supabase: SupabaseClient,
  table: string,
  householdId: string,
  column = "household_id",
  orderCol?: string,
): Promise<DbRow[]> {
  let query = supabase.from(table).select("*").eq(column, householdId);
  if (orderCol) {
    query = query.order(orderCol, { ascending: true });
  }
  const { data, error } = await query;
  if (error) {
    throw new RepositoryOperationError("REMOTE_FETCH_ERROR", `${table}: ${error.message}`);
  }
  return (data ?? []) as DbRow[];
}

// The RPC uses SECURITY INVOKER and therefore the same session/RLS as the legacy reads.
const DATASET_TABLES = ["profiles","households","household_members","categories","ledger_accounts","ledger_journal_entries","ledger_postings","accounts","income_sources","credit_cards","credit_card_statements","credit_card_statement_payments","installments","recurring_transactions","transactions","financial_reserves","financial_goals","goal_allocations","budgets","budget_categories","seasonal_events","debts","debt_payments","assets","asset_valuations","simulation_scenarios","purchase_evaluations","import_batches","monthly_closures","financial_snapshots","financial_preferences","financial_patterns","merchant_category_mappings","financial_forecasts","financial_health_scores","savings_opportunities","savings_results","recommendations","recommendation_feedback","financial_missions","ai_quota_configs","ai_usage_ledger","copilot_conversations","copilot_draft_actions","notifications","notification_preferences","receipt_items","audit_logs"] as const;

type RowsForTables<T extends readonly string[]> = { -readonly [K in keyof T]: DbRow[] };
type DatasetRows = RowsForTables<typeof DATASET_TABLES>;

async function loadDatasetRows(supabase: SupabaseClient, userId: string, householdId: string): Promise<DatasetRows> {
  const { data, error } = await supabase.rpc("vita_read_household_dataset", { p_household_id: householdId });
  if (error) {
    // Backwards-compatible preview/rollback before migration 000007 is applied.
    // Never swallow authorization, timeout or unexpected database errors.
    if (error.code !== "PGRST202" && error.code !== "42883") {
      throw new RepositoryOperationError("REMOTE_FETCH_ERROR", error.message);
    }
    return Promise.all([
    fetchRows(supabase, "profiles", userId, "id"),
    fetchRows(supabase, "households", householdId, "id"),
    fetchRows(supabase, "household_members", householdId, "household_id", "created_at"),
    fetchRows(supabase, "categories", householdId, "household_id", "created_at"),
    fetchRows(supabase, "ledger_accounts", householdId, "household_id", "created_at"),
    fetchRows(supabase, "ledger_journal_entries", householdId, "household_id", "created_at"),
    fetchRows(supabase, "ledger_postings", householdId, "household_id", "created_at"),
    fetchRows(supabase, "accounts", householdId, "household_id", "created_at"),
    fetchRows(supabase, "income_sources", householdId, "household_id", "created_at"),
    fetchRows(supabase, "credit_cards", householdId, "household_id", "created_at"),
    fetchRows(supabase, "credit_card_statements", householdId, "household_id", "closing_date"),
    fetchRows(supabase, "credit_card_statement_payments", householdId, "household_id", "created_at"),
    fetchRows(supabase, "installments", householdId, "household_id", "due_date"),
    fetchRows(supabase, "recurring_transactions", householdId, "household_id", "created_at"),
    fetchRows(supabase, "transactions", householdId, "household_id", "created_at"),
    fetchRows(supabase, "financial_reserves", householdId, "household_id", "created_at"),
    fetchRows(supabase, "financial_goals", householdId, "household_id", "created_at"),
    fetchRows(supabase, "goal_allocations", householdId, "household_id", "created_at"),
    fetchRows(supabase, "budgets", householdId, "household_id", "created_at"),
    fetchRows(supabase, "budget_categories", householdId, "household_id", "created_at"),
    fetchRows(supabase, "seasonal_events", householdId, "household_id", "created_at"),
    fetchRows(supabase, "debts", householdId, "household_id", "created_at"),
    fetchRows(supabase, "debt_payments", householdId, "household_id", "created_at"),
    fetchRows(supabase, "assets", householdId, "household_id", "created_at"),
    fetchRows(supabase, "asset_valuations", householdId, "household_id", "created_at"),
    fetchRows(supabase, "simulation_scenarios", householdId, "household_id", "created_at"),
    fetchRows(supabase, "purchase_evaluations", householdId, "household_id", "created_at"),
    fetchRows(supabase, "import_batches", householdId, "household_id", "created_at"),
    fetchRows(supabase, "monthly_closures", householdId, "household_id", "created_at"),
    fetchRows(supabase, "financial_snapshots", householdId, "household_id", "created_at"),
    fetchRows(supabase, "financial_preferences", householdId, "household_id", "updated_at"),
    fetchRows(supabase, "financial_patterns", householdId, "household_id", "created_at"),
    fetchRows(supabase, "merchant_category_mappings", householdId, "household_id", "created_at"),
    fetchRows(supabase, "financial_forecasts", householdId, "household_id", "generated_at"),
    fetchRows(supabase, "financial_health_scores", householdId, "household_id", "created_at"),
    fetchRows(supabase, "savings_opportunities", householdId, "household_id", "created_at"),
    fetchRows(supabase, "savings_results", householdId, "household_id", "created_at"),
    fetchRows(supabase, "recommendations", householdId, "household_id", "created_at"),
    fetchRows(supabase, "recommendation_feedback", householdId, "household_id", "created_at"),
    fetchRows(supabase, "financial_missions", householdId, "household_id", "created_at"),
    fetchRows(supabase, "ai_quota_configs", householdId),
    fetchRows(supabase, "ai_usage_ledger", householdId, "household_id", "created_at"),
    fetchRows(supabase, "copilot_conversations", householdId, "household_id", "created_at"),
    fetchRows(supabase, "copilot_draft_actions", householdId, "household_id", "created_at"),
    fetchRows(supabase, "notifications", householdId, "household_id", "created_at"),
    fetchRows(supabase, "notification_preferences", householdId),
    fetchRows(supabase, "receipt_items", householdId, "household_id", "created_at"),
    fetchRows(supabase, "audit_logs", householdId, "household_id", "created_at"),
    ]);
  }
  if (!isObjectRecord(data)) {
    throw new RepositoryOperationError("REMOTE_FETCH_ERROR", "Dataset remoto ausente ou acesso não autorizado.");
  }
  const rowsByTable = DATASET_TABLES.map((table) => {
    const rows = data[table];
    if (!Array.isArray(rows) || !rows.every(isObjectRecord)) {
      throw new RepositoryOperationError("REMOTE_FETCH_ERROR", `Dataset remoto inválido: ${table}`);
    }
    return rows as DbRow[];
  });
  // Mapping preserves the exact order and length of DATASET_TABLES.
  return rowsByTable as DatasetRows;
}

function assertDbSuccess(error: { message: string } | null, context: string): void {
  if (error) {
    throw new RepositoryOperationError("REMOTE_WRITE_ERROR", `${context}: ${error.message}`);
  }
}

function cloneDataset(dataset: HouseholdDataset): HouseholdDataset {
  const serialized = JSON.stringify(dataset, (_k, v) =>
    typeof v === "bigint" ? { __vitaBigInt: v.toString() } : v,
  );
  return JSON.parse(serialized, (_k, v) => {
    if (v && typeof v === "object" && "__vitaBigInt" in v && typeof (v as { __vitaBigInt: unknown }).__vitaBigInt === "string") {
      return BigInt((v as { __vitaBigInt: string }).__vitaBigInt);
    }
    return v;
  }) as HouseholdDataset;
}

function optCents(value: unknown): Cents | null {
  if (value === null || value === undefined || value === "") return null;
  return toCents(value as string | number | bigint);
}

function jsonVal(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

async function resolveOrBootstrapHousehold(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ householdId: string }> {
  const { data: memberRows, error: memberErr } = await supabase
    .from("household_members")
    .select("household_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(1);

  if (memberErr) {
    throw new RepositoryOperationError("REMOTE_BOOTSTRAP_ERROR", memberErr.message);
  }

  const firstMember = memberRows?.[0];
  if (firstMember) {
    return { householdId: String(firstMember.household_id) };
  }

  const { data: userData } = await supabase.auth.getUser();
  const metaName =
    (userData.user?.user_metadata?.full_name as string | undefined)?.trim() ||
    userData.user?.email?.split("@")[0] ||
    "Titular";

  const { data: hhId, error: rpcErr } = await supabase.rpc("vita_bootstrap_user_household", {
    p_display_name: metaName,
    p_household_name: "Minha Família",
  });

  if (rpcErr || !hhId) {
    throw new RepositoryOperationError(
      "REMOTE_BOOTSTRAP_ERROR",
      rpcErr?.message ?? "Não foi possível inicializar o domicílio no Supabase.",
    );
  }

  return { householdId: String(hhId) };
}

export async function loadRemoteDataset(
  userId: string,
): Promise<{ dataset: HouseholdDataset; handle: RemoteDatasetHandle }> {
  const supabase = await createSupabaseServerClient();
  const { householdId } = await resolveOrBootstrapHousehold(supabase, userId);
  const codec = new IdCodec(householdId);

  const [
    profileRows,
    householdRows,
    memberRows,
    categoryRows,
    ledgerAccountRows,
    journalEntryRows,
    postingRows,
    accountRows,
    incomeSourceRows,
    creditCardRows,
    statementRows,
    statementPaymentRows,
    installmentRows,
    recurrenceRows,
    transactionRows,
    reserveRows,
    goalRows,
    goalAllocationRows,
    budgetRows,
    budgetCategoryRows,
    seasonalRows,
    debtRows,
    debtPaymentRows,
    assetRows,
    assetValuationRows,
    simulationRows,
    purchaseEvalRows,
    importBatchRows,
    closureRows,
    snapshotRows,
    preferenceRows,
    patternRows,
    mappingRows,
    forecastRows,
    fhsRows,
    opportunityRows,
    savingsResultRows,
    recommendationRows,
    feedbackRows,
    missionRows,
    aiQuotaRows,
    aiUsageRows,
    conversationRows,
    draftActionRows,
    notificationRows,
    notificationPrefRows,
    receiptItemRows,
    auditLogRows,
  ] = await loadDatasetRows(supabase, userId, householdId);

  const currentMemberRow = memberRows.find((m) => String(m.user_id) === userId && m.status === "active");
  const canWrite = currentMemberRow
    ? ["owner", "partner", "member"].includes(String(currentMemberRow.role))
    : false;

  // Register nominal ledger accounts and ensure LIABILITY_DEBT nominal account exists
  for (const row of ledgerAccountRows) {
    const accountType = String(row.account_type);
    const alias = NOMINAL_ALIASES[accountType];
    if (alias) {
      if (accountType !== "LIABILITY_DEBT" || normalizeLabel(String(row.name)) === "passivos e dividas") {
        codec.registerAlias(alias, String(row.id));
      }
    }
  }

  if (!ledgerAccountRows.some((r) => String(r.account_type) === "LIABILITY_DEBT") && canWrite) {
    const debtLaId = codec.toDb("la-debt-nominal");
    const { data: insertedLa, error: insertLaErr } = await supabase
      .from("ledger_accounts")
      .insert({
        id: debtLaId,
        household_id: householdId,
        name: "Passivos e Dívidas",
        account_type: "LIABILITY_DEBT",
        visibility: "shared",
        owner_user_id: userId,
        is_active: true,
      })
      .select("*")
      .single();
    if (!insertLaErr && insertedLa) {
      ledgerAccountRows.push(insertedLa as DbRow);
      codec.registerAlias("la-debt-nominal", String(insertedLa.id));
    }
  }

  // Map seeded categories and ensure all canonical domain default categories exist
  const presentKeys = new Set<string>();
  for (const row of categoryRows) {
    const norm = normalizeLabel(String(row.name));
    const key = SEEDED_CATEGORY_NAME_TO_KEY[norm];
    if (key) {
      codec.registerAlias(`cat-${key}`, String(row.id));
      presentKeys.add(key);
    }
  }

  if (canWrite) {
    const allDefaults = [...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES];
    const missingDefaults = allDefaults.filter((d) => !presentKeys.has(d.key));
    if (missingDefaults.length > 0) {
      const toInsert = missingDefaults.map((d) => ({
        id: codec.toDb(`cat-${d.key}`),
        household_id: householdId,
        name: d.name,
        kind: d.kind,
        management_class: d.managementClass,
        is_protected: d.isProtected,
        is_system: true,
      }));
      const { data: insertedCats } = await supabase.from("categories").insert(toInsert).select("*");
      if (insertedCats) {
        for (const c of insertedCats as DbRow[]) {
          categoryRows.push(c);
        }
      }
    }
  }

  const profile = profileRows[0];
  const household = householdRows[0];

  const reserveAllocSum = new Map<string, bigint>();
  const goalAllocSum = new Map<string, bigint>();
  for (const ga of goalAllocationRows) {
    const resId = String(ga.reserve_id);
    const gId = String(ga.goal_id);
    const amt = toCents(ga.amount_cents as string | number);
    reserveAllocSum.set(resId, (reserveAllocSum.get(resId) ?? 0n) + amt);
    goalAllocSum.set(gId, (goalAllocSum.get(gId) ?? 0n) + amt);
  }

  const postingsByEntry = new Map<string, LedgerPosting[]>();
  for (const p of postingRows) {
    const entryId = String(p.entry_id);
    const list = postingsByEntry.get(entryId) ?? [];
    list.push({
      id: String(p.id),
      ledgerAccountId: codec.toLogical(String(p.ledger_account_id)),
      amountCents: toCents(p.amount_cents as string | number),
    });
    postingsByEntry.set(entryId, list);
  }

  const categoriesByBudget = new Map<string, Budget["categories"]>();
  for (const bc of budgetCategoryRows) {
    const bId = String(bc.budget_id);
    const list = categoriesByBudget.get(bId) ?? [];
    list.push({
      id: String(bc.id),
      categoryId: codec.toLogical(String(bc.category_id)),
      envelopeName: String(bc.envelope_name),
      plannedCents: toCents(bc.planned_cents as string | number),
      isSeasonalProvision: Boolean(bc.is_seasonal_provision),
      isContinuous: Boolean(bc.is_continuous),
      notes: (bc.notes as string | null) ?? null,
    });
    categoriesByBudget.set(bId, list);
  }

  const aiCfgRow = aiQuotaRows[0];

  const dataset: HouseholdDataset = {
    householdId,
    householdName: household ? String(household.name) : "Minha Família",
    isDemoData: false,
    currentUserId: userId,
    aiConsentEnabled: Boolean(profile?.ai_consent_enabled),
    onboarding: {
      stage: (household?.onboarding_stage as HouseholdDataset["onboarding"]["stage"]) ?? "started",
      essentialMonthlyEstimateCents: optCents(household?.essential_monthly_estimate_cents),
      essentialDataStatus:
        (household?.essential_data_status as DataStatus) ?? "unknown",
      desiredStandardMonthlyCents: optCents(household?.desired_standard_monthly_cents),
      hasConfirmedNoDebts: Boolean(household?.has_confirmed_no_debts),
    },
    members: memberRows.map((m): HouseholdMember => ({
      id: String(m.id),
      householdId,
      userId: String(m.user_id),
      displayName: String(m.display_name),
      role: m.role as HouseholdMember["role"],
      status: m.status as HouseholdMember["status"],
    })),
    categories: categoryRows.map((c): Category => ({
      id: codec.toLogical(String(c.id)),
      householdId,
      parentId: codec.toLogicalOrNull(c.parent_id as string | null),
      name: String(c.name),
      kind: c.kind as Category["kind"],
      managementClass: c.management_class as Category["managementClass"],
      isProtected: Boolean(c.is_protected),
      isSystem: Boolean(c.is_system),
    })),
    ledgerAccounts: ledgerAccountRows.map((la): LedgerAccount => ({
      id: codec.toLogical(String(la.id)),
      householdId,
      name: String(la.name),
      accountType: la.account_type as LedgerAccount["accountType"],
      visibility: la.visibility === "private" ? "private" : "shared",
      ownerUserId: String(la.owner_user_id),
    })),
    journalEntries: journalEntryRows.map((je): LedgerJournalEntry => ({
      id: String(je.id),
      householdId,
      entryDate: String(je.entry_date),
      description: String(je.description),
      eventType: je.event_type as LedgerJournalEntry["eventType"],
      status: je.status === "reversed" ? "reversed" : "posted",
      reversesEntryId: (je.reverses_entry_id as string | null) ?? null,
      reversalReason: (je.reversal_reason as string | null) ?? null,
      idempotencyKey: (je.idempotency_key as string | null) ?? null,
      postedBy: String(je.posted_by),
      visibility: je.visibility === "private" ? "private" : "shared",
      ownerUserId: String(je.owner_user_id),
      postings: postingsByEntry.get(String(je.id)) ?? [],
    })),
    accounts: accountRows.map((a): Account => ({
      id: String(a.id),
      householdId,
      name: String(a.name),
      accountKind: a.account_kind as Account["accountKind"],
      ledgerAccountId: codec.toLogical(String(a.ledger_account_id)),
      reconciledBalanceCents: toCents(a.reconciled_balance_cents as string | number),
      reconciledAt: (a.reconciled_at as string | null) ?? null,
      overdraftLimitCents: toCents((a.overdraft_limit_cents as string | number) ?? 0),
      isProtected: Boolean(a.is_protected),
      visibility: a.visibility === "private" ? "private" : "shared",
      ownerUserId: String(a.owner_user_id),
      isArchived: Boolean(a.is_archived),
    })),
    incomeSources: incomeSourceRows.map((s): IncomeSource => ({
      id: String(s.id),
      householdId,
      name: String(s.name),
      classification: s.classification as IncomeSource["classification"],
      predictability: s.predictability as IncomeSource["predictability"],
      expectedDay: s.expected_day !== null && s.expected_day !== undefined ? Number(s.expected_day) : null,
      defaultAmountCents: optCents(s.default_amount_cents),
      accountId: (s.account_id as string | null) ?? null,
      dataStatus: s.data_status as DataStatus,
      visibility: s.visibility === "private" ? "private" : "shared",
      ownerUserId: String(s.owner_user_id),
      isActive: Boolean(s.is_active),
    })),
    creditCards: creditCardRows.map((cc): CreditCard => ({
      id: String(cc.id),
      householdId,
      name: String(cc.name),
      last4: (cc.last4 as string | null) ?? null,
      limitCents: toCents(cc.limit_cents as string | number),
      closingDay: Number(cc.closing_day),
      dueDay: Number(cc.due_day),
      liabilityLedgerAccountId: codec.toLogical(String(cc.liability_ledger_account_id)),
      defaultPaymentAccountId: (cc.default_payment_account_id as string | null) ?? null,
      recognitionPolicy: cc.recognition_policy as CreditCard["recognitionPolicy"],
      visibility: cc.visibility === "private" ? "private" : "shared",
      ownerUserId: String(cc.owner_user_id),
      isArchived: Boolean(cc.is_archived),
    })),
    statements: statementRows.map((st): CreditCardStatement => ({
      id: String(st.id),
      householdId,
      creditCardId: String(st.credit_card_id),
      cycleYear: Number(st.cycle_year),
      cycleMonth: Number(st.cycle_month),
      closingDate: String(st.closing_date),
      dueDate: String(st.due_date),
      totalCents: toCents((st.total_cents as string | number) ?? 0),
      paidCents: toCents((st.paid_cents as string | number) ?? 0),
      creditSurplusCents: toCents((st.credit_surplus_cents as string | number) ?? 0),
      status: st.status as CreditCardStatement["status"],
      visibility: st.visibility === "private" ? "private" : "shared",
      ownerUserId: String(st.owner_user_id),
    })),
    statementPayments: statementPaymentRows.map((sp): CreditCardStatementPayment => ({
      id: String(sp.id),
      statementId: String(sp.statement_id),
      creditCardId: String(sp.credit_card_id),
      accountId: String(sp.account_id),
      amountCents: toCents(sp.amount_cents as string | number),
      paymentDate: String(sp.payment_date),
      paymentKind: sp.payment_kind as CreditCardStatementPayment["paymentKind"],
      journalEntryId: String(sp.journal_entry_id),
    })),
    installments: installmentRows.map((inst): Installment => ({
      id: String(inst.id),
      householdId,
      transactionId: String(inst.transaction_id),
      creditCardId: String(inst.credit_card_id),
      statementId: (inst.statement_id as string | null) ?? null,
      installmentNumber: Number(inst.installment_number),
      totalInstallments: Number(inst.total_installments),
      amountCents: toCents(inst.amount_cents as string | number),
      dueDate: String(inst.due_date),
      status: inst.status as Installment["status"],
    })),
    recurrences: recurrenceRows.map((rc): RecurringTransaction => ({
      id: String(rc.id),
      householdId,
      kind: rc.kind as RecurringTransaction["kind"],
      description: String(rc.description),
      amountCents: toCents(rc.amount_cents as string | number),
      frequency: rc.frequency as RecurringTransaction["frequency"],
      dayOfMonth: rc.day_of_month !== null && rc.day_of_month !== undefined ? Number(rc.day_of_month) : null,
      nextDueDate: String(rc.next_due_date),
      categoryId: codec.toLogicalOrNull(rc.category_id as string | null),
      accountId: (rc.account_id as string | null) ?? null,
      creditCardId: (rc.credit_card_id as string | null) ?? null,
      visibility: rc.visibility === "private" ? "private" : "shared",
      ownerUserId: String(rc.owner_user_id),
      isActive: Boolean(rc.is_active),
    })),
    transactions: transactionRows.map((tx): FinancialTransaction => ({
      id: String(tx.id),
      householdId,
      idempotencyKey: (tx.idempotency_key as string | null) ?? null,
      kind: tx.kind as FinancialTransaction["kind"],
      status: tx.status as FinancialTransaction["status"],
      description: String(tx.description),
      amountCents: toCents(tx.amount_cents as string | number),
      purchaseDate: String(tx.purchase_date),
      dueDate: (tx.due_date as string | null) ?? null,
      settledDate: (tx.settled_date as string | null) ?? null,
      paymentMethod: tx.payment_method as FinancialTransaction["paymentMethod"],
      accountId: (tx.account_id as string | null) ?? null,
      destinationAccountId: (tx.destination_account_id as string | null) ?? null,
      creditCardId: (tx.credit_card_id as string | null) ?? null,
      categoryId: codec.toLogicalOrNull(tx.category_id as string | null),
      incomeSourceId: (tx.income_source_id as string | null) ?? null,
      recurringId: (tx.recurring_id as string | null) ?? null,
      parentTransactionId: (tx.parent_transaction_id as string | null) ?? null,
      reversedTransactionId: (tx.reversed_transaction_id as string | null) ?? null,
      journalEntryId: (tx.journal_entry_id as string | null) ?? null,
      installmentCount: Number(tx.installment_count ?? 1),
      notes: (tx.notes as string | null) ?? null,
      dataStatus: tx.data_status as DataStatus,
      visibility: tx.visibility === "private" ? "private" : "shared",
      ownerUserId: String(tx.owner_user_id),
      createdBy: String(tx.created_by),
    })),
    reserves: reserveRows.map((r): FinancialReserve => ({
      id: String(r.id),
      householdId,
      name: String(r.name),
      accountId: (r.account_id as string | null) ?? null,
      balanceCents: toCents((r.balance_cents as string | number) ?? 0),
      allocatedCents: reserveAllocSum.get(String(r.id)) ?? 0n,
      isProtected: Boolean(r.is_protected),
      visibility: r.visibility === "private" ? "private" : "shared",
      ownerUserId: String(r.owner_user_id),
    })),
    goals: goalRows.map((g): FinancialGoal => ({
      id: String(g.id),
      householdId,
      name: String(g.name),
      targetCents: toCents(g.target_cents as string | number),
      allocatedCents: goalAllocSum.get(String(g.id)) ?? 0n,
      plannedMonthlyContributionCents: 0n,
      deadlineDate: (g.deadline_date as string | null) ?? null,
      priority: Number(g.priority ?? 1),
      status: g.status as FinancialGoal["status"],
      visibility: g.visibility === "private" ? "private" : "shared",
      ownerUserId: String(g.owner_user_id),
    })),
    budgets: budgetRows.map((b): Budget => ({
      id: String(b.id),
      householdId,
      name: String(b.name),
      periodType: b.period_type as Budget["periodType"],
      periodYear: Number(b.period_year),
      periodMonth: b.period_month !== null && b.period_month !== undefined ? Number(b.period_month) : null,
      version: Number(b.version),
      status: b.status as Budget["status"],
      plannedIncomeCents: toCents((b.planned_income_cents as string | number) ?? 0),
      safetyMarginCents: toCents((b.safety_margin_cents as string | number) ?? 0),
      categories: categoriesByBudget.get(String(b.id)) ?? [],
      notes: (b.notes as string | null) ?? null,
      approvedBy: (b.approved_by as string | null) ?? null,
      approvedAt: (b.approved_at as string | null) ?? null,
      visibility: b.visibility === "private" ? "private" : "shared",
      ownerUserId: String(b.owner_user_id),
      createdBy: String(b.created_by),
      createdAt: String(b.created_at),
    })),
    seasonalEvents: seasonalRows.map((s): SeasonalEvent => ({
      id: String(s.id),
      householdId,
      name: String(s.name),
      categoryId: codec.toLogicalOrNull(s.category_id as string | null),
      expectedMonth: Number(s.expected_month),
      expectedAmountCents: toCents(s.expected_amount_cents as string | number),
      monthlyProvisionCents: toCents(s.monthly_provision_cents as string | number),
      recurrenceKind: s.recurrence_kind as SeasonalEvent["recurrenceKind"],
      visibility: s.visibility === "private" ? "private" : "shared",
      ownerUserId: String(s.owner_user_id),
      isActive: Boolean(s.is_active),
    })),
    debts: debtRows.map((d): Debt => ({
      id: String(d.id),
      householdId,
      creditor: String(d.creditor),
      debtType: d.debt_type as Debt["debtType"],
      originalAmountCents: optCents(d.original_amount_cents),
      currentBalanceCents: toCents(d.current_balance_cents as string | number),
      monthlyInterestRateBps:
        d.monthly_interest_rate_bps !== null && d.monthly_interest_rate_bps !== undefined
          ? Number(d.monthly_interest_rate_bps)
          : null,
      annualCetBps:
        d.annual_cet_bps !== null && d.annual_cet_bps !== undefined ? Number(d.annual_cet_bps) : null,
      totalInstallments:
        d.total_installments !== null && d.total_installments !== undefined
          ? Number(d.total_installments)
          : null,
      remainingInstallments:
        d.remaining_installments !== null && d.remaining_installments !== undefined
          ? Number(d.remaining_installments)
          : null,
      installmentAmountCents: optCents(d.installment_amount_cents),
      dueDay: d.due_day !== null && d.due_day !== undefined ? Number(d.due_day) : null,
      informedPayoffCents: optCents(d.informed_payoff_cents),
      contractTerms: (d.contract_terms as string | null) ?? null,
      status: d.status as Debt["status"],
      dataStatus: d.data_status as DataStatus,
      visibility: d.visibility === "private" ? "private" : "shared",
      ownerUserId: String(d.owner_user_id),
    })),
    debtPayments: debtPaymentRows.map((dp): DebtPayment => ({
      id: String(dp.id),
      householdId,
      debtId: String(dp.debt_id),
      accountId: String(dp.account_id),
      paymentDate: String(dp.payment_date),
      principalCents: toCents(dp.principal_cents as string | number),
      interestAndFeesCents: toCents(dp.interest_and_fees_cents as string | number),
      journalEntryId: (dp.journal_entry_id as string | null) ?? null,
      createdBy: String(dp.created_by),
    })),
    assets: assetRows.map((a): Asset => ({
      id: String(a.id),
      householdId,
      name: String(a.name),
      assetType: a.asset_type as Asset["assetType"],
      currentValuationCents: toCents(a.current_valuation_cents as string | number),
      valuationDate: String(a.valuation_date),
      valuationSource: String(a.valuation_source),
      valuationMethod: a.valuation_method as Asset["valuationMethod"],
      isEstimated: Boolean(a.is_estimated),
      monthlyMaintenanceCents: toCents((a.monthly_maintenance_cents as string | number) ?? 0),
      linkedDebtId: (a.linked_debt_id as string | null) ?? null,
      visibility: a.visibility === "private" ? "private" : "shared",
      ownerUserId: String(a.owner_user_id),
    })),
    assetValuations: assetValuationRows.map((av): AssetValuationRecord => ({
      id: String(av.id),
      householdId,
      assetId: String(av.asset_id),
      valuationCents: toCents(av.valuation_cents as string | number),
      valuationDate: String(av.valuation_date),
      source: String(av.source),
      method: av.method as AssetValuationRecord["method"],
      isEstimated: Boolean(av.is_estimated),
      createdBy: String(av.created_by),
    })),
    simulationScenarios: simulationRows.map((s): SimulationScenario => ({
      id: String(s.id),
      householdId,
      name: String(s.name),
      scenarioType: s.scenario_type as SimulationScenario["scenarioType"],
      parameters: (s.parameters as SimulationScenario["parameters"]) ?? {},
      resultSnapshot: (s.result_snapshot as SimulationScenario["resultSnapshot"]) ?? {},
      createdBy: String(s.created_by),
      visibility: s.visibility === "private" ? "private" : "shared",
      ownerUserId: String(s.owner_user_id),
      createdAt: String(s.created_at),
    })),
    purchaseEvaluations: purchaseEvalRows.map((p): PurchaseEvaluationRecord => ({
      id: String(p.id),
      householdId,
      itemName: String(p.item_name),
      amountCents: toCents(p.amount_cents as string | number),
      paymentMethod: p.payment_method as PurchaseEvaluationRecord["paymentMethod"],
      installmentCount: Number(p.installment_count ?? 1),
      urgency: p.urgency as PurchaseEvaluationRecord["urgency"],
      necessity: p.necessity as PurchaseEvaluationRecord["necessity"],
      classification: p.classification as PurchaseEvaluationRecord["classification"],
      reasons: Array.isArray(p.reasons) ? (p.reasons as string[]) : [],
      evaluatedBy: String(p.evaluated_by),
      visibility: p.visibility === "private" ? "private" : "shared",
      ownerUserId: String(p.owner_user_id),
      createdAt: String(p.created_at),
    })),
    importBatches: importBatchRows.map((b): ImportBatch => ({
      id: String(b.id),
      householdId,
      accountId: String(b.account_id),
      fileName: String(b.file_name),
      fileHash: String(b.file_hash),
      status: b.status as ImportBatch["status"],
      totalRows: Number(b.total_rows ?? 0),
      importedRows: Number(b.imported_rows ?? 0),
      skippedDuplicates: Number(b.skipped_duplicates ?? 0),
      ambiguousRows: Number(b.ambiguous_rows ?? 0),
      createdBy: String(b.created_by),
      visibility: b.visibility === "private" ? "private" : "shared",
      ownerUserId: String(b.owner_user_id),
      createdAt: String(b.created_at),
    })),
    monthlyClosures: closureRows.map((c): MonthlyClosure => ({
      id: String(c.id),
      householdId,
      cycleYear: Number(c.cycle_year),
      cycleMonth: Number(c.cycle_month),
      version: Number(c.version ?? 1),
      status: c.status as MonthlyClosure["status"],
      reconciliationDiffCents: toCents((c.reconciliation_diff_cents as string | number) ?? 0),
      isReconciled: Boolean(c.is_reconciled),
      snapshot: (c.snapshot as Record<string, unknown>) ?? {},
      closedBy: (c.closed_by as string | null) ?? null,
      closedAt: (c.closed_at as string | null) ?? null,
      reopenedBy: (c.reopened_by as string | null) ?? null,
      reopenedAt: (c.reopened_at as string | null) ?? null,
      reopenReason: (c.reopen_reason as string | null) ?? null,
      visibility: c.visibility === "private" ? "private" : "shared",
      ownerUserId: String(c.owner_user_id),
      createdAt: String(c.created_at),
    })),
    financialSnapshots: snapshotRows.map((s): FinancialSnapshot => {
      const forecastAcc = isObjectRecord(s.forecast_accuracy) ? s.forecast_accuracy : {};
      return {
        id: String(s.id),
        householdId,
        snapshotDate: String(s.snapshot_date),
        periodYear: Number(s.period_year),
        periodMonth: Number(s.period_month),
        engineVersion: String(s.engine_version),
        plannedVsRealized: (s.planned_vs_realized as Record<string, string>) ?? {},
        dataQualitySummary: (forecastAcc.dataQualitySummary as Record<string, unknown> | null) ?? null,
        maturityLevels: (forecastAcc.maturityLevels as Record<string, number> | null) ?? null,
        fhsVersion: (forecastAcc.fhsVersion as string | null) ?? null,
        visibility: s.visibility === "private" ? "private" : "shared",
        ownerUserId: String(s.owner_user_id),
      };
    }),
    financialPreferences: preferenceRows.map((p): FinancialPreference => {
      const pv = p.preference_value;
      if (isObjectRecord(pv) && "value" in pv) {
        return {
          id: String(p.id),
          householdId,
          preferenceKey: String(p.preference_key),
          preferenceValue: String(pv.value ?? ""),
          source: p.source as FinancialPreference["source"],
          scopeType: pv.scopeType as FinancialPreference["scopeType"],
          confidenceStatus: pv.confidenceStatus as FinancialPreference["confidenceStatus"],
          isInferred: typeof pv.isInferred === "boolean" ? pv.isInferred : undefined,
          isProtectedOverride: typeof pv.isProtectedOverride === "boolean" ? pv.isProtectedOverride : undefined,
          correctedBy: (pv.correctedBy as string | null) ?? null,
          evidence: Array.isArray(pv.evidence) ? (pv.evidence as string[]) : undefined,
          visibility: p.visibility === "private" ? "private" : "shared",
          ownerUserId: String(p.owner_user_id),
          updatedAt: String(p.updated_at),
        };
      }
      return {
        id: String(p.id),
        householdId,
        preferenceKey: String(p.preference_key),
        preferenceValue: typeof pv === "string" ? pv : JSON.stringify(pv ?? ""),
        source: p.source as FinancialPreference["source"],
        visibility: p.visibility === "private" ? "private" : "shared",
        ownerUserId: String(p.owner_user_id),
        updatedAt: String(p.updated_at),
      };
    }),
    financialPatterns: patternRows.map((fp): FinancialPattern => {
      const src = isObjectRecord(fp.source_reference) ? fp.source_reference : {};
      return {
        id: String(fp.id),
        householdId,
        patternType: fp.pattern_type as FinancialPattern["patternType"],
        normalizedMerchant: (fp.normalized_merchant as string | null) ?? null,
        categoryId: codec.toLogicalOrNull(fp.category_id as string | null),
        frequency: (fp.frequency as FinancialPattern["frequency"]) ?? null,
        averageCents: toCents((fp.average_cents as string | number) ?? 0),
        confirmationStatus: fp.confirmation_status as FinancialPattern["confirmationStatus"],
        engineVersion: String(fp.engine_version),
        idempotencyKey: String(fp.idempotency_key),
        summary: String(src.summary ?? fp.normalized_merchant ?? fp.pattern_type),
        evidence: Array.isArray(fp.evidence) ? (fp.evidence as string[]) : [],
        visibility: fp.visibility === "private" ? "private" : "shared",
        ownerUserId: String(fp.owner_user_id),
      };
    }),
    merchantCategoryMappings: mappingRows.map((m): MerchantCategoryMapping => ({
      id: String(m.id),
      householdId,
      normalizedMerchant: String(m.normalized_merchant),
      categoryId: codec.toLogical(String(m.category_id)),
      source: m.source as MerchantCategoryMapping["source"],
      confidenceScore: Number(m.confidence_score ?? 0.7),
      correctionCount: Number(m.correction_count ?? 0),
      visibility: m.visibility === "private" ? "private" : "shared",
      ownerUserId: String(m.owner_user_id),
      updatedAt: String(m.updated_at),
    })),
    financialForecasts: forecastRows.map((f): ForecastRecord => ({
      id: String(f.id),
      householdId,
      generatedAt: String(f.generated_at),
      targetDate: String(f.target_date),
      horizonDays: Number(f.horizon_days),
      method: f.method as ForecastRecord["method"],
      engineVersion: String(f.engine_version),
      categoryId: codec.toLogicalOrNull(f.category_id as string | null),
      incomeSourceId: (f.income_source_id as string | null) ?? null,
      predictedCents: toCents(f.predicted_cents as string | number),
      actualCents: optCents(f.actual_cents),
      errorCents: optCents(f.error_cents),
      dataQualityGrade: f.data_quality_grade as ForecastRecord["dataQualityGrade"],
      visibility: f.visibility === "private" ? "private" : "shared",
      ownerUserId: String(f.owner_user_id),
    })),
    financialHealthScores: fhsRows.map((s): FinancialHealthScoreResult => {
      const src = isObjectRecord(s.source_reference) ? s.source_reference : {};
      return {
        id: String(s.id),
        householdId,
        periodYear: Number(s.period_year),
        periodMonth: Number(s.period_month),
        engineVersion: String(s.engine_version),
        score: s.score !== null && s.score !== undefined ? Number(s.score) : null,
        uncappedScore:
          src.uncappedScore !== undefined && src.uncappedScore !== null ? Number(src.uncappedScore) : null,
        status: s.status as FinancialHealthScoreResult["status"],
        coverageRatio: Number(s.coverage_ratio ?? 0),
        eligibleWeightPercent: Number(src.eligibleWeightPercent ?? 0),
        riskCapApplied:
          s.risk_cap_applied !== null && s.risk_cap_applied !== undefined
            ? Number(s.risk_cap_applied)
            : null,
        capReasons: Array.isArray(s.risk_factors) ? (s.risk_factors as string[]) : [],
        stabilizationStage: s.stabilization_stage as FinancialHealthScoreResult["stabilizationStage"],
        dimensions: Array.isArray(s.dimensions)
          ? (s.dimensions as FinancialHealthScoreResult["dimensions"])
          : [],
        positiveFactors: Array.isArray(src.positiveFactors) ? (src.positiveFactors as string[]) : [],
        attentionFactors: Array.isArray(src.attentionFactors) ? (src.attentionFactors as string[]) : [],
        improvementOpportunities: Array.isArray(src.improvementOpportunities)
          ? (src.improvementOpportunities as string[])
          : [],
        educationalDisclaimer: String(src.educationalDisclaimer ?? ""),
        visibility: s.visibility === "private" ? "private" : "shared",
        ownerUserId: String(s.owner_user_id),
        createdAt: String(s.created_at),
      };
    }),
    savingsOpportunities: opportunityRows.map((o): SavingsOpportunity => {
      const src = isObjectRecord(o.source_reference) ? o.source_reference : {};
      return {
        id: String(o.id),
        householdId,
        ruleId: String(o.rule_id),
        engineVersion: String(o.engine_version),
        categoryId: codec.toLogicalOrNull(o.category_id as string | null),
        overlapGroupId: String(o.overlap_group_id),
        coveredTransactionIds: Array.isArray(src.coveredTransactionIds)
          ? (src.coveredTransactionIds as string[])
          : [],
        title: String(o.title),
        periodStart: String(o.period_start),
        periodEnd: String(o.period_end),
        historicalCents: toCents((o.historical_cents as string | number) ?? 0),
        referenceCents: toCents((o.reference_cents as string | number) ?? 0),
        monthlyPotentialCents: toCents((o.monthly_potential_cents as string | number) ?? 0),
        annualPotentialCents: toCents((o.annual_potential_cents as string | number) ?? 0),
        isRecurring: Boolean(o.is_recurring),
        executionCostCents: toCents((src.executionCostCents as string | number) ?? 0),
        confidence: o.confidence as SavingsOpportunity["confidence"],
        difficulty: o.difficulty as SavingsOpportunity["difficulty"],
        qolImpact: o.qol_impact as SavingsOpportunity["qolImpact"],
        suggestedAction: String(o.suggested_action),
        assumptions: Array.isArray(o.assumptions) ? (o.assumptions as string[]) : [],
        risks: Array.isArray(o.risks) ? (o.risks as string[]) : [],
        evidence: Array.isArray(o.evidence) ? (o.evidence as string[]) : [],
        validUntil: String(o.valid_until),
        status: o.status as SavingsOpportunity["status"],
        idempotencyKey: String(o.idempotency_key),
        respectsProtectedCategory: Boolean(src.respectsProtectedCategory ?? true),
        visibility: o.visibility === "private" ? "private" : "shared",
        ownerUserId: String(o.owner_user_id),
      };
    }),
    savingsResults: savingsResultRows.map((sr): SavingsVerificationResult => {
      const src = isObjectRecord(sr.source_reference) ? sr.source_reference : {};
      return {
        id: String(sr.id),
        householdId,
        opportunityId: (sr.opportunity_id as string | null) ?? null,
        missionId: (sr.mission_id as string | null) ?? null,
        classification: sr.classification as SavingsVerificationResult["classification"],
        potentialCents: toCents((sr.potential_cents as string | number) ?? 0),
        observedCents: toCents((sr.observed_cents as string | number) ?? 0),
        differenceCents: toCents((sr.difference_cents as string | number) ?? 0),
        compensatedByOtherCategories: Boolean(sr.compensated_by_other_categories),
        compensationDeltaCents: toCents((src.compensationDeltaCents as string | number) ?? 0),
        periodStart: String(sr.period_start),
        periodEnd: String(sr.period_end),
        coverageRatio: Number(sr.coverage_ratio ?? 0),
        externalFactors: Array.isArray(sr.external_factors) ? (sr.external_factors as string[]) : [],
        summary: String(src.summary ?? ""),
        visibility: sr.visibility === "private" ? "private" : "shared",
        ownerUserId: String(sr.owner_user_id),
        createdAt: String(sr.created_at),
      };
    }),
    recommendations: recommendationRows.map((r): RecommendationItem => {
      const src = isObjectRecord(r.source_reference) ? r.source_reference : {};
      return {
        id: String(r.id),
        householdId,
        engineVersion: String(r.engine_version),
        sourceEngine: String(r.source_engine),
        priorityTier: r.priority_tier as RecommendationItem["priorityTier"],
        priorityScore: Number(r.priority_score ?? 0),
        dedupKey: String(r.dedup_key),
        title: String(r.title),
        summary: String(r.summary),
        suggestedAction: String(src.suggestedAction ?? r.summary),
        potentialMonthlyCents: toCents((src.potentialMonthlyCents as string | number) ?? 0),
        confidence: (src.confidence as RecommendationItem["confidence"]) ?? "medium",
        status: r.status as RecommendationItem["status"],
        validUntil: String(r.valid_until),
        snoozeUntil: (src.snoozeUntil as string | null) ?? null,
        linkedOpportunityId: (src.linkedOpportunityId as string | null) ?? null,
        goalImpact: (r.goal_impact as RecommendationItem["goalImpact"]) ?? null,
        evidence: Array.isArray(r.evidence) ? (r.evidence as string[]) : [],
        limitations: Array.isArray(src.limitations) ? (src.limitations as string[]) : [],
        dataFingerprint: String(src.dataFingerprint ?? ""),
        visibility: r.visibility === "private" ? "private" : "shared",
        ownerUserId: String(r.owner_user_id),
      };
    }),
    recommendationFeedback: feedbackRows.map((fb): RecommendationFeedbackRecord => ({
      id: String(fb.id),
      householdId,
      recommendationId: String(fb.recommendation_id),
      action: fb.action as RecommendationFeedbackRecord["action"],
      reason: (fb.reason as string | null) ?? null,
      dataFingerprint: String(fb.data_fingerprint),
      actorUserId: String(fb.actor_user_id),
      createdAt: String(fb.created_at),
    })),
    financialMissions: missionRows.map((m): FinancialMission => {
      const src = isObjectRecord(m.source_reference) ? m.source_reference : {};
      return {
        id: String(m.id),
        householdId,
        recommendationId: String(m.recommendation_id),
        goalId: (m.goal_id as string | null) ?? null,
        title: String(m.title),
        description: String(m.description),
        actionPlan: String(m.action_plan),
        dueDate: String(m.due_date),
        priority: Number(m.priority ?? 1),
        potentialImpactCents: toCents((m.potential_impact_cents as string | number) ?? 0),
        observedImpactCents: optCents(m.observed_impact_cents),
        status: m.status as FinancialMission["status"],
        assignedTo: (m.assigned_to as string | null) ?? null,
        verificationPending: Boolean(src.verificationPending ?? false),
        evidence: Array.isArray(m.evidence) ? (m.evidence as string[]) : [],
        visibility: m.visibility === "private" ? "private" : "shared",
        ownerUserId: String(m.owner_user_id),
        createdAt: String(m.created_at),
        completedAt: (src.completedAt as string | null) ?? null,
      };
    }),
    intelligenceCache: {},
    aiQuotaConfig: aiCfgRow
      ? {
          householdId,
          monthlyBudgetUsdMicros: BigInt(String(aiCfgRow.monthly_budget_usd_micros ?? 500000)),
          monthlyCallLimit: Number(aiCfgRow.monthly_call_limit ?? 120),
          perOperationMaxTokens: Number(aiCfgRow.per_operation_max_tokens ?? 4096),
          isEnabled: Boolean(aiCfgRow.is_enabled),
          familyConsentGranted: Boolean(aiCfgRow.family_consent_granted),
          updatedAt: String(aiCfgRow.updated_at),
        }
      : {
          householdId,
          monthlyBudgetUsdMicros: 500_000n,
          monthlyCallLimit: 120,
          perOperationMaxTokens: 4096,
          isEnabled: false,
          familyConsentGranted: false,
          updatedAt: new Date().toISOString(),
        },
    aiUsageLedger: aiUsageRows.map((u): AiUsageLedgerEntry => ({
      id: String(u.id),
      householdId,
      actorUserId: String(u.actor_user_id),
      model: String(u.model),
      provider: String(u.provider),
      feature: String(u.feature),
      callsCount: Number(u.calls_count ?? 1),
      inputTokens: Number(u.input_tokens ?? 0),
      outputTokens: Number(u.output_tokens ?? 0),
      estimatedCostUsdMicros: BigInt(String(u.estimated_cost_usd_micros ?? 0)),
      billedCostUsdMicros:
        u.billed_cost_usd_micros !== null && u.billed_cost_usd_micros !== undefined
          ? BigInt(String(u.billed_cost_usd_micros))
          : null,
      usageMonth: String(u.usage_month),
      visibility: u.visibility === "private" ? "private" : "shared",
      ownerUserId: String(u.owner_user_id),
      createdAt: String(u.created_at),
    })),
    copilotConversations: conversationRows.map((c): CopilotConversation => ({
      id: String(c.id),
      householdId,
      scope: c.scope === "personal" ? "personal" : "shared",
      title: String(c.title),
      memoryEnabled: Boolean(c.memory_enabled),
      messages: Array.isArray(c.messages) ? (c.messages as CopilotConversation["messages"]) : [],
      visibility: c.visibility === "private" ? "private" : "shared",
      ownerUserId: String(c.owner_user_id),
      createdAt: String(c.created_at),
      updatedAt: String(c.updated_at),
    })),
    copilotDraftActions: draftActionRows.map((d): CopilotDraftAction => ({
      id: String(d.id),
      householdId,
      conversationId: (d.conversation_id as string | null) ?? null,
      actionType: d.action_type as CopilotDraftAction["actionType"],
      status: d.status as CopilotDraftAction["status"],
      title: String(d.title),
      currentState: (d.current_state as CopilotDraftAction["currentState"]) ?? {},
      proposedChange: (d.proposed_change as CopilotDraftAction["proposedChange"]) ?? {},
      justification: String(d.justification),
      estimatedImpactCents: toCents((d.estimated_impact_cents as string | number) ?? 0),
      risks: Array.isArray(d.risks) ? (d.risks as string[]) : [],
      assumptions: Array.isArray(d.assumptions) ? (d.assumptions as string[]) : [],
      consequences: Array.isArray(d.consequences) ? (d.consequences as string[]) : [],
      alternatives: Array.isArray(d.alternatives) ? (d.alternatives as string[]) : [],
      contextFingerprint: String(d.context_fingerprint),
      idempotencyKey: String(d.idempotency_key),
      expiresAt: String(d.expires_at),
      appliedBy: (d.applied_by as string | null) ?? null,
      appliedAt: (d.applied_at as string | null) ?? null,
      visibility: d.visibility === "private" ? "private" : "shared",
      ownerUserId: String(d.owner_user_id),
      createdAt: String(d.created_at),
    })),
    notifications: notificationRows.map((n): NotificationItem => ({
      id: String(n.id),
      householdId,
      eventType: n.event_type as NotificationEventType,
      priority: n.priority as NotificationItem["priority"],
      title: String(n.title),
      bodySafePreview: String(n.body_safe_preview),
      bodyDetail: String(n.body_detail),
      dedupKey: String(n.dedup_key),
      isRead: Boolean(n.is_read),
      isMuted: Boolean(n.is_muted),
      visibility: n.visibility === "private" ? "private" : "shared",
      ownerUserId: String(n.owner_user_id),
      createdAt: String(n.created_at),
    })),
    notificationPreferences: notificationPrefRows.map((np): NotificationPreferences => ({
      id: String(np.id),
      householdId,
      userId: String(np.user_id),
      quietHoursStart: Number(np.quiet_hours_start ?? 22),
      quietHoursEnd: Number(np.quiet_hours_end ?? 7),
      frequency: np.frequency as NotificationPreferences["frequency"],
      minPriority: np.min_priority as NotificationPreferences["minPriority"],
      hideAmountsOnLockScreen: Boolean(np.hide_amounts_on_lock_screen),
      mutedEventTypes: Array.isArray(np.muted_event_types)
        ? (np.muted_event_types as NotificationEventType[])
        : [],
      updatedAt: String(np.updated_at),
    })),
    receiptItems: receiptItemRows.map((ri): ReceiptItemRecord => ({
      id: String(ri.id),
      householdId,
      transactionId: (ri.transaction_id as string | null) ?? null,
      merchantNormalized: String(ri.merchant_normalized),
      productName: String(ri.product_name),
      quantity: Number(ri.quantity),
      rawUnit: String(ri.raw_unit),
      normalizedUnit: ri.normalized_unit as ReceiptItemRecord["normalizedUnit"],
      normalizedQuantity: Number(ri.normalized_quantity),
      unitPriceCents: toCents(ri.unit_price_cents as string | number),
      totalPriceCents: toCents(ri.total_price_cents as string | number),
      discountCents: toCents((ri.discount_cents as string | number) ?? 0),
      purchaseDate: String(ri.purchase_date),
      categoryId: codec.toLogicalOrNull(ri.category_id as string | null),
      visibility: ri.visibility === "private" ? "private" : "shared",
      ownerUserId: String(ri.owner_user_id),
    })),
    auditLogs: auditLogRows.map((al): AuditLogRecord => ({
      id: String(al.id),
      householdId,
      actorUserId: String(al.actor_user_id),
      action: String(al.action),
      entityType: String(al.entity_type),
      entityId: String(al.entity_id),
      reason: (al.reason as string | null) ?? null,
      createdAt: String(al.created_at),
    })),
  };

  const handle: RemoteDatasetHandle = {
    userId,
    householdId,
    codec,
    before: cloneDataset(dataset),
  };

  return { dataset, handle };
}

function diffById<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
): { added: T[]; updated: T[]; removed: T[] } {
  const beforeMap = new Map(before.map((item) => [item.id, item]));
  const afterMap = new Map(after.map((item) => [item.id, item]));
  const added: T[] = [];
  const updated: T[] = [];
  const removed: T[] = [];

  for (const item of after) {
    const prev = beforeMap.get(item.id);
    if (!prev) {
      added.push(item);
    } else if (jsonVal(prev) !== jsonVal(item)) {
      updated.push(item);
    }
  }

  for (const prev of before) {
    if (!afterMap.has(prev.id)) {
      removed.push(prev);
    }
  }

  return { added, updated, removed };
}

function sortTransactionsTopological(items: FinancialTransaction[]): FinancialTransaction[] {
  const pending = new Set(items.map((i) => i.id));
  const sorted: FinancialTransaction[] = [];
  let guard = 0;
  while (sorted.length < items.length && guard < items.length + 2) {
    guard += 1;
    let progressed = false;
    for (const item of items) {
      if (!pending.has(item.id)) continue;
      const waitingParent = item.parentTransactionId && pending.has(item.parentTransactionId);
      const waitingReversed = item.reversedTransactionId && pending.has(item.reversedTransactionId);
      if (!waitingParent && !waitingReversed) {
        sorted.push(item);
        pending.delete(item.id);
        progressed = true;
      }
    }
    if (!progressed) {
      for (const item of items) {
        if (pending.has(item.id)) sorted.push(item);
      }
      break;
    }
  }
  return sorted;
}

export async function syncRemoteDatasetChanges(params: {
  handle: RemoteDatasetHandle;
  after: HouseholdDataset;
}): Promise<void> {
  const { handle, after } = params;
  const { before, codec, householdId, userId } = handle;
  const supabase = await createSupabaseServerClient();

  // 1. Profile AI consent + Household onboarding / name
  if (before.aiConsentEnabled !== after.aiConsentEnabled) {
    const { error } = await supabase
      .from("profiles")
      .update({
        ai_consent_enabled: after.aiConsentEnabled,
        ai_consent_updated_at: new Date().toISOString(),
      })
      .eq("id", userId);
    assertDbSuccess(error, "profiles");
  }

  if (
    before.householdName !== after.householdName ||
    jsonVal(before.onboarding) !== jsonVal(after.onboarding)
  ) {
    const { error } = await supabase
      .from("households")
      .update({
        name: after.householdName,
        onboarding_stage: after.onboarding.stage,
        essential_monthly_estimate_cents:
          after.onboarding.essentialMonthlyEstimateCents !== null
            ? centsToJsonString(after.onboarding.essentialMonthlyEstimateCents)
            : null,
        essential_data_status: after.onboarding.essentialDataStatus,
        desired_standard_monthly_cents:
          after.onboarding.desiredStandardMonthlyCents !== null
            ? centsToJsonString(after.onboarding.desiredStandardMonthlyCents)
            : null,
        has_confirmed_no_debts: after.onboarding.hasConfirmedNoDebts,
      })
      .eq("id", householdId);
    assertDbSuccess(error, "households");
  }

  // 2. Categories & Ledger Accounts
  const catDiff = diffById(before.categories, after.categories);
  if (catDiff.added.length > 0) {
    const { error } = await supabase.from("categories").insert(
      catDiff.added.map((c) => ({
        id: codec.toDb(c.id),
        household_id: householdId,
        parent_id: codec.toDbOrNull(c.parentId),
        name: c.name,
        kind: c.kind,
        management_class: c.managementClass,
        is_protected: c.isProtected,
        is_system: c.isSystem,
      })),
    );
    assertDbSuccess(error, "categories.insert");
  }
  for (const c of catDiff.updated) {
    const { error } = await supabase
      .from("categories")
      .update({
        name: c.name,
        management_class: c.managementClass,
        is_protected: c.isProtected,
      })
      .eq("id", codec.toDb(c.id));
    assertDbSuccess(error, "categories.update");
  }

  // 2b. Recurrences (read diff before atomic financial unit so empty checks stay clean)
  const laDiff = diffById(before.ledgerAccounts, after.ledgerAccounts);
  const accDiff = diffById(before.accounts, after.accounts);
  const cardDiff = diffById(before.creditCards, after.creditCards);
  const stmtDiff = diffById(before.statements, after.statements);
  const jeDiff = diffById(before.journalEntries, after.journalEntries);
  const newPosts = jeDiff.added.filter((je) => !je.reversesEntryId);
  const newReversals = jeDiff.added.filter((je) => Boolean(je.reversesEntryId));
  const txDiff = diffById(before.transactions, after.transactions);
  const instDiff = diffById(before.installments, after.installments);
  const spDiff = diffById(before.statementPayments, after.statementPayments);
  const debtDiff = diffById(before.debts, after.debts);
  const dpDiff = diffById(before.debtPayments, after.debtPayments);

  const beforeAccMap = new Map(before.accounts.map((a) => [a.id, a]));
  const beforeStmtMap = new Map(before.statements.map((s) => [s.id, s]));
  const beforeDebtMap = new Map(before.debts.map((d) => [d.id, d]));

  const hasFinancialUnitChanges =
    laDiff.added.length > 0 ||
    accDiff.added.length > 0 ||
    accDiff.updated.length > 0 ||
    cardDiff.added.length > 0 ||
    cardDiff.updated.length > 0 ||
    stmtDiff.added.length > 0 ||
    stmtDiff.updated.length > 0 ||
    newPosts.length > 0 ||
    newReversals.length > 0 ||
    txDiff.added.length > 0 ||
    txDiff.updated.length > 0 ||
    instDiff.added.length > 0 ||
    instDiff.updated.length > 0 ||
    spDiff.added.length > 0 ||
    debtDiff.added.length > 0 ||
    debtDiff.updated.length > 0 ||
    dpDiff.added.length > 0;

  // 3. Atomic Financial Unit Commit (ACID single transaction: ledger + accounts + cards + statements + tx + installments + debts)
  if (hasFinancialUnitChanges) {
    const financialUnitPayload = {
      ledgerAccountsAdded: laDiff.added.map((la) => ({
        id: codec.toDb(la.id),
        name: la.name,
        accountType: la.accountType,
        visibility: la.visibility,
      })),
      accountsAdded: accDiff.added.map((a) => ({
        id: codec.toDb(a.id),
        name: a.name,
        accountKind: a.accountKind,
        ledgerAccountId: codec.toDb(a.ledgerAccountId),
        reconciledBalanceCents: centsToJsonString(a.reconciledBalanceCents),
        reconciledAt: a.reconciledAt ?? null,
        overdraftLimitCents: centsToJsonString(a.overdraftLimitCents),
        isProtected: a.isProtected,
        visibility: a.visibility,
        isArchived: a.isArchived,
      })),
      accountsUpdated: accDiff.updated.map((a) => {
        const prev = beforeAccMap.get(a.id);
        return {
          id: codec.toDb(a.id),
          expectedReconciledBalanceCents: prev
            ? centsToJsonString(prev.reconciledBalanceCents)
            : undefined,
          name: a.name,
          reconciledBalanceCents: centsToJsonString(a.reconciledBalanceCents),
          reconciledAt: a.reconciledAt ?? null,
          overdraftLimitCents: centsToJsonString(a.overdraftLimitCents),
          isProtected: a.isProtected,
          isArchived: a.isArchived,
        };
      }),
      creditCardsAdded: cardDiff.added.map((cc) => ({
        id: codec.toDb(cc.id),
        name: cc.name,
        last4: cc.last4 ?? null,
        limitCents: centsToJsonString(cc.limitCents),
        closingDay: cc.closingDay,
        dueDay: cc.dueDay,
        liabilityLedgerAccountId: codec.toDb(cc.liabilityLedgerAccountId),
        defaultPaymentAccountId: codec.toDbOrNull(cc.defaultPaymentAccountId),
        recognitionPolicy: cc.recognitionPolicy,
        visibility: cc.visibility,
        isArchived: cc.isArchived,
      })),
      creditCardsUpdated: cardDiff.updated.map((cc) => ({
        id: codec.toDb(cc.id),
        name: cc.name,
        limitCents: centsToJsonString(cc.limitCents),
        closingDay: cc.closingDay,
        dueDay: cc.dueDay,
        defaultPaymentAccountId: codec.toDbOrNull(cc.defaultPaymentAccountId),
        isArchived: cc.isArchived,
      })),
      statementsAdded: stmtDiff.added.map((st) => ({
        id: codec.toDb(st.id),
        creditCardId: codec.toDb(st.creditCardId),
        cycleYear: st.cycleYear,
        cycleMonth: st.cycleMonth,
        closingDate: st.closingDate,
        dueDate: st.dueDate,
        totalCents: centsToJsonString(st.totalCents),
        paidCents: centsToJsonString(st.paidCents),
        creditSurplusCents: centsToJsonString(st.creditSurplusCents),
        status: st.status,
        visibility: st.visibility,
      })),
      statementsUpdated: stmtDiff.updated.map((st) => {
        const prev = beforeStmtMap.get(st.id);
        return {
          id: codec.toDb(st.id),
          deltaTotalCents: centsToJsonString(st.totalCents - (prev?.totalCents ?? st.totalCents)),
          deltaPaidCents: centsToJsonString(st.paidCents - (prev?.paidCents ?? st.paidCents)),
          deltaSurplusCents: centsToJsonString(
            st.creditSurplusCents - (prev?.creditSurplusCents ?? st.creditSurplusCents),
          ),
          status: st.status,
        };
      }),
      journalEntriesAdded: newPosts.map((je) => ({
        logicalId: je.id,
        entryDate: je.entryDate,
        description: je.description,
        eventType: je.eventType,
        postings: je.postings.map((p) => ({
          ledger_account_id: codec.toDb(p.ledgerAccountId),
          amount_cents: centsToJsonString(p.amountCents),
        })),
        idempotencyKey: je.idempotencyKey ?? je.id,
        visibility: je.visibility,
      })),
      journalReversalsAdded: newReversals.map((rev) => ({
        logicalId: rev.id,
        reversesEntryId: rev.reversesEntryId ? codec.toDb(rev.reversesEntryId) : null,
        reversalDate: rev.entryDate,
        reason: rev.reversalReason ?? "Estorno solicitado pelo usuário",
      })),
      transactionsAdded: sortTransactionsTopological(txDiff.added).map((tx) => ({
        id: codec.toDb(tx.id),
        idempotencyKey: tx.idempotencyKey ?? tx.id,
        kind: tx.kind,
        status: tx.status,
        description: tx.description,
        amountCents: centsToJsonString(tx.amountCents),
        purchaseDate: tx.purchaseDate,
        dueDate: tx.dueDate ?? null,
        settledDate: tx.settledDate ?? null,
        paymentMethod: tx.paymentMethod,
        accountId: codec.toDbOrNull(tx.accountId),
        destinationAccountId: codec.toDbOrNull(tx.destinationAccountId),
        creditCardId: codec.toDbOrNull(tx.creditCardId),
        categoryId: codec.toDbOrNull(tx.categoryId),
        incomeSourceId: codec.toDbOrNull(tx.incomeSourceId),
        recurringId: codec.toDbOrNull(tx.recurringId),
        parentTransactionId: codec.toDbOrNull(tx.parentTransactionId),
        reversedTransactionId: codec.toDbOrNull(tx.reversedTransactionId),
        journalEntryId: tx.journalEntryId ?? null,
        installmentCount: Math.min(120, Math.max(1, tx.installmentCount || 1)),
        notes: tx.notes ?? null,
        dataStatus: tx.dataStatus,
        visibility: tx.visibility,
      })),
      transactionsUpdated: txDiff.updated.map((tx) => ({
        id: codec.toDb(tx.id),
        status: tx.status,
        description: tx.description,
        categoryId: codec.toDbOrNull(tx.categoryId),
        settledDate: tx.settledDate ?? null,
        notes: tx.notes ?? null,
        dataStatus: tx.dataStatus,
      })),
      installmentsAdded: instDiff.added.map((i) => ({
        id: codec.toDb(i.id),
        transactionId: codec.toDb(i.transactionId),
        creditCardId: codec.toDb(i.creditCardId),
        statementId: codec.toDbOrNull(i.statementId),
        installmentNumber: i.installmentNumber,
        totalInstallments: i.totalInstallments,
        amountCents: centsToJsonString(i.amountCents),
        dueDate: i.dueDate,
        status: i.status,
      })),
      installmentsUpdated: instDiff.updated.map((i) => ({
        id: codec.toDb(i.id),
        statementId: codec.toDbOrNull(i.statementId),
        status: i.status,
      })),
      statementPaymentsAdded: spDiff.added.map((sp) => ({
        id: codec.toDb(sp.id),
        statementId: codec.toDb(sp.statementId),
        creditCardId: codec.toDb(sp.creditCardId),
        accountId: codec.toDb(sp.accountId),
        amountCents: centsToJsonString(sp.amountCents),
        paymentDate: sp.paymentDate,
        paymentKind: sp.paymentKind,
        journalEntryId: sp.journalEntryId,
      })),
      debtsAdded: debtDiff.added.map((d) => ({
        id: codec.toDb(d.id),
        creditor: d.creditor,
        debtType: d.debtType,
        originalAmountCents:
          d.originalAmountCents !== null ? centsToJsonString(d.originalAmountCents) : null,
        currentBalanceCents: centsToJsonString(d.currentBalanceCents),
        monthlyInterestRateBps: d.monthlyInterestRateBps,
        annualCetBps: d.annualCetBps,
        totalInstallments: d.totalInstallments,
        remainingInstallments: d.remainingInstallments,
        installmentAmountCents:
          d.installmentAmountCents !== null ? centsToJsonString(d.installmentAmountCents) : null,
        dueDay: d.dueDay,
        informedPayoffCents:
          d.informedPayoffCents !== null ? centsToJsonString(d.informedPayoffCents) : null,
        contractTerms: d.contractTerms ?? null,
        status: d.status,
        dataStatus: d.dataStatus,
        visibility: d.visibility,
      })),
      debtsUpdated: debtDiff.updated.map((d) => {
        const prev = beforeDebtMap.get(d.id);
        const deltaPrincipal = prev ? prev.currentBalanceCents - d.currentBalanceCents : 0n;
        const deltaRem =
          prev && prev.remainingInstallments !== null && d.remainingInstallments !== null
            ? prev.remainingInstallments - d.remainingInstallments
            : 0;
        return {
          id: codec.toDb(d.id),
          deltaPrincipalCents: centsToJsonString(deltaPrincipal),
          deltaRemainingInstallments: deltaRem,
          status: d.status,
          dataStatus: d.dataStatus,
        };
      }),
      debtPaymentsAdded: dpDiff.added.map((dp) => ({
        id: codec.toDb(dp.id),
        debtId: codec.toDb(dp.debtId),
        accountId: codec.toDb(dp.accountId),
        paymentDate: dp.paymentDate,
        principalCents: centsToJsonString(dp.principalCents),
        interestAndFeesCents: centsToJsonString(dp.interestAndFeesCents),
        journalEntryId: dp.journalEntryId ?? null,
      })),
    };

    const { error: commitErr } = await supabase.rpc("vita_commit_financial_unit", {
      p_household_id: householdId,
      p_payload: financialUnitPayload,
    });
    assertDbSuccess(commitErr, "vita_commit_financial_unit");
  }

  // 4. Income Sources & Recurrences (post-accounts/cards commit)
  const incDiff = diffById(before.incomeSources, after.incomeSources);
  if (incDiff.added.length > 0) {
    const { error } = await supabase.from("income_sources").insert(
      incDiff.added.map((s) => ({
        id: codec.toDb(s.id),
        household_id: householdId,
        name: s.name,
        classification: s.classification,
        predictability: s.predictability,
        expected_day: s.expectedDay,
        default_amount_cents:
          s.defaultAmountCents !== null ? centsToJsonString(s.defaultAmountCents) : null,
        account_id: codec.toDbOrNull(s.accountId),
        data_status: s.dataStatus,
        visibility: s.visibility,
        owner_user_id: userId,
        is_active: s.isActive,
      })),
    );
    assertDbSuccess(error, "income_sources.insert");
  }
  for (const s of incDiff.updated) {
    const { error } = await supabase
      .from("income_sources")
      .update({
        name: s.name,
        classification: s.classification,
        predictability: s.predictability,
        expected_day: s.expectedDay,
        default_amount_cents:
          s.defaultAmountCents !== null ? centsToJsonString(s.defaultAmountCents) : null,
        account_id: codec.toDbOrNull(s.accountId),
        data_status: s.dataStatus,
        is_active: s.isActive,
      })
      .eq("id", codec.toDb(s.id));
    assertDbSuccess(error, "income_sources.update");
  }

  const recDiff = diffById(before.recurrences, after.recurrences);
  if (recDiff.added.length > 0) {
    const { error } = await supabase.from("recurring_transactions").insert(
      recDiff.added.map((r) => ({
        id: codec.toDb(r.id),
        household_id: householdId,
        kind: r.kind,
        description: r.description,
        amount_cents: centsToJsonString(r.amountCents),
        frequency: r.frequency,
        day_of_month: r.dayOfMonth ?? null,
        next_due_date: r.nextDueDate,
        category_id: codec.toDbOrNull(r.categoryId),
        account_id: codec.toDbOrNull(r.accountId),
        credit_card_id: codec.toDbOrNull(r.creditCardId),
        visibility: r.visibility,
        owner_user_id: userId,
        is_active: r.isActive,
      })),
    );
    assertDbSuccess(error, "recurring_transactions.insert");
  }
  for (const r of recDiff.updated) {
    const { error } = await supabase
      .from("recurring_transactions")
      .update({
        description: r.description,
        amount_cents: centsToJsonString(r.amountCents),
        frequency: r.frequency,
        next_due_date: r.nextDueDate,
        is_active: r.isActive,
      })
      .eq("id", codec.toDb(r.id));
    assertDbSuccess(error, "recurring_transactions.update");
  }

  // 6. Reserves, Goals, Goal Allocations (RPC)
  const resDiff = diffById(before.reserves, after.reserves);
  if (resDiff.added.length > 0) {
    const { error } = await supabase.from("financial_reserves").insert(
      resDiff.added.map((r) => ({
        id: codec.toDb(r.id),
        household_id: householdId,
        name: r.name,
        account_id: codec.toDbOrNull(r.accountId),
        balance_cents: centsToJsonString(r.balanceCents),
        is_protected: r.isProtected,
        visibility: r.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "financial_reserves.insert");
  }
  const beforeResOccMap = new Map(before.reserves.map((r) => [r.id, r]));
  for (const r of resDiff.updated) {
    const prev = beforeResOccMap.get(r.id);
    let query = supabase
      .from("financial_reserves")
      .update({
        name: r.name,
        balance_cents: centsToJsonString(r.balanceCents),
        is_protected: r.isProtected,
      })
      .eq("id", codec.toDb(r.id));
    if (prev) {
      query = query.eq("balance_cents", centsToJsonString(prev.balanceCents));
    }
    const { data: updatedRows, error } = await query.select("id");
    assertDbSuccess(error, "financial_reserves.update");
    if (prev && (!updatedRows || updatedRows.length === 0)) {
      throw new RepositoryOperationError(
        "CONCURRENT_MODIFICATION_CONFLICT",
        `CONCURRENT_MODIFICATION_CONFLICT: reserve ${r.id} modified concurrently`,
      );
    }
  }

  const goalDiff = diffById(before.goals, after.goals);
  if (goalDiff.added.length > 0) {
    const { error } = await supabase.from("financial_goals").insert(
      goalDiff.added.map((g) => ({
        id: codec.toDb(g.id),
        household_id: householdId,
        name: g.name,
        target_cents: centsToJsonString(g.targetCents),
        deadline_date: g.deadlineDate ?? null,
        priority: g.priority,
        status: g.status,
        visibility: g.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "financial_goals.insert");
  }
  for (const g of goalDiff.updated) {
    const { error } = await supabase
      .from("financial_goals")
      .update({
        name: g.name,
        target_cents: centsToJsonString(g.targetCents),
        deadline_date: g.deadlineDate ?? null,
        priority: g.priority,
        status: g.status,
      })
      .eq("id", codec.toDb(g.id));
    assertDbSuccess(error, "financial_goals.update");
  }

  const beforeResMap = new Map(before.reserves.map((r) => [r.id, r]));
  const beforeGoalMap = new Map(before.goals.map((g) => [g.id, g]));
  const increasedReserve = after.reserves.find(
    (r) => r.allocatedCents > (beforeResMap.get(r.id)?.allocatedCents ?? 0n),
  );
  const increasedGoal = after.goals.find(
    (g) => g.allocatedCents > (beforeGoalMap.get(g.id)?.allocatedCents ?? 0n),
  );
  if (increasedReserve && increasedGoal) {
    const delta =
      increasedGoal.allocatedCents - (beforeGoalMap.get(increasedGoal.id)?.allocatedCents ?? 0n);
    if (delta > 0n) {
      const { error } = await supabase.rpc("vita_allocate_reserve_to_goal", {
        p_household_id: householdId,
        p_reserve_id: codec.toDb(increasedReserve.id),
        p_goal_id: codec.toDb(increasedGoal.id),
        p_amount_cents: centsToJsonString(delta),
      });
      assertDbSuccess(error, "vita_allocate_reserve_to_goal");
    }
  }

  // 7. Budgets & Budget Categories
  const budDiff = diffById(before.budgets, after.budgets);
  for (const b of budDiff.added) {
    const bUuid = codec.toDb(b.id);
    const { error } = await supabase.from("budgets").insert({
      id: bUuid,
      household_id: householdId,
      name: b.name,
      period_type: b.periodType,
      period_year: b.periodYear,
      period_month: b.periodMonth,
      version: b.version,
      status: b.status,
      planned_income_cents: centsToJsonString(b.plannedIncomeCents),
      safety_margin_cents: centsToJsonString(b.safetyMarginCents),
      notes: b.notes ?? null,
      approved_by: b.approvedBy ?? null,
      approved_at: b.approvedAt ?? null,
      visibility: b.visibility,
      owner_user_id: userId,
      created_by: userId,
    });
    assertDbSuccess(error, "budgets.insert");
    if (b.categories.length > 0) {
      const { error: bcErr } = await supabase.from("budget_categories").insert(
        b.categories.map((bc) => ({
          id: codec.toDb(bc.id),
          household_id: householdId,
          budget_id: bUuid,
          category_id: codec.toDb(bc.categoryId),
          envelope_name: bc.envelopeName,
          planned_cents: centsToJsonString(bc.plannedCents),
          is_seasonal_provision: bc.isSeasonalProvision,
          is_continuous: bc.isContinuous,
          notes: bc.notes ?? null,
        })),
      );
      assertDbSuccess(bcErr, "budget_categories.insert");
    }
  }
  for (const b of budDiff.updated) {
    const bUuid = codec.toDb(b.id);
    const prevBudget = before.budgets.find((x) => x.id === b.id);
    let bQuery = supabase
      .from("budgets")
      .update({
        name: b.name,
        status: b.status,
        planned_income_cents: centsToJsonString(b.plannedIncomeCents),
        safety_margin_cents: centsToJsonString(b.safetyMarginCents),
        notes: b.notes ?? null,
        approved_by: b.approvedBy ?? null,
        approved_at: b.approvedAt ?? null,
      })
      .eq("id", bUuid);
    if (prevBudget) {
      bQuery = bQuery.eq("status", prevBudget.status);
    }
    const { data: bUpdatedRows, error } = await bQuery.select("id");
    assertDbSuccess(error, "budgets.update");
    if (prevBudget && (!bUpdatedRows || bUpdatedRows.length === 0)) {
      throw new RepositoryOperationError(
        "CONCURRENT_MODIFICATION_CONFLICT",
        `CONCURRENT_MODIFICATION_CONFLICT: budget ${b.id} status changed concurrently`,
      );
    }
    if (prevBudget && jsonVal(prevBudget.categories) !== jsonVal(b.categories)) {
      await supabase.from("budget_categories").delete().eq("budget_id", bUuid);
      if (b.categories.length > 0) {
        const { error: bcErr } = await supabase.from("budget_categories").insert(
          b.categories.map((bc) => ({
            id: codec.toDb(bc.id),
            household_id: householdId,
            budget_id: bUuid,
            category_id: codec.toDb(bc.categoryId),
            envelope_name: bc.envelopeName,
            planned_cents: centsToJsonString(bc.plannedCents),
            is_seasonal_provision: bc.isSeasonalProvision,
            is_continuous: bc.isContinuous,
            notes: bc.notes ?? null,
          })),
        );
        assertDbSuccess(bcErr, "budget_categories.replace");
      }
    }
  }

  // 8. Seasonal Events, Debts, Debt Payments, Assets, Asset Valuations
  const seaDiff = diffById(before.seasonalEvents, after.seasonalEvents);
  if (seaDiff.added.length > 0) {
    const { error } = await supabase.from("seasonal_events").insert(
      seaDiff.added.map((s) => ({
        id: codec.toDb(s.id),
        household_id: householdId,
        name: s.name,
        category_id: codec.toDbOrNull(s.categoryId),
        expected_month: s.expectedMonth,
        expected_amount_cents: centsToJsonString(s.expectedAmountCents),
        monthly_provision_cents: centsToJsonString(s.monthlyProvisionCents),
        recurrence_kind: s.recurrenceKind,
        visibility: s.visibility,
        owner_user_id: userId,
        is_active: s.isActive,
      })),
    );
    assertDbSuccess(error, "seasonal_events.insert");
  }

  // Debts & Debt Payments committed atomically inside vita_commit_financial_unit above.

  const assetDiff = diffById(before.assets, after.assets);
  if (assetDiff.added.length > 0) {
    const { error } = await supabase.from("assets").insert(
      assetDiff.added.map((a) => ({
        id: codec.toDb(a.id),
        household_id: householdId,
        name: a.name,
        asset_type: a.assetType,
        current_valuation_cents: centsToJsonString(a.currentValuationCents),
        valuation_date: a.valuationDate,
        valuation_source: a.valuationSource,
        valuation_method: a.valuationMethod,
        is_estimated: a.isEstimated,
        monthly_maintenance_cents: centsToJsonString(a.monthlyMaintenanceCents),
        linked_debt_id: codec.toDbOrNull(a.linkedDebtId),
        visibility: a.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "assets.insert");
  }
  for (const a of assetDiff.updated) {
    const { error } = await supabase
      .from("assets")
      .update({
        current_valuation_cents: centsToJsonString(a.currentValuationCents),
        valuation_date: a.valuationDate,
        valuation_source: a.valuationSource,
        valuation_method: a.valuationMethod,
        is_estimated: a.isEstimated,
      })
      .eq("id", codec.toDb(a.id));
    assertDbSuccess(error, "assets.update");
  }

  const avDiff = diffById(before.assetValuations, after.assetValuations);
  if (avDiff.added.length > 0) {
    const { error } = await supabase.from("asset_valuations").insert(
      avDiff.added.map((av) => ({
        id: codec.toDb(av.id),
        household_id: householdId,
        asset_id: codec.toDb(av.assetId),
        valuation_cents: centsToJsonString(av.valuationCents),
        valuation_date: av.valuationDate,
        source: av.source,
        method: av.method,
        is_estimated: av.isEstimated,
        created_by: userId,
      })),
    );
    assertDbSuccess(error, "asset_valuations.insert");
  }

  // 9. Simulations, Purchase Evals, Import Batches, Closures, Snapshots, Preferences, Mappings
  const simDiff = diffById(before.simulationScenarios, after.simulationScenarios);
  if (simDiff.added.length > 0) {
    const { error } = await supabase.from("simulation_scenarios").insert(
      simDiff.added.map((s) => ({
        id: codec.toDb(s.id),
        household_id: householdId,
        name: s.name,
        scenario_type: s.scenarioType,
        parameters: s.parameters,
        result_snapshot: s.resultSnapshot,
        created_by: userId,
        visibility: s.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "simulation_scenarios.insert");
  }

  const peDiff = diffById(before.purchaseEvaluations, after.purchaseEvaluations);
  if (peDiff.added.length > 0) {
    const { error } = await supabase.from("purchase_evaluations").insert(
      peDiff.added.map((p) => ({
        id: codec.toDb(p.id),
        household_id: householdId,
        item_name: p.itemName,
        amount_cents: centsToJsonString(p.amountCents),
        payment_method: p.paymentMethod,
        installment_count: Math.min(120, Math.max(1, p.installmentCount || 1)),
        urgency: p.urgency,
        necessity: p.necessity,
        classification: p.classification,
        reasons: p.reasons,
        evaluated_by: userId,
        visibility: p.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "purchase_evaluations.insert");
  }

  const ibDiff = diffById(before.importBatches, after.importBatches);
  if (ibDiff.added.length > 0) {
    const { error } = await supabase.from("import_batches").insert(
      ibDiff.added.map((b) => ({
        id: codec.toDb(b.id),
        household_id: householdId,
        account_id: codec.toDb(b.accountId),
        file_name: b.fileName,
        file_hash: b.fileHash,
        status: b.status,
        total_rows: b.totalRows,
        imported_rows: b.importedRows,
        skipped_duplicates: b.skippedDuplicates,
        ambiguous_rows: b.ambiguousRows,
        created_by: userId,
        visibility: b.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "import_batches.insert");
  }

  const cloDiff = diffById(before.monthlyClosures, after.monthlyClosures);
  if (cloDiff.added.length > 0) {
    const { error } = await supabase.from("monthly_closures").insert(
      cloDiff.added.map((c) => ({
        id: codec.toDb(c.id),
        household_id: householdId,
        cycle_year: c.cycleYear,
        cycle_month: c.cycleMonth,
        version: c.version,
        status: c.status,
        reconciliation_diff_cents: centsToJsonString(c.reconciliationDiffCents),
        is_reconciled: c.isReconciled,
        snapshot: c.snapshot,
        closed_by: c.closedBy ?? null,
        closed_at: c.closedAt ?? null,
        reopened_by: c.reopenedBy ?? null,
        reopened_at: c.reopenedAt ?? null,
        reopen_reason: c.reopenReason ?? null,
        visibility: c.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "monthly_closures.insert");
  }
  for (const c of cloDiff.updated) {
    const prevClosure = before.monthlyClosures.find((x) => x.id === c.id);
    let cloQuery = supabase
      .from("monthly_closures")
      .update({
        status: c.status,
        reopened_by: c.reopenedBy ?? null,
        reopened_at: c.reopenedAt ?? null,
        reopen_reason: c.reopenReason ?? null,
      })
      .eq("id", codec.toDb(c.id));
    if (prevClosure) {
      cloQuery = cloQuery.eq("status", prevClosure.status);
    }
    const { data: cloUpdatedRows, error } = await cloQuery.select("id");
    assertDbSuccess(error, "monthly_closures.update");
    if (prevClosure && (!cloUpdatedRows || cloUpdatedRows.length === 0)) {
      throw new RepositoryOperationError(
        "CONCURRENT_MODIFICATION_CONFLICT",
        `CONCURRENT_MODIFICATION_CONFLICT: monthly closure ${c.id} modified concurrently`,
      );
    }
  }

  const snapDiff = diffById(before.financialSnapshots, after.financialSnapshots);
  if (snapDiff.added.length > 0) {
    const { error } = await supabase.from("financial_snapshots").insert(
      snapDiff.added.map((s) => ({
        id: codec.toDb(s.id),
        household_id: householdId,
        snapshot_date: s.snapshotDate,
        period_year: s.periodYear,
        period_month: s.periodMonth,
        engine_version: s.engineVersion,
        planned_vs_realized: s.plannedVsRealized,
        forecast_accuracy: {
          dataQualitySummary: s.dataQualitySummary ?? null,
          maturityLevels: s.maturityLevels ?? null,
          fhsVersion: s.fhsVersion ?? null,
        },
        visibility: s.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "financial_snapshots.insert");
  }

  const prefDiff = diffById(before.financialPreferences, after.financialPreferences);
  if (prefDiff.removed.length > 0) {
    const { error } = await supabase
      .from("financial_preferences")
      .delete()
      .in(
        "id",
        prefDiff.removed.map((p) => codec.toDb(p.id)),
      );
    assertDbSuccess(error, "financial_preferences.delete");
  }
  for (const p of prefDiff.added) {
    const { error } = await supabase.from("financial_preferences").upsert(
      {
        id: codec.toDb(p.id),
        household_id: householdId,
        preference_key: p.preferenceKey,
        preference_value: {
          value: p.preferenceValue,
          scopeType: p.scopeType ?? null,
          confidenceStatus: p.confidenceStatus ?? null,
          isInferred: p.isInferred ?? false,
          isProtectedOverride: p.isProtectedOverride ?? false,
          correctedBy: p.correctedBy ?? null,
          evidence: p.evidence ?? [],
        },
        source: p.source,
        visibility: p.visibility,
        owner_user_id: userId,
      },
      {
        onConflict: "household_id,owner_user_id,visibility,preference_key",
        ignoreDuplicates: true,
      },
    );
    assertDbSuccess(error, "financial_preferences.insert");
  }
  for (const p of prefDiff.updated) {
    const { error } = await supabase
      .from("financial_preferences")
      .update({
        preference_value: {
          value: p.preferenceValue,
          scopeType: p.scopeType ?? null,
          confidenceStatus: p.confidenceStatus ?? null,
          isInferred: p.isInferred ?? false,
          isProtectedOverride: p.isProtectedOverride ?? false,
          correctedBy: p.correctedBy ?? null,
          evidence: p.evidence ?? [],
        },
        source: p.source,
      })
      .eq("id", codec.toDb(p.id));
    assertDbSuccess(error, "financial_preferences.update");
  }

  const mapDiff = diffById(before.merchantCategoryMappings, after.merchantCategoryMappings);
  if (mapDiff.added.length > 0) {
    const { error } = await supabase.from("merchant_category_mappings").upsert(
      mapDiff.added.map((m) => ({
        id: codec.toDb(m.id),
        household_id: householdId,
        normalized_merchant: m.normalizedMerchant,
        category_id: codec.toDb(m.categoryId),
        source: m.source,
        confidence_score: m.confidenceScore,
        correction_count: m.correctionCount,
        visibility: m.visibility,
        owner_user_id: userId,
      })),
      { ignoreDuplicates: true },
    );
    assertDbSuccess(error, "merchant_category_mappings.insert");
  }
  for (const m of mapDiff.updated) {
    const { error } = await supabase
      .from("merchant_category_mappings")
      .update({
        category_id: codec.toDb(m.categoryId),
        source: m.source,
        confidence_score: m.confidenceScore,
        correction_count: m.correctionCount,
      })
      .eq("id", codec.toDb(m.id));
    assertDbSuccess(error, "merchant_category_mappings.update");
  }

  // 10. Cycle C Intelligence tables
  const patDiff = diffById(before.financialPatterns, after.financialPatterns);
  if (patDiff.added.length > 0) {
    const { error } = await supabase.from("financial_patterns").upsert(
      patDiff.added.map((p) => ({
        id: codec.toDb(p.id),
        household_id: householdId,
        pattern_type: p.patternType,
        normalized_merchant: p.normalizedMerchant,
        category_id: codec.toDbOrNull(p.categoryId),
        frequency: p.frequency,
        average_cents: centsToJsonString(p.averageCents),
        confirmation_status: p.confirmationStatus,
        engine_version: p.engineVersion,
        idempotency_key: p.idempotencyKey,
        evidence: p.evidence,
        source_reference: { summary: p.summary },
        visibility: p.visibility,
        owner_user_id: userId,
      })),
      { ignoreDuplicates: true },
    );
    assertDbSuccess(error, "financial_patterns.insert");
  }
  for (const p of patDiff.updated) {
    const { error } = await supabase
      .from("financial_patterns")
      .update({
        confirmation_status: p.confirmationStatus,
        average_cents: centsToJsonString(p.averageCents),
        evidence: p.evidence,
      })
      .eq("id", codec.toDb(p.id));
    assertDbSuccess(error, "financial_patterns.update");
  }

  const fhsDiff = diffById(before.financialHealthScores, after.financialHealthScores);
  if (fhsDiff.added.length > 0) {
    const { error } = await supabase.from("financial_health_scores").upsert(
      fhsDiff.added.map((s) => ({
        id: codec.toDb(s.id),
        household_id: householdId,
        period_year: s.periodYear,
        period_month: s.periodMonth,
        engine_version: s.engineVersion,
        score: s.status === "unavailable" ? null : s.score,
        status: s.status,
        coverage_ratio: Math.min(1, Math.max(0, Number(s.coverageRatio.toFixed(4)))),
        risk_cap_applied: s.riskCapApplied,
        stabilization_stage: s.stabilizationStage,
        dimensions: s.dimensions,
        risk_factors: s.capReasons,
        source_reference: {
          uncappedScore: s.uncappedScore,
          eligibleWeightPercent: s.eligibleWeightPercent,
          positiveFactors: s.positiveFactors,
          attentionFactors: s.attentionFactors,
          improvementOpportunities: s.improvementOpportunities,
          educationalDisclaimer: s.educationalDisclaimer,
        },
        visibility: s.visibility,
        owner_user_id: userId,
      })),
      { ignoreDuplicates: true },
    );
    assertDbSuccess(error, "financial_health_scores.insert");
  }

  const oppDiff = diffById(before.savingsOpportunities, after.savingsOpportunities);
  if (oppDiff.added.length > 0) {
    const { error } = await supabase.from("savings_opportunities").upsert(
      oppDiff.added.map((o) => ({
        id: codec.toDb(o.id),
        household_id: householdId,
        rule_id: o.ruleId,
        engine_version: o.engineVersion,
        category_id: codec.toDbOrNull(o.categoryId),
        overlap_group_id: o.overlapGroupId,
        title: o.title,
        period_start: o.periodStart,
        period_end: o.periodEnd,
        historical_cents: centsToJsonString(o.historicalCents),
        reference_cents: centsToJsonString(o.referenceCents),
        monthly_potential_cents: centsToJsonString(o.monthlyPotentialCents),
        annual_potential_cents: centsToJsonString(o.annualPotentialCents),
        is_recurring: o.isRecurring,
        confidence: o.confidence,
        difficulty: o.difficulty,
        qol_impact: o.qolImpact,
        suggested_action: o.suggestedAction,
        assumptions: o.assumptions,
        risks: o.risks,
        evidence: o.evidence,
        valid_until: o.validUntil,
        status: o.status,
        idempotency_key: o.idempotencyKey,
        source_reference: {
          coveredTransactionIds: o.coveredTransactionIds,
          executionCostCents: centsToJsonString(o.executionCostCents),
          respectsProtectedCategory: o.respectsProtectedCategory,
        },
        visibility: o.visibility,
        owner_user_id: userId,
      })),
      { ignoreDuplicates: true },
    );
    assertDbSuccess(error, "savings_opportunities.insert");
  }
  for (const o of oppDiff.updated) {
    const { error } = await supabase
      .from("savings_opportunities")
      .update({ status: o.status })
      .eq("id", codec.toDb(o.id));
    assertDbSuccess(error, "savings_opportunities.update");
  }

  const recommendationDiff = diffById(before.recommendations, after.recommendations);
  if (recommendationDiff.added.length > 0) {
    const { error } = await supabase.from("recommendations").upsert(
      recommendationDiff.added.map((r) => ({
        id: codec.toDb(r.id),
        household_id: householdId,
        engine_version: r.engineVersion,
        source_engine: r.sourceEngine,
        priority_tier: r.priorityTier,
        priority_score: r.priorityScore,
        dedup_key: r.dedupKey,
        title: r.title,
        summary: r.summary,
        status: r.status,
        valid_until: r.validUntil,
        evidence: r.evidence,
        goal_impact: r.goalImpact,
        source_reference: {
          suggestedAction: r.suggestedAction,
          potentialMonthlyCents: centsToJsonString(r.potentialMonthlyCents),
          confidence: r.confidence,
          snoozeUntil: r.snoozeUntil ?? null,
          linkedOpportunityId: r.linkedOpportunityId ?? null,
          limitations: r.limitations,
          dataFingerprint: r.dataFingerprint,
        },
        visibility: r.visibility,
        owner_user_id: userId,
      })),
      { ignoreDuplicates: true },
    );
    assertDbSuccess(error, "recommendations.insert");
  }
  for (const r of recommendationDiff.updated) {
    const { error } = await supabase
      .from("recommendations")
      .update({ status: r.status })
      .eq("id", codec.toDb(r.id));
    assertDbSuccess(error, "recommendations.update");
  }

  const fbDiff = diffById(before.recommendationFeedback, after.recommendationFeedback);
  if (fbDiff.added.length > 0) {
    const { error } = await supabase.from("recommendation_feedback").insert(
      fbDiff.added.map((fb) => ({
        id: codec.toDb(fb.id),
        household_id: householdId,
        recommendation_id: codec.toDb(fb.recommendationId),
        action: fb.action,
        reason: fb.reason ?? null,
        data_fingerprint: fb.dataFingerprint,
        actor_user_id: userId,
      })),
    );
    assertDbSuccess(error, "recommendation_feedback.insert");
  }

  const misDiff = diffById(before.financialMissions, after.financialMissions);
  if (misDiff.added.length > 0) {
    const { error } = await supabase.from("financial_missions").insert(
      misDiff.added.map((m) => ({
        id: codec.toDb(m.id),
        household_id: householdId,
        recommendation_id: codec.toDb(m.recommendationId),
        goal_id: codec.toDbOrNull(m.goalId),
        title: m.title,
        description: m.description,
        action_plan: m.actionPlan,
        due_date: m.dueDate,
        priority: Math.min(100, Math.max(1, m.priority)),
        potential_impact_cents: centsToJsonString(m.potentialImpactCents),
        observed_impact_cents:
          m.observedImpactCents !== null ? centsToJsonString(m.observedImpactCents) : null,
        status: m.status,
        assigned_to: m.assignedTo ?? null,
        evidence: m.evidence,
        source_reference: {
          verificationPending: m.verificationPending,
          completedAt: m.completedAt ?? null,
        },
        visibility: m.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "financial_missions.insert");
  }
  for (const m of misDiff.updated) {
    const { error } = await supabase
      .from("financial_missions")
      .update({
        status: m.status,
        observed_impact_cents:
          m.observedImpactCents !== null ? centsToJsonString(m.observedImpactCents) : null,
      })
      .eq("id", codec.toDb(m.id));
    assertDbSuccess(error, "financial_missions.update");
  }

  const srDiff = diffById(before.savingsResults, after.savingsResults);
  if (srDiff.added.length > 0) {
    const { error } = await supabase.from("savings_results").insert(
      srDiff.added.map((sr) => ({
        id: codec.toDb(sr.id),
        household_id: householdId,
        opportunity_id: codec.toDbOrNull(sr.opportunityId),
        mission_id: codec.toDbOrNull(sr.missionId),
        classification: sr.classification,
        potential_cents: centsToJsonString(sr.potentialCents),
        observed_cents: centsToJsonString(sr.observedCents),
        difference_cents: centsToJsonString(sr.differenceCents),
        compensated_by_other_categories: sr.compensatedByOtherCategories,
        period_start: sr.periodStart,
        period_end: sr.periodEnd,
        coverage_ratio: Math.min(1, Math.max(0, Number(sr.coverageRatio.toFixed(4)))),
        external_factors: sr.externalFactors,
        source_reference: {
          compensationDeltaCents: centsToJsonString(sr.compensationDeltaCents),
          summary: sr.summary,
        },
        visibility: sr.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "savings_results.insert");
  }

  // 11. Cycle D Copilot, Notifications, Receipt Items
  if (jsonVal(before.aiQuotaConfig) !== jsonVal(after.aiQuotaConfig)) {
    const { error } = await supabase
      .from("ai_quota_configs")
      .update({
        monthly_budget_usd_micros: after.aiQuotaConfig.monthlyBudgetUsdMicros.toString(),
        monthly_call_limit: after.aiQuotaConfig.monthlyCallLimit,
        per_operation_max_tokens: after.aiQuotaConfig.perOperationMaxTokens,
        is_enabled: after.aiQuotaConfig.isEnabled,
        family_consent_granted: after.aiQuotaConfig.familyConsentGranted,
        updated_at: new Date().toISOString(),
      })
      .eq("household_id", householdId);
    assertDbSuccess(error, "ai_quota_configs.update");
  }

  const aiUsageDiff = diffById(before.aiUsageLedger, after.aiUsageLedger);
  if (
    aiUsageDiff.added.length > 0 &&
    after.aiQuotaConfig.isEnabled &&
    after.aiQuotaConfig.familyConsentGranted
  ) {
    for (const u of aiUsageDiff.added) {
      const { error } = await supabase.rpc("vita_consume_ai_quota", {
        p_household_id: householdId,
        p_model: u.model,
        p_provider: u.provider,
        p_feature: u.feature,
        p_input_tokens: u.inputTokens,
        p_output_tokens: u.outputTokens,
        p_estimated_cost_usd_micros: u.estimatedCostUsdMicros.toString(),
        p_usage_month: u.usageMonth,
        p_visibility: u.visibility,
      });
      assertDbSuccess(error, "vita_consume_ai_quota");
    }
  }

  const convDiff = diffById(before.copilotConversations, after.copilotConversations);
  if (convDiff.removed.length > 0) {
    const { error } = await supabase
      .from("copilot_conversations")
      .delete()
      .in("id", convDiff.removed.map((c) => codec.toDb(c.id)));
    assertDbSuccess(error, "copilot_conversations.delete");
  }
  if (convDiff.added.length > 0) {
    const { error } = await supabase.from("copilot_conversations").insert(
      convDiff.added.map((c) => ({
        id: codec.toDb(c.id),
        household_id: householdId,
        scope: c.scope,
        title: c.title,
        memory_enabled: c.memoryEnabled,
        messages: c.messages,
        visibility: c.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "copilot_conversations.insert");
  }
  for (const c of convDiff.updated) {
    const { error } = await supabase
      .from("copilot_conversations")
      .update({
        title: c.title,
        memory_enabled: c.memoryEnabled,
        messages: c.messages,
        updated_at: new Date().toISOString(),
      })
      .eq("id", codec.toDb(c.id));
    assertDbSuccess(error, "copilot_conversations.update");
  }

  const draftDiff = diffById(before.copilotDraftActions, after.copilotDraftActions);
  if (draftDiff.added.length > 0) {
    const { error } = await supabase.from("copilot_draft_actions").insert(
      draftDiff.added.map((d) => ({
        id: codec.toDb(d.id),
        household_id: householdId,
        conversation_id: codec.toDbOrNull(d.conversationId),
        action_type: d.actionType,
        status: d.status,
        title: d.title,
        current_state: d.currentState,
        proposed_change: d.proposedChange,
        justification: d.justification,
        estimated_impact_cents: centsToJsonString(d.estimatedImpactCents),
        risks: d.risks,
        assumptions: d.assumptions,
        consequences: d.consequences,
        alternatives: d.alternatives,
        context_fingerprint: d.contextFingerprint,
        idempotency_key: d.idempotencyKey,
        expires_at: d.expiresAt,
        visibility: d.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "copilot_draft_actions.insert");
  }
  for (const d of draftDiff.updated) {
    const prev = before.copilotDraftActions.find((x) => x.id === d.id);
    if (d.status === "applied" && prev?.status !== "applied") {
      const { error } = await supabase.rpc("vita_apply_draft_action", {
        p_household_id: householdId,
        p_draft_id: codec.toDb(d.id),
        p_current_fingerprint: d.contextFingerprint,
      });
      assertDbSuccess(error, "vita_apply_draft_action");
    } else {
      const { error } = await supabase
        .from("copilot_draft_actions")
        .update({ status: d.status })
        .eq("id", codec.toDb(d.id));
      assertDbSuccess(error, "copilot_draft_actions.update");
    }
  }

  const notifDiff = diffById(before.notifications, after.notifications);
  if (notifDiff.added.length > 0) {
    const { error } = await supabase.from("notifications").upsert(
      notifDiff.added.map((n) => ({
        id: codec.toDb(n.id),
        household_id: householdId,
        event_type: n.eventType,
        priority: n.priority,
        title: n.title,
        body_safe_preview: n.bodySafePreview,
        body_detail: n.bodyDetail,
        dedup_key: n.dedupKey,
        is_read: n.isRead,
        is_muted: n.isMuted,
        visibility: n.visibility,
        owner_user_id: userId,
      })),
      { ignoreDuplicates: true },
    );
    assertDbSuccess(error, "notifications.insert");
  }
  for (const n of notifDiff.updated) {
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: n.isRead, is_muted: n.isMuted })
      .eq("id", codec.toDb(n.id));
    assertDbSuccess(error, "notifications.update");
  }

  const npDiff = diffById(before.notificationPreferences, after.notificationPreferences);
  if (npDiff.added.length > 0) {
    const { error } = await supabase.from("notification_preferences").upsert(
      npDiff.added.map((np) => ({
        id: codec.toDb(np.id),
        household_id: householdId,
        user_id: userId,
        quiet_hours_start: np.quietHoursStart,
        quiet_hours_end: np.quietHoursEnd,
        frequency: np.frequency,
        min_priority: np.minPriority,
        hide_amounts_on_lock_screen: np.hideAmountsOnLockScreen,
        muted_event_types: np.mutedEventTypes,
      })),
      { onConflict: "household_id,user_id" },
    );
    assertDbSuccess(error, "notification_preferences.insert");
  }
  for (const np of npDiff.updated) {
    const { error } = await supabase
      .from("notification_preferences")
      .update({
        quiet_hours_start: np.quietHoursStart,
        quiet_hours_end: np.quietHoursEnd,
        frequency: np.frequency,
        min_priority: np.minPriority,
        hide_amounts_on_lock_screen: np.hideAmountsOnLockScreen,
        muted_event_types: np.mutedEventTypes,
      })
      .eq("id", codec.toDb(np.id));
    assertDbSuccess(error, "notification_preferences.update");
  }

  const riDiff = diffById(before.receiptItems, after.receiptItems);
  if (riDiff.added.length > 0) {
    const { error } = await supabase.from("receipt_items").insert(
      riDiff.added.map((ri) => ({
        id: codec.toDb(ri.id),
        household_id: householdId,
        transaction_id: codec.toDbOrNull(ri.transactionId),
        merchant_normalized: ri.merchantNormalized,
        product_name: ri.productName,
        quantity: ri.quantity,
        raw_unit: ri.rawUnit,
        normalized_unit: ri.normalizedUnit,
        normalized_quantity: ri.normalizedQuantity,
        unit_price_cents: centsToJsonString(ri.unitPriceCents),
        total_price_cents: centsToJsonString(ri.totalPriceCents),
        discount_cents: centsToJsonString(ri.discountCents),
        purchase_date: ri.purchaseDate,
        category_id: codec.toDbOrNull(ri.categoryId),
        visibility: ri.visibility,
        owner_user_id: userId,
      })),
    );
    assertDbSuccess(error, "receipt_items.insert");
  }
}
