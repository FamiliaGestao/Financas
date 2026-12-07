import type {
  Account,
  Asset,
  AssetValuationRecord,
  Budget,
  Category,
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
  MerchantCategoryMapping,
  MonthlyClosure,
  PurchaseEvaluationRecord,
  RecommendationFeedbackRecord,
  RecommendationItem,
  RecurringTransaction,
  SavingsOpportunity,
  SavingsVerificationResult,
  SeasonalEvent,
  SimulationScenario,
} from "@/domain/types";

export interface AuditLogRecord {
  id: string;
  householdId: string;
  actorUserId: string;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  createdAt: string;
}

export interface OnboardingState {
  stage: "started" | "income" | "accounts" | "expenses" | "completed";
  essentialMonthlyEstimateCents: bigint | null;
  essentialDataStatus: DataStatus;
  desiredStandardMonthlyCents: bigint | null;
  hasConfirmedNoDebts: boolean;
}

export interface HouseholdDataset {
  householdId: string;
  householdName: string;
  isDemoData: boolean;
  currentUserId: string;
  aiConsentEnabled: boolean;
  onboarding: OnboardingState;
  members: HouseholdMember[];
  categories: Category[];
  ledgerAccounts: LedgerAccount[];
  journalEntries: LedgerJournalEntry[];
  accounts: Account[];
  incomeSources: IncomeSource[];
  creditCards: CreditCard[];
  statements: CreditCardStatement[];
  statementPayments: CreditCardStatementPayment[];
  installments: Installment[];
  recurrences: RecurringTransaction[];
  transactions: FinancialTransaction[];
  reserves: FinancialReserve[];
  goals: FinancialGoal[];
  budgets: Budget[];
  seasonalEvents: SeasonalEvent[];
  debts: Debt[];
  debtPayments: DebtPayment[];
  assets: Asset[];
  assetValuations: AssetValuationRecord[];
  simulationScenarios: SimulationScenario[];
  purchaseEvaluations: PurchaseEvaluationRecord[];
  importBatches: ImportBatch[];
  monthlyClosures: MonthlyClosure[];
  financialSnapshots: FinancialSnapshot[];
  financialPreferences: FinancialPreference[];
  financialPatterns: FinancialPattern[];
  merchantCategoryMappings: MerchantCategoryMapping[];
  financialForecasts: ForecastRecord[];
  financialHealthScores: FinancialHealthScoreResult[];
  savingsOpportunities: SavingsOpportunity[];
  savingsResults: SavingsVerificationResult[];
  recommendations: RecommendationItem[];
  recommendationFeedback: RecommendationFeedbackRecord[];
  financialMissions: FinancialMission[];
  intelligenceCache: Record<string, { fingerprint: string; computedAt: string; summaryHash: string }>;
  auditLogs: AuditLogRecord[];
}
