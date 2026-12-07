import type {
  Account,
  Category,
  CreditCard,
  CreditCardStatement,
  CreditCardStatementPayment,
  DataStatus,
  FinancialGoal,
  FinancialReserve,
  FinancialTransaction,
  HouseholdMember,
  IncomeSource,
  Installment,
  LedgerAccount,
  LedgerJournalEntry,
  RecurringTransaction,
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
  auditLogs: AuditLogRecord[];
}
