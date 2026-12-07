import type { Cents } from "./money";

export type HouseholdRole = "owner" | "partner" | "member" | "viewer";
export type MemberStatus = "active" | "invited" | "revoked";
export type Visibility = "shared" | "private";
export type DataStatus = "confirmed" | "estimated" | "unknown" | "not_applicable";
export type DataNature =
  | "realized"
  | "planned"
  | "estimated"
  | "projected"
  | "unreconciled"
  | "unavailable";

export type LedgerAccountType =
  | "ASSET_LIQUID"
  | "ASSET_RESERVE"
  | "ASSET_OTHER"
  | "LIABILITY_CARD"
  | "LIABILITY_DEBT"
  | "INCOME_NOMINAL"
  | "EXPENSE_NOMINAL"
  | "EQUITY_OPENING"
  | "CLEARING";

export type AccountKind = "checking" | "digital" | "wallet" | "cash" | "reserve" | "other";

export type IncomeClassification = "fixed" | "variable" | "extraordinary";
export type IncomePredictability = "high" | "medium" | "low";

export type CategoryKind = "income" | "expense";
export type ManagementClass = "essential" | "adjustable" | "flexible" | "extraordinary";

export type TransactionKind =
  | "opening_balance"
  | "income"
  | "expense"
  | "transfer"
  | "card_purchase"
  | "card_payment"
  | "refund"
  | "chargeback"
  | "cancellation"
  | "fee_or_interest"
  | "reserve_contribution"
  | "reserve_withdrawal"
  | "debt_principal"
  | "adjustment";

export type TransactionStatus = "draft" | "planned" | "posted" | "reversed" | "cancelled";

export type PaymentMethod = "pix" | "debit" | "credit_card" | "cash" | "boleto" | "transfer" | "other";

export type StatementStatus = "open" | "closed" | "partial" | "paid" | "overdue" | "renegotiated";

export type CardRecognitionPolicy = "full_on_purchase" | "partial_on_statement";

export interface HouseholdMember {
  id: string;
  householdId: string;
  userId: string;
  displayName: string;
  role: HouseholdRole;
  status: MemberStatus;
}

export interface Category {
  id: string;
  householdId: string;
  parentId?: string | null;
  name: string;
  kind: CategoryKind;
  managementClass: ManagementClass;
  isProtected: boolean;
  isSystem: boolean;
}

export interface LedgerAccount {
  id: string;
  householdId: string;
  name: string;
  accountType: LedgerAccountType;
  visibility: Visibility;
  ownerUserId: string;
}

export interface LedgerPosting {
  id: string;
  ledgerAccountId: string;
  amountCents: Cents;
}

export interface LedgerJournalEntry {
  id: string;
  householdId: string;
  entryDate: string; // YYYY-MM-DD
  description: string;
  eventType: TransactionKind | "reversal";
  status: "posted" | "reversed";
  reversesEntryId?: string | null;
  reversalReason?: string | null;
  idempotencyKey?: string | null;
  postedBy: string;
  visibility: Visibility;
  ownerUserId: string;
  postings: readonly LedgerPosting[];
}

export interface Account {
  id: string;
  householdId: string;
  name: string;
  accountKind: AccountKind;
  ledgerAccountId: string;
  reconciledBalanceCents: Cents;
  reconciledAt?: string | null;
  overdraftLimitCents: Cents;
  isProtected: boolean;
  visibility: Visibility;
  ownerUserId: string;
  isArchived: boolean;
}

export interface IncomeSource {
  id: string;
  householdId: string;
  name: string;
  classification: IncomeClassification;
  predictability: IncomePredictability;
  expectedDay: number | null;
  defaultAmountCents: Cents | null;
  accountId?: string | null;
  dataStatus: DataStatus;
  visibility: Visibility;
  ownerUserId: string;
  isActive: boolean;
}

export interface CreditCard {
  id: string;
  householdId: string;
  name: string;
  last4?: string | null;
  limitCents: Cents;
  closingDay: number;
  dueDay: number;
  liabilityLedgerAccountId: string;
  defaultPaymentAccountId?: string | null;
  recognitionPolicy: CardRecognitionPolicy;
  visibility: Visibility;
  ownerUserId: string;
  isArchived: boolean;
}

