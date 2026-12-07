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
  dataQualitySummary?: Record<string, unknown> | null;
  maturityLevels?: Record<string, number> | null;
  fhsVersion?: string | null;
  visibility: Visibility;
  ownerUserId: string;
}

export interface FinancialPreference {
  id: string;
  householdId: string;
  preferenceKey: string;
  preferenceValue: string;
  source: "explicit" | "category_correction" | "feedback";
  scopeType?: "household" | "user";
  confidenceStatus?: "explicit" | "inferred" | "hypothesis" | "proven";
  isInferred?: boolean;
  isProtectedOverride?: boolean;
  correctedBy?: string | null;
  evidence?: string[];
  visibility: Visibility;
  ownerUserId: string;
  updatedAt: string;
}

// =============================================================================
// Ciclo C — VITA INTELLIGENCE Types
// =============================================================================

export type MaturityLevel = 1 | 2 | 3 | 4;

export type AnalyticalCapabilityId =
  | "recurrence_detection"
  | "anomaly_detection"
  | "cost_creep"
  | "annual_seasonality"
  | "forecasting"
  | "strategic_optimization";

export interface CapabilityMaturity {
  capability: AnalyticalCapabilityId;
  label: string;
  level: MaturityLevel;
  levelLabel:
    | "Nível 1 — Conhecimento inicial"
    | "Nível 2 — Reconhecimento comportamental"
    | "Nível 3 — Inteligência preditiva"
    | "Nível 4 — Inteligência estratégica";
  evidenceCount: number;
  fullMonthsAvailable: number;
  readyForInference: boolean;
  reason: string;
}

export type ObservationNature =
  | "confirmed_zero_spend"
  | "missing_info"
  | "unrecorded_period"
  | "estimated"
  | "reconciled";

export interface MonthlyCoverageSummary {
  yearMonth: string; // YYYY-MM
  observationCount: number;
  isCompleteMonth: boolean;
  isPartialMonth: boolean;
  observationNature: ObservationNature;
  totalExpenseCents: Cents;
  totalIncomeCents: Cents;
}

export interface DataQualityReport {
  periodStart: string;
  periodEnd: string;
  observationCount: number;
  activeAccountsCount: number;
  reconciledAccountsCount: number;
  completenessRatio: number; // 0..1
  recencyScore: number; // 0..1
  reconciliationRatio: number; // 0..1
  categorizedRatio: number; // 0..1
  estimatedRatio: number; // 0..1
  coverageRatio: number; // 0..1
  grade: "high" | "medium" | "low" | "insufficient";
  duplicateCandidateCount: number;
  uncategorizedCount: number;
  unknownStatusCount: number;
  validFullMonths: string[];
  partialMonths: string[];
  unrecordedMonths: string[];
  monthlyCoverage: MonthlyCoverageSummary[];
  criticalGaps: string[];
  limitations: string[];
  maturityByCapability: CapabilityMaturity[];
}

export type IntelligencePatternType =
  | "recurring_expense"
  | "recurring_income"
  | "frequent_merchant"
  | "weekend_bias"
  | "post_salary_surge"
  | "category_concentration"
  | "credit_dependency"
  | "cost_creep"
  | "lifestyle_inflation"
  | "anomaly";

export interface FinancialPattern {
  id: string;
  householdId: string;
  patternType: IntelligencePatternType;
  normalizedMerchant: string | null;
  categoryId: string | null;
  frequency: "weekly" | "biweekly" | "monthly" | "quarterly" | "annual" | null;
  averageCents: Cents;
  confirmationStatus: "detected" | "confirmed" | "rejected";
  engineVersion: string;
  idempotencyKey: string;
  summary: string;
  evidence: string[];
  visibility: Visibility;
  ownerUserId: string;
}

export interface MerchantCategoryMapping {
  id: string;
  householdId: string;
  normalizedMerchant: string;
  categoryId: string;
  source: "explicit" | "history" | "correction";
  confidenceScore: number; // 0..1
  correctionCount: number;
  visibility: Visibility;
  ownerUserId: string;
  updatedAt: string;
}

