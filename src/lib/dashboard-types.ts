import type {
  AccountKind,
  DataNature,
  DataStatus,
  HouseholdRole,
  IncomeClassification,
  IncomePredictability,
  PaymentMethod,
  StatementStatus,
  TransactionKind,
  TransactionStatus,
  Visibility,
} from "@/domain/types";
import type { DashboardIntelligenceHighlight } from "@/lib/intelligence-types";

export interface SerializedHorizon {
  horizonType: "until_next_income" | "until_end_of_month";
  horizonEndDate: string;
  hasConfirmedNextIncome: boolean;
  operationalLiquidityCents: string;
  minProjectedBalanceCents: string;
  cashSlackCents: string;
  budgetSlackCents: string | null;
  safeToSpendCents: string;
  cashDeficitRiskCents: string;
  firstRiskDate: string | null;
  breakdown: Array<{
    label: string;
    amountCents: string;
    kind: "liquidity" | "deduction" | "commitment" | "inflow" | "risk";
  }>;
}

export interface SerializedDashboard {
  today: string;
  householdId: string;
  householdName: string;
  isDemoData: boolean;
  currentUser: {
    id: string;
    userId: string;
    displayName: string;
    role: HouseholdRole;
  };
  aiConsentEnabled: boolean;
  onboarding: {
    stage: "started" | "income" | "accounts" | "expenses" | "completed";
    essentialMonthlyEstimateCents: string | null;
    essentialDataStatus: DataStatus;
    desiredStandardMonthlyCents: string | null;
    hasConfirmedNoDebts: boolean;
  };
  members: Array<{
    id: string;
    userId: string;
    displayName: string;
    role: HouseholdRole;
    status: string;
  }>;
  categories: Array<{
    id: string;
    name: string;
    kind: "income" | "expense";
    managementClass: string;
    isProtected: boolean;
  }>;
  accounts: Array<{
    id: string;
    name: string;
    accountKind: AccountKind;
    reconciledBalanceCents: string;
    calculatedBalanceCents: string;
    reconciliationDiffCents: string;
    reconciledAt?: string | null;
    overdraftLimitCents: string;
    isProtected: boolean;
    visibility: Visibility;
  }>;
  archivedAccounts?: SerializedDashboard["accounts"];
  creditCards: Array<{
    id: string;
    name: string;
    last4?: string | null;
    limitCents: string;
    usedLimitCents: string;
    availableLimitCents: string;
    creditSurplusCents: string;
    closingDay: number;
    dueDay: number;
    defaultPaymentAccountId?: string | null;
    visibility: Visibility;
    statements: Array<{
      id: string;
      cycleYear: number;
      cycleMonth: number;
      closingDate: string;
      dueDate: string;
      totalCents: string;
      paidCents: string;
      remainingCents: string;
      creditSurplusCents: string;
      status: StatementStatus;
    }>;
  }>;
  incomeSources: Array<{
    id: string;
    name: string;
    classification: IncomeClassification;
    predictability: IncomePredictability;
    expectedDay: number | null;
    defaultAmountCents: string | null;
    dataStatus: DataStatus;
    visibility: Visibility;
  }>;
  transactions: Array<{
    id: string;
    kind: TransactionKind;
    status: TransactionStatus;
    description: string;
    amountCents: string;
    purchaseDate: string;
    dueDate?: string | null;
    settledDate?: string | null;
    paymentMethod: PaymentMethod;
    accountId?: string | null;
    destinationAccountId?: string | null;
    creditCardId?: string | null;
    categoryId?: string | null;
    installmentCount: number;
    visibility: Visibility;
    notes?: string | null;
  }>;
  upcomingItems: Array<{
    id: string;
    title: string;
    dueDate: string;
    amountCents: string;
    kind: string;
    isOverdue: boolean;
  }>;
  calendarEvents: Array<{
    id: string;
    date: string;
    title: string;
    amountCents: string;
    kind: string;
    status: string;
  }>;
  safeToSpend: {
    meta: {
      version: string;
      dataNature: DataNature;
      assumptions: string[];
      limitations: string[];
    };
    status: "regular" | "preliminary" | "limited" | "unavailable";
    consolidatedLiquidBalanceCents: string;
    negativeAccountsTotalCents: string;
    protectedReservesExcludedCents: string;
    unbackedGoalsExcludedCents: string;
    overdueObligationsCents: string;
    untilNextIncome: SerializedHorizon;
    untilEndOfMonth: SerializedHorizon;
    warnings: string[];
  };
  threeViews: {
    period: { start: string; end: string };
    v1Consumption: {
      cashAndAccountExpensesCents: string;
      cardPurchasesFullCents: string;
      feesAndInterestCents: string;
      refundsAndCancellationsOffsetCents: string;
      netConsumptionCents: string;
    };
    v2MonthlyCommitments: {
      nonCardExpensesAndFeesCents: string;
      cardInstallmentsDueInMonthCents: string;
      plannedRecurringExpensesCents: string;
      debtPrincipalDueCents: string;
      totalCommitmentsCents: string;
      expectedIncomeCents: string;
      commitmentRatioPercent: number | null;
    };
    v3RealizedCashFlow: {
      cashInflowsCents: string;
      cashOutflowsCents: string;
      netCashFlowCents: string;
      internalTransfersExcludedCents: string;
      reserveMovesExcludedCents: string;
      cardPaymentsIncludedInOutflowCents: string;
    };
    reconciliationBridge: {
      v1MinusV3Cents: string;
      unpaidCardPurchasesMinusCardPaymentsCents: string;
      notes: string[];
    };
  };
  ledgerIntegrityCheckCents: string;
  intelligenceHighlight: DashboardIntelligenceHighlight;
}