export interface CreditCardStatement {
  id: string;
  householdId: string;
  creditCardId: string;
  cycleYear: number;
  cycleMonth: number;
  closingDate: string;
  dueDate: string;
  totalCents: Cents;
  paidCents: Cents;
  creditSurplusCents: Cents;
  status: StatementStatus;
  visibility: Visibility;
  ownerUserId: string;
}

export interface CreditCardStatementPayment {
  id: string;
  statementId: string;
  creditCardId: string;
  accountId: string;
  amountCents: Cents;
  paymentDate: string;
  paymentKind: "full" | "partial" | "advance";
  journalEntryId: string;
}

export interface Installment {
  id: string;
  householdId: string;
  transactionId: string;
  creditCardId: string;
  statementId?: string | null;
  installmentNumber: number;
  totalInstallments: number;
  amountCents: Cents;
  dueDate: string;
  status: "scheduled" | "billed" | "paid" | "reversed";
}

export interface RecurringTransaction {
  id: string;
  householdId: string;
  kind: "income" | "expense";
  description: string;
  amountCents: Cents;
  frequency: "weekly" | "biweekly" | "monthly" | "yearly";
  dayOfMonth?: number | null;
  nextDueDate: string;
  categoryId?: string | null;
  accountId?: string | null;
  creditCardId?: string | null;
  visibility: Visibility;
  ownerUserId: string;
  isActive: boolean;
}

export interface FinancialTransaction {
  id: string;
  householdId: string;
  idempotencyKey?: string | null;
  kind: TransactionKind;
  status: TransactionStatus;
  description: string;
  amountCents: Cents;
  purchaseDate: string;
  dueDate?: string | null;
  settledDate?: string | null;
  paymentMethod: PaymentMethod;
  accountId?: string | null;
  destinationAccountId?: string | null;
  creditCardId?: string | null;
  categoryId?: string | null;
  incomeSourceId?: string | null;
  recurringId?: string | null;
  parentTransactionId?: string | null;
  reversedTransactionId?: string | null;
  journalEntryId?: string | null;
  installmentCount: number;
  notes?: string | null;
  dataStatus: DataStatus;
  visibility: Visibility;
  ownerUserId: string;
  createdBy: string;
}

export interface FinancialReserve {
  id: string;
  householdId: string;
  name: string;
  accountId?: string | null;
  balanceCents: Cents;
  allocatedCents: Cents;
  isProtected: boolean;
  visibility: Visibility;
  ownerUserId: string;
}

export interface FinancialGoal {
  id: string;
  householdId: string;
  name: string;
  targetCents: Cents;
  allocatedCents: Cents;
  plannedMonthlyContributionCents?: Cents;
  deadlineDate?: string | null;
  priority: number;
  status: "active" | "paused" | "completed" | "cancelled";
  visibility: Visibility;
  ownerUserId: string;
}

export type BudgetPeriodType = "monthly" | "quarterly" | "annual";
export type BudgetStatus = "draft" | "approved" | "superseded";

export interface BudgetCategoryItem {
  id: string;
  categoryId: string;
  envelopeName: string;
  plannedCents: Cents;
  isSeasonalProvision: boolean;
  isContinuous: boolean;
  notes?: string | null;
}

export interface Budget {
  id: string;
  householdId: string;
  name: string;
  periodType: BudgetPeriodType;
  periodYear: number;
  periodMonth: number | null;
  version: number;
  status: BudgetStatus;
  plannedIncomeCents: Cents;
  safetyMarginCents: Cents;
  categories: BudgetCategoryItem[];
  notes?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  visibility: Visibility;
  ownerUserId: string;
  createdBy: string;
  createdAt: string;
}

export interface SeasonalEvent {
  id: string;
  householdId: string;
  name: string;
  categoryId?: string | null;
  expectedMonth: number; // 1..12
  expectedAmountCents: Cents;
  monthlyProvisionCents: Cents;
  recurrenceKind: "annual" | "one_time";
  visibility: Visibility;
  ownerUserId: string;
  isActive: boolean;
}

export type DebtType =
  | "loan"
  | "financing"
  | "card_revolving"
  | "installment_renegotiation"
  | "overdraft"
  | "other";