export interface DetectedRecurrence {
  id: string;
  idempotencyKey: string;
  normalizedMerchant: string;
  description: string;
  kind: "income" | "expense";
  categoryId: string | null;
  paymentMethod: PaymentMethod;
  frequency: "weekly" | "biweekly" | "monthly" | "quarterly" | "annual";
  averageCents: Cents;
  occurrenceCount: number;
  lastDate: string;
  confirmationStatus: "detected" | "confirmed" | "rejected";
  autoConfirmed: false;
  evidence: string[];
  disclaimer: string;
}

export interface AnomalyFinding {
  id: string;
  transactionId: string;
  normalizedMerchant: string;
  categoryId: string | null;
  amountCents: Cents;
  baselineMedianCents: Cents;
  madCents: Cents;
  absoluteDeltaCents: Cents;
  percentageDelta: number;
  method: "median_mad" | "mad_zero_rule" | "simple_low_sample_rule";
  sampleSize: number;
  date: string;
  explanation: string;
  disclaimer: string;
}

export interface CostCreepFinding {
  id: string;
  normalizedMerchant: string;
  categoryId: string | null;
  previousAverageCents: Cents;
  recentAverageCents: Cents;
  deltaCents: Cents;
  percentageIncrease: number;
  changeKind: "total_value_increase" | "frequency_increase" | "pattern_change";
  periodLabel: string;
  evidence: string[];
  disclaimer: string;
}

export interface LifestyleInflationFinding {
  detected: boolean;
  monthsAnalyzed: number;
  incomeGrowthPercent: number | null;
  recurringExpenseGrowthPercent: number | null;
  essentialExpenseGrowthPercent: number | null;
  flexibleExpenseGrowthPercent: number | null;
  summary: string;
  evidence: string[];
  caveat: string;
}

export type SavingsOpportunityStatus =
  | "open"
  | "accepted"
  | "rejected"
  | "snoozed"
  | "verified"
  | "expired";

export interface SavingsOpportunity {
  id: string;
  householdId: string;
  ruleId: string;
  engineVersion: string;
  categoryId: string | null;
  overlapGroupId: string;
  coveredTransactionIds: string[];
  title: string;
  periodStart: string;
  periodEnd: string;
  historicalCents: Cents;
  referenceCents: Cents;
  monthlyPotentialCents: Cents;
  annualPotentialCents: Cents;
  isRecurring: boolean;
  executionCostCents: Cents;
  confidence: "high" | "medium" | "low" | "insufficient";
  difficulty: "low" | "medium" | "high";
  qolImpact: "minimal" | "moderate" | "noticeable";
  suggestedAction: string;
  assumptions: string[];
  risks: string[];
  evidence: string[];
  validUntil: string;
  status: SavingsOpportunityStatus;
  idempotencyKey: string;
  respectsProtectedCategory: boolean;
  visibility: Visibility;
  ownerUserId: string;
}

export type SavingsClassification =
  | "potential"
  | "accepted"
  | "planned"
  | "observed"
  | "validated_recurring"
  | "unproven";

