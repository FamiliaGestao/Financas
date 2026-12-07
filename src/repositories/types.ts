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
  FinancialPreference,
  FinancialReserve,
  FinancialSnapshot,
  FinancialTransaction,
  HouseholdMember,
  ImportBatch,
  IncomeSource,
  Installment,
  LedgerAccount,
  LedgerJournalEntry,
  MonthlyClosure,
  PurchaseEvaluationRecord,
  RecurringTransaction,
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
  auditLogs: AuditLogRecord[];
}
