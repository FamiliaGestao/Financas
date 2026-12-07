import type { Cents } from "@/domain/money";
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

export interface PersistenceDomainInventory {
  accounts: number;
  incomeSources: number;
  creditCards: number;
  transactions: number;
  recurrences: number;
  budgets: number;
  debts: number;
  reserves: number;
  goals: number;
  assets: number;
  simulations: number;
  purchaseEvaluations: number;
  importBatches: number;
  monthlyClosures: number;
  financialSnapshots: number;
  financialPatterns: number;
  recommendations: number;
  savingsOpportunities: number;
  savingsResults: number;
  financialHealthScores: number;
  financialMissions: number;
  financialPreferences: number;
  financialForecasts: number;
  aiQuotaConfigs: number;
  aiUsageLedger: number;
  copilotConversations: number;
  copilotDraftActions: number;
  notifications: number;
  receiptItems: number;
}

/**
 * Contrato unificado de persistência do Gate C+ (Seção 04).
 * Garante simetria tipada em centavos bigint entre LocalStore (desenvolvimento/offline)
 * e SupabaseFinancialRepository (PostgreSQL remoto via RLS + RPCs transacionais).
 */
export interface FinancialPersistenceContract {
  readonly mode: "local" | "supabase";

  // Identidade & Workspace
  getHouseholdMembers(householdId: string): Promise<HouseholdMember[]>;

  // Núcleo (Ciclo A)
  listAccounts(householdId: string): Promise<Account[]>;
  listIncomeSources(householdId: string): Promise<IncomeSource[]>;
  listCreditCards(householdId: string): Promise<CreditCard[]>;
  listTransactions(householdId: string): Promise<FinancialTransaction[]>;
  listRecurrences(householdId: string): Promise<RecurringTransaction[]>;

  postJournalEntry(params: {
    householdId: string;
    entryDate: string;
    description: string;
    eventType: string;
    postings: Array<{ ledgerAccountId: string; amountCents: Cents }>;
    idempotencyKey?: string;
    visibility?: Visibility;
  }): Promise<string>;

  reverseJournalEntry(params: {
    householdId: string;
    entryId: string;
    reversalDate: string;
    reason: string;
  }): Promise<string>;

  recordInstallmentPurchase(params: {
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
  }): Promise<string>;

  // Planejamento (Ciclo B)
  listBudgets(householdId: string): Promise<Budget[]>;
  listDebts(householdId: string): Promise<Debt[]>;
  listReserves(householdId: string): Promise<FinancialReserve[]>;
  listGoals(householdId: string): Promise<FinancialGoal[]>;
  allocateReserveToGoal(params: {
    householdId: string;
    reserveId: string;
    goalId: string;
    amountCents: Cents;
  }): Promise<string>;
  listAssets(householdId: string): Promise<Asset[]>;
  listSimulations(householdId: string): Promise<SimulationScenario[]>;
  listPurchaseEvaluations(householdId: string): Promise<PurchaseEvaluationRecord[]>;
  listImportBatches(householdId: string): Promise<ImportBatch[]>;
  listMonthlyClosures(householdId: string): Promise<MonthlyClosure[]>;
  listFinancialSnapshots(householdId: string): Promise<FinancialSnapshot[]>;

  // Inteligência (Ciclo C)
  listFinancialPatterns(householdId: string): Promise<FinancialPattern[]>;
  listRecommendations(householdId: string): Promise<RecommendationItem[]>;
  listSavingsOpportunities(householdId: string): Promise<SavingsOpportunity[]>;
  listSavingsResults(householdId: string): Promise<SavingsVerificationResult[]>;
  listFinancialHealthScores(householdId: string): Promise<FinancialHealthScoreResult[]>;
  listFinancialMissions(householdId: string): Promise<FinancialMission[]>;
  listFinancialForecasts(householdId: string): Promise<ForecastRecord[]>;
  fetchFinancialPreferences(householdId: string): Promise<FinancialPreference[]>;
  upsertFinancialPreference(params: {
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
  }): Promise<void>;
  saveFinancialHealthScore(params: FinancialHealthScoreResult): Promise<void>;
  saveRecommendationFeedback(params: {
    householdId: string;
    recommendationId: string;
    action: "accepted" | "rejected" | "snoozed" | "not_applicable" | "review_requested";
    reason?: string | null;
    dataFingerprint: string;
    actorUserId: string;
  }): Promise<void>;

  // Copiloto, Notificações & Consumo (Ciclo D)
  getAiQuotaConfig(householdId: string): Promise<AiQuotaConfig | null>;
  consumeAiQuota(params: {
    householdId: string;
    model: string;
    provider: string;
    feature: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsdMicros: bigint;
    usageMonth: string;
    visibility?: Visibility;
  }): Promise<string>;
  listAiUsageLedger(householdId: string, usageMonth?: string): Promise<AiUsageLedgerEntry[]>;
  listCopilotConversations(householdId: string): Promise<CopilotConversation[]>;
  listCopilotDraftActions(householdId: string): Promise<CopilotDraftAction[]>;
  applyDraftAction(params: {
    householdId: string;
    draftId: string;
    currentFingerprint: string;
  }): Promise<string>;
  listNotifications(householdId: string): Promise<NotificationItem[]>;
  getNotificationPreferences(householdId: string, userId: string): Promise<NotificationPreferences | null>;
  listReceiptItems(householdId: string): Promise<ReceiptItemRecord[]>;
}