export interface SavingsVerificationResult {
  id: string;
  householdId: string;
  opportunityId: string | null;
  missionId: string | null;
  classification: SavingsClassification;
  potentialCents: Cents;
  observedCents: Cents;
  differenceCents: Cents;
  compensatedByOtherCategories: boolean;
  compensationDeltaCents: Cents;
  periodStart: string;
  periodEnd: string;
  coverageRatio: number;
  externalFactors: string[];
  summary: string;
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export type StabilizationStageId =
  | "conhecimento"
  | "equilibrio"
  | "seguranca"
  | "crescimento"
  | "prosperidade_sustentavel";

export interface FhsDimensionResult {
  key:
    | "equilibrio_financeiro"
    | "comprometimento_dividas"
    | "reserva_financeira"
    | "controle_orcamentario"
    | "capacidade_economia"
    | "evolucao_objetivos";
  label: string;
  weightPercent: number;
  availability: "known" | "unknown" | "not_applicable";
  rawScore: number | null; // 0..100
  weightedContribution: number | null;
  evidence: string;
  limitation?: string | null;
}

export interface FinancialHealthScoreResult {
  id: string;
  householdId: string;
  periodYear: number;
  periodMonth: number;
  engineVersion: string;
  score: number | null;
  uncappedScore: number | null;
  status: "unavailable" | "preliminary" | "regular";
  coverageRatio: number;
  eligibleWeightPercent: number;
  riskCapApplied: number | null;
  capReasons: string[];
  stabilizationStage: StabilizationStageId;
  dimensions: FhsDimensionResult[];
  positiveFactors: string[];
  attentionFactors: string[];
  improvementOpportunities: string[];
  educationalDisclaimer: string;
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export interface StabilizationStageResult {
  stage: StabilizationStageId;
  stageNumber: 1 | 2 | 3 | 4 | 5;
  title: string;
  summary: string;
  regressedFromPrevious: boolean;
  metCriteria: string[];
  pendingCriteria: string[];
  evidence: string[];
  nextActions: string[];
}

export type RecommendationPriorityTier = "critical" | "intermediate" | "strategic";

export type RecommendationStatus =
  | "open"
  | "accepted"
  | "rejected"
  | "snoozed"
  | "in_progress"
  | "completed"
  | "expired"
  | "verified";

export interface GoalImpactSimulation {
  goalId: string;
  goalName: string;
  allocatedMonthlySavingCents: Cents;
  currentMonthsRemaining: number | null;
  simulatedMonthsRemaining: number | null;
  monthsSaved: number | null;
  isSimulatedOnly: true;
}

export interface RecommendationItem {
  id: string;
  householdId: string;
  engineVersion: string;
  sourceEngine: string;
  priorityTier: RecommendationPriorityTier;
  priorityScore: number;
  dedupKey: string;
  title: string;
  summary: string;
  suggestedAction: string;
  potentialMonthlyCents: Cents;
  confidence: "high" | "medium" | "low" | "insufficient";
  status: RecommendationStatus;
  validUntil: string;
  snoozeUntil?: string | null;
  linkedOpportunityId?: string | null;
  goalImpact: GoalImpactSimulation | null;
  evidence: string[];
  limitations: string[];
  dataFingerprint: string;
  visibility: Visibility;
  ownerUserId: string;
}

export interface RecommendationFeedbackRecord {
  id: string;
  householdId: string;
  recommendationId: string;
  action: "accepted" | "rejected" | "snoozed" | "not_applicable" | "review_requested";
  reason?: string | null;
  dataFingerprint: string;
  actorUserId: string;
  createdAt: string;
}

export interface FinancialMission {
  id: string;
  householdId: string;
  recommendationId: string;
  goalId: string | null;
  title: string;
  description: string;
  actionPlan: string;
  dueDate: string;
  priority: number;
  potentialImpactCents: Cents;
  observedImpactCents: Cents | null;
  status: "active" | "completed" | "dismissed" | "expired";
  assignedTo: string | null;
  verificationPending: boolean;
  evidence: string[];
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
  completedAt?: string | null;
}

export type BacktestMethodName =
  | "last_valid"
  | "mean"
  | "median"
  | "moving_average"
  | "ewma";

export interface ForecastRecord {
  id: string;
  householdId: string;
  generatedAt: string;
  targetDate: string;
  horizonDays: number;
  method: BacktestMethodName | "cffe_v2";
  engineVersion: string;
  categoryId: string | null;
  incomeSourceId: string | null;
  predictedCents: Cents;
  actualCents: Cents | null;
  errorCents: Cents | null;
  dataQualityGrade: "high" | "medium" | "low" | "insufficient";
  visibility: Visibility;
  ownerUserId: string;
}

export interface BacktestMethodMetrics {
  method: BacktestMethodName;
  label: string;
  sampleCount: number;
  maeCents: Cents;
  biasCents: Cents;
  wapePercent: number | null; // null quando denominador próximo/igual a zero
}

export interface BacktestEvaluationReport {
  engineVersion: string;
  eligibleMonthsCount: number;
  evaluatedStepsCount: number;
  recommendedMethod: BacktestMethodName | null;
  methods: BacktestMethodMetrics[];
  stepsTrace: Array<{
    targetPeriod: string;
    usedHistoryEndPeriod: string;
    actualCents: Cents;
    predictions: Record<BacktestMethodName, Cents>;
  }>;
  limitations: string[];
}

export interface ContextualEducationCard {
  id: string;
  eventKey:
    | "monthly_deficit"
    | "excess_installments"
    | "interest_or_fees"
    | "missing_reserve"
    | "budget_overrun"
    | "goal_infeasible"
    | "cost_creep"
    | "recurring_savings";
  title: string;
  context: string;
  explanation: string;
  evidence: string;
  example: string;
  practicalAction: string;
  potentialBenefit: string;
}

export interface CopilotToolContract {
  toolName: string;
  description: string;
  requiredScope: "shared" | "personal";
  readOnly: true;
  requiresAiConsent: true;
  allowedOutputFields: string[];
}

export interface StructuredCopilotPayload {
  consentGranted: boolean;
  scope: "shared" | "personal";
  redactedReason: string | null;
  facts: Record<string, string | number | boolean | null>;
  estimates: Record<string, string | number | null>;
  forecasts: Record<string, string | number | null>;
  recommendations: Array<{
    id: string;
    tier: RecommendationPriorityTier;
    title: string;
    status: RecommendationStatus;
    potentialMonthlyCents: string;
  }>;
  evidence: string[];
  assumptions: string[];
  limitations: string[];
  confidence: "high" | "medium" | "low" | "insufficient";
  engineVersions: Record<string, string>;
  calculationBreakdown: Array<{ label: string; value: string }>;
}

// =============================================================================
// Ciclo D — VITA COPILOT, Notificações, Importadores Avançados & Backup
// =============================================================================

export type CopilotFactNature =
  | "confirmed_fact"
  | "estimate"
  | "projection"
  | "hypothesis"
  | "recommendation";

export interface CopilotFact {
  factId: string;
  label: string;
  valueCents: Cents | null;
  valueText: string;
  unit: "BRL" | "percent" | "score" | "count" | "months" | "date" | "text";
  period: string;
  category: string | null;
  nature: CopilotFactNature;
  engineVersion: string;
  sourceModule: string;
}

export type CopilotToolName =
  | "getFinancialOverview"
  | "getAccountBalances"
  | "getSafeToSpend"
  | "getMonthlyBudget"
  | "getExpenseBreakdown"
  | "getRecurringExpenses"
  | "getCashFlowForecast"
  | "getDebtAnalysis"
  | "getSavingsOpportunities"
  | "getFinancialHealth"
  | "getFinancialGoals"
  | "getCostOfLiving"
  | "getWealthEvolution"
  | "getFinancialPatterns"
  | "getFinancialMissions"
  | "getMonthlyClosure"
  | "compareFinancialPeriods"
  | "simulateFinancialDecision"
  | "evaluatePurchase"
  | "buildReverseFinancialPlan";

export interface CopilotToolExecutionResult {
  toolName: CopilotToolName;
  version: string;
  scope: "shared" | "personal";
  dataOrigin: "ledger" | "planning" | "intelligence" | "simulation";
  facts: CopilotFact[];
  limitations: string[];
  error?: string | null;
}

export interface ProviderPrivacyPolicy {
  providerId: string;
  zeroDataRetention: boolean;
  noTraining: boolean;
  logsDisabled: boolean;
}

export interface AiQuotaConfig {
  householdId: string;
  monthlyBudgetUsdMicros: bigint;
  monthlyCallLimit: number;
  perOperationMaxTokens: number;
  isEnabled: boolean;
  familyConsentGranted: boolean;
  updatedAt: string;
}

export interface AiUsageLedgerEntry {
  id: string;
  householdId: string;
  actorUserId: string;
  model: string;
  provider: string;
  feature: string;
  callsCount: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsdMicros: bigint;
  billedCostUsdMicros: bigint | null;
  usageMonth: string; // YYYY-MM
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export type DraftActionType =
  | "budget_proposal"
  | "category_rebalance"
  | "expense_reduction_plan"
  | "debt_payoff_plan"
  | "reserve_plan"
  | "goal_contribution_plan"
  | "mission_activation";

export interface CopilotDraftAction {
  id: string;
  householdId: string;
  conversationId: string | null;
  actionType: DraftActionType;
  status: "pending" | "applied" | "rejected" | "expired" | "stale";
  title: string;
  currentState: Record<string, string | number | boolean | null>;
  proposedChange: Record<string, string | number | boolean | null>;
  justification: string;
  estimatedImpactCents: Cents;
  risks: string[];
  assumptions: string[];
  consequences: string[];
  alternatives: string[];
  contextFingerprint: string;
  idempotencyKey: string;
  expiresAt: string;
  appliedBy?: string | null;
  appliedAt?: string | null;
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export interface CopilotMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  facts?: CopilotFact[];
  toolsUsed?: CopilotToolName[];
  validationFallbackApplied?: boolean;
  limitations?: string[];
  draftActionId?: string | null;
}

export interface CopilotConversation {
  id: string;
  householdId: string;
  scope: "shared" | "personal";
  title: string;
  memoryEnabled: boolean;
  messages: CopilotMessage[];
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
  updatedAt: string;
}

export type NotificationEventType =
  | "upcoming_due"
  | "overdue_obligation"
  | "cash_risk"
  | "budget_near_limit"
  | "card_statement"
  | "goal_milestone"
  | "mission_due"
  | "savings_opportunity"
  | "expense_creep"
  | "monthly_closure";

export interface NotificationItem {
  id: string;
  householdId: string;
  eventType: NotificationEventType;
  priority: "critical" | "high" | "medium" | "low";
  title: string;
  bodySafePreview: string; // nunca inclui valores sensíveis na tela bloqueada
  bodyDetail: string;
  dedupKey: string;
  isRead: boolean;
  isMuted: boolean;
  visibility: Visibility;
  ownerUserId: string;
  createdAt: string;
}

export interface NotificationPreferences {
  id: string;
  householdId: string;
  userId: string;
  quietHoursStart: number; // 0..23
  quietHoursEnd: number; // 0..23
  frequency: "immediate" | "daily_digest" | "weekly_digest";
  minPriority: "critical" | "high" | "medium" | "low";
  hideAmountsOnLockScreen: boolean;
  mutedEventTypes: NotificationEventType[];
  updatedAt: string;
}

export interface ReceiptItemRecord {
  id: string;
  householdId: string;
  transactionId?: string | null;
  merchantNormalized: string;
  productName: string;
  quantity: number;
  rawUnit: string;
  normalizedUnit: "g" | "ml" | "un";
  normalizedQuantity: number;
  unitPriceCents: Cents;
  totalPriceCents: Cents;
  discountCents: Cents;
  purchaseDate: string;
  categoryId?: string | null;
  visibility: Visibility;
  ownerUserId: string;
}

export interface WeeklyFinancialSummary {
  weekStart: string;
  weekEnd: string;
  safeToSpendMonthlyCents: Cents;
  recentInflowsCents: Cents;
  recentOutflowsCents: Cents;
  upcomingDueCount: number;
  upcomingDueTotalCents: Cents;
  overdueCount: number;
  riskSummary: string;
  budgetUtilizationPercent: number | null;
  topGoalProgressNote: string;
  priorityOpportunityTitle: string | null;
  priorityMissionTitle: string | null;
  decisionsFocus: string[];
}

export interface IntelligentMonthlyReport {
  cycleYear: number;
  cycleMonth: number;
  diagnosis: string;
  historicalComparisonNote: string;
  isComparablePeriod: boolean;
  potentialSavingsMonthlyCents: Cents;
  observedSavingsCents: Cents;
  causalityCaveat: string;
  acceptedRecommendationsCount: number;
  completedMissionsCount: number;
  netWorthCents: Cents;
  totalDebtCents: Cents;
  fhsScore: number | null;
  forecastRecommendedMethod: string | null;
  nextMonthSuggestedIncomeCents: Cents;
  nextMonthSuggestedExpenseCeilingCents: Cents;
}

export type AdvancedImportFormat = "csv" | "ofx" | "xlsx" | "receipt_text";

export interface BackupBundle {
  schemaVersion: string;
  exportedAt: string;
  householdId: string;
  householdName: string;
  checksumSha256: string;
  ledgerIntegrityCheckCents: string;
  data: {
    accounts: unknown[];
    categories: unknown[];
    creditCards: unknown[];
    transactions: unknown[];
    journalEntries: unknown[];
    reserves: unknown[];
    goals: unknown[];
    budgets: unknown[];
    debts: unknown[];
    assets: unknown[];
    monthlyClosures: unknown[];
    financialPreferences: unknown[];
  };
}

export interface CycleELongitudinalContract {
  contractVersion: "cycle-e-prep-v1.0.0";
  requiresRealHistoryMonths: number;
  capabilities: Array<{
    key: string;
    ready: boolean;
    prerequisite: string;
  }>;
  openFinanceConsentRequired: true;
  predictiveAccuracyVerifiedInProd: false;
}