export interface Debt {
  id: string;
  householdId: string;
  creditor: string;
  debtType: DebtType;
  originalAmountCents: Cents | null;
  currentBalanceCents: Cents;
  monthlyInterestRateBps: number | null; // ex: 199 = 1,99% a.m.
  annualCetBps: number | null;
  totalInstallments: number | null;
  remainingInstallments: number | null;
  installmentAmountCents: Cents | null;
  dueDay: number | null;
  informedPayoffCents: Cents | null;
  contractTerms?: string | null;
  status: "active" | "renegotiated" | "paid_off" | "paused";
  dataStatus: DataStatus;
  visibility: Visibility;
  ownerUserId: string;
}

export interface DebtPayment {
  id: string;
  householdId: string;
  debtId: string;
  accountId: string;
  paymentDate: string;
  principalCents: Cents;
  interestAndFeesCents: Cents;
  journalEntryId?: string | null;
  createdBy: string;
}

export type AssetType = "real_estate" | "vehicle" | "financial_investment" | "equipment" | "other";
export type ValuationMethod =
  | "market_reference"
  | "fipe"
  | "appraisal"
  | "purchase_cost"
  | "manual_informed";

export interface Asset {
  id: string;
  householdId: string;
  name: string;
  assetType: AssetType;
  currentValuationCents: Cents;
  valuationDate: string;
  valuationSource: string;
  valuationMethod: ValuationMethod;
  isEstimated: boolean;
  monthlyMaintenanceCents: Cents;
  linkedDebtId?: string | null;
  visibility: Visibility;
  ownerUserId: string;
}

export interface AssetValuationRecord {
  id: string;
  householdId: string;
  assetId: string;
  valuationCents: Cents;
  valuationDate: string;
  source: string;
  method: ValuationMethod;
  isEstimated: boolean;
  createdBy: string;
}

export type ScenarioType =
  | "installment_purchase"
  | "cash_purchase"
  | "income_loss"
  | "income_increase"
  | "debt_payoff"
  | "expense_reduction"
  | "travel"
  | "emergency"
  | "new_financing"
  | "goal_contribution_increase";

export interface SimulationScenario {
  id: string;
  householdId: string;
  name: string;
  scenarioType: ScenarioType;
  parameters: Record<string, string | number | boolean>;
  resultSnapshot: Record<string, string | number | boolean | string[]>;
  createdBy: string;
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export type PurchaseClassification =
  | "compatible"
  | "compatible_with_adjustments"
  | "postpone_suggested"
  | "relevant_financial_risk"
  | "insufficient_data";

export interface PurchaseEvaluationRecord {
  id: string;
  householdId: string;
  itemName: string;
  amountCents: Cents;
  paymentMethod: PaymentMethod;
  installmentCount: number;
  urgency: "immediate" | "soon" | "flexible";
  necessity: "essential" | "important" | "desire";
  classification: PurchaseClassification;
  reasons: string[];
  evaluatedBy: string;
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export interface ImportBatch {
  id: string;
  householdId: string;
  accountId: string;
  fileName: string;
  fileHash: string;
  status: "preview" | "partial" | "completed" | "cancelled";
  totalRows: number;
  importedRows: number;
  skippedDuplicates: number;
  ambiguousRows: number;
  createdBy: string;
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export interface MonthlyClosure {
  id: string;
  householdId: string;
  cycleYear: number;
  cycleMonth: number;
  version: number;
  status: "open" | "closed" | "reopened";
  reconciliationDiffCents: Cents;
  isReconciled: boolean;
  snapshot: Record<string, unknown>;
  closedBy?: string | null;
  closedAt?: string | null;
  reopenedBy?: string | null;
  reopenedAt?: string | null;
  reopenReason?: string | null;
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export interface FinancialSnapshot {
  id: string;
  householdId: string;
  snapshotDate: string;
  periodYear: number;
  periodMonth: number;
  engineVersion: string;
  plannedVsRealized: Record<string, string>;
  visibility: Visibility;
  ownerUserId: string;
}

export interface FinancialPreference {
  id: string;
  householdId: string;
  preferenceKey: string;
  preferenceValue: string;
  source: "explicit" | "category_correction" | "feedback";
  visibility: Visibility;
  ownerUserId: string;
  updatedAt: string;
}
