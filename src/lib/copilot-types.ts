import type {
  CopilotDraftAction,
  CopilotFact,
  CopilotToolName,
  DraftActionType,
  HouseholdRole,
  NotificationEventType,
  Visibility,
} from "@/domain/types";

export interface SerializedCopilotFact {
  factId: string;
  label: string;
  valueCents: string | null;
  valueText: string;
  unit: CopilotFact["unit"];
  period: string;
  category: string | null;
  nature: CopilotFact["nature"];
  engineVersion: string;
  sourceModule: string;
}

export interface SerializedCopilotDraftAction {
  id: string;
  householdId: string;
  conversationId: string | null;
  actionType: DraftActionType;
  status: CopilotDraftAction["status"];
  title: string;
  currentState: Record<string, string | number | boolean | null>;
  proposedChange: Record<string, string | number | boolean | null>;
  justification: string;
  estimatedImpactCents: string;
  risks: string[];
  assumptions: string[];
  consequences: string[];
  alternatives: string[];
  contextFingerprint: string;
  idempotencyKey: string;
  expiresAt: string;
  appliedBy: string | null;
  appliedAt: string | null;
  visibility: Visibility;
  createdAt: string;
}

export interface SerializedCopilotMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  facts?: SerializedCopilotFact[];
  toolsUsed?: CopilotToolName[];
  validationFallbackApplied?: boolean;
  limitations?: string[];
  draftActionId?: string | null;
}

export interface SerializedCopilotConversation {
  id: string;
  scope: "shared" | "personal";
  title: string;
  memoryEnabled: boolean;
  messages: SerializedCopilotMessage[];
  visibility: Visibility;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedAiQuotaStatus {
  monthlyCallLimit: number;
  monthlyBudgetUsdMicros: string;
  perOperationMaxTokens: number;
  usedCallsThisMonth: number;
  usedTokensThisMonth: number;
  usedCostUsdMicrosThisMonth: string;
  remainingCalls: number;
  isEnabled: boolean;
  familyConsentGranted: boolean;
  aiConsentEnabled: boolean;
}

export interface SerializedCopilotOverview {
  today: string;
  scope: "shared" | "personal";
  aiConsentEnabled: boolean;
  familyConsentGranted: boolean;
  modeLabel: string;
  activeProviderId: string;
  contextFingerprint: string;
  currentUser: {
    userId: string;
    displayName: string;
    role: HouseholdRole;
  };
  conversations: SerializedCopilotConversation[];
  draftActions: SerializedCopilotDraftAction[];
  quota: SerializedAiQuotaStatus;
}

export interface SerializedNotificationItem {
  id: string;
  eventType: NotificationEventType;
  priority: "critical" | "high" | "medium" | "low";
  title: string;
  bodyPreview: string;
  bodyDetail: string;
  dedupKey: string;
  isRead: boolean;
  isMuted: boolean;
  visibility: Visibility;
  createdAt: string;
}

export interface SerializedNotificationPreferences {
  quietHoursStart: number;
  quietHoursEnd: number;
  frequency: "immediate" | "daily_digest" | "weekly_digest";
  minPriority: "critical" | "high" | "medium" | "low";
  hideAmountsOnLockScreen: boolean;
  mutedEventTypes: NotificationEventType[];
}

export interface SerializedNotificationsCenter {
  today: string;
  scope: "shared" | "personal";
  unreadCount: number;
  items: SerializedNotificationItem[];
  preferences: SerializedNotificationPreferences;
}

export interface SerializedWeeklySummary {
  weekStart: string;
  weekEnd: string;
  safeToSpendMonthlyCents: string;
  recentInflowsCents: string;
  recentOutflowsCents: string;
  upcomingDueCount: number;
  upcomingDueTotalCents: string;
  overdueCount: number;
  riskSummary: string;
  budgetUtilizationPercent: number | null;
  topGoalProgressNote: string;
  priorityOpportunityTitle: string | null;
  priorityMissionTitle: string | null;
  decisionsFocus: string[];
}

export interface SerializedIntelligentMonthlyReport {
  cycleYear: number;
  cycleMonth: number;
  diagnosis: string;
  historicalComparisonNote: string;
  isComparablePeriod: boolean;
  potentialSavingsMonthlyCents: string;
  observedSavingsCents: string;
  causalityCaveat: string;
  acceptedRecommendationsCount: number;
  completedMissionsCount: number;
  netWorthCents: string;
  totalDebtCents: string;
  fhsScore: number | null;
  forecastRecommendedMethod: string | null;
  nextMonthSuggestedIncomeCents: string;
  nextMonthSuggestedExpenseCeilingCents: string;
}

export interface SerializedReceiptItem {
  id: string;
  merchantNormalized: string;
  productName: string;
  quantity: number;
  rawUnit: string;
  normalizedUnit: "g" | "ml" | "un";
  normalizedQuantity: number;
  unitPriceCents: string;
  totalPriceCents: string;
  discountCents: string;
  purchaseDate: string;
}
