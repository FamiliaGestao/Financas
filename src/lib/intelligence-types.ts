import type {
  BacktestMethodName,
  CapabilityMaturity,
  ContextualEducationCard,
  FhsDimensionResult,
  HouseholdRole,
  PaymentMethod,
  RecommendationPriorityTier,
  RecommendationStatus,
  SavingsClassification,
  SavingsOpportunityStatus,
  StabilizationStageId,
  StructuredCopilotPayload,
  Visibility,
} from "@/domain/types";

export interface SerializedIntelligenceOverview {
  today: string;
  householdId: string;
  householdName: string;
  isDemoData: boolean;
  scope: "shared" | "personal";
  currentUser: {
    id: string;
    userId: string;
    displayName: string;
    role: HouseholdRole;
  };
  aiConsentEnabled: boolean;
  ledgerIntegrityCheckCents: string;
  incrementalStatus: {
    cacheHit: boolean;
    fingerprint: string;
    computedAt: string;
  };
  dataQuality: {
    periodStart: string;
    periodEnd: string;
    observationCount: number;
    activeAccountsCount: number;
    reconciledAccountsCount: number;
    completenessRatio: number;
    recencyScore: number;
    reconciliationRatio: number;
    categorizedRatio: number;
    estimatedRatio: number;
    coverageRatio: number;
    grade: "high" | "medium" | "low" | "insufficient";
    duplicateCandidateCount: number;
    uncategorizedCount: number;
    validFullMonths: string[];
    partialMonths: string[];
    unrecordedMonths: string[];
    criticalGaps: string[];
    limitations: string[];
    maturityByCapability: CapabilityMaturity[];
  };
  fhs: {
    id: string;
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
    dimensions: FhsDimensionResult[];
    positiveFactors: string[];
    attentionFactors: string[];
    improvementOpportunities: string[];
    educationalDisclaimer: string;
    comparison: {
      comparable: boolean;
      deltaScore: number | null;
      note: string;
    };
  };
  fhsHistory: Array<{
    id: string;
    periodYear: number;
    periodMonth: number;
    engineVersion: string;
    score: number | null;
    status: "unavailable" | "preliminary" | "regular";
    coverageRatio: number;
    riskCapApplied: number | null;
    stabilizationStage: StabilizationStageId;
  }>;
  stabilizationStage: {
    stage: StabilizationStageId;
    stageNumber: 1 | 2 | 3 | 4 | 5;
    title: string;
    summary: string;
    regressedFromPrevious: boolean;
    metCriteria: string[];
    pendingCriteria: string[];
    evidence: string[];
    nextActions: string[];
  };
  savings: {
    rawMonthlyTotalCents: string;
    consolidatedMonthlyPotentialCents: string;
    consolidatedAnnualPotentialCents: string;
    overlapAvoidedMonthlyCents: string;
    overlapGroups: Array<{
      overlapGroupId: string;
      opportunityIds: string[];
      rawSumMonthlyCents: string;
      consolidatedMonthlyCents: string;
      overlapEliminatedCents: string;
      reason: string;
    }>;
    opportunities: Array<{
      id: string;
      ruleId: string;
      engineVersion: string;
      categoryId: string | null;
      overlapGroupId: string;
      title: string;
      periodStart: string;
      periodEnd: string;
      historicalCents: string;
      referenceCents: string;
      monthlyPotentialCents: string;
      annualPotentialCents: string;
      isRecurring: boolean;
      confidence: "high" | "medium" | "low" | "insufficient";
      difficulty: "low" | "medium" | "high";
      qolImpact: "minimal" | "moderate" | "noticeable";
      suggestedAction: string;
      assumptions: string[];
      risks: string[];
      evidence: string[];
      validUntil: string;
      status: SavingsOpportunityStatus;
      respectsProtectedCategory: boolean;
    }>;
    verificationResults: Array<{
      id: string;
      opportunityId: string | null;
      missionId: string | null;
      classification: SavingsClassification;
      potentialCents: string;
      observedCents: string;
      differenceCents: string;
      compensatedByOtherCategories: boolean;
      compensationDeltaCents: string;
      periodStart: string;
      periodEnd: string;
      coverageRatio: number;
      externalFactors: string[];
      summary: string;
      createdAt: string;
    }>;
  };
  patterns: {
    behavioralSummary: {
      topMerchants: Array<{ merchant: string; count: number; totalCents: string }>;
      weekendSpendCents: string;
      weekdaySpendCents: string;
      postSalary7DaySharePercent: number | null;
      topCategoryConcentrationPercent: number | null;
      topCategoryId: string | null;
      creditDependencyPercent: number | null;
      futureInstallmentsTotalCents: string;
    };
    detectedRecurrences: Array<{
      id: string;
      idempotencyKey: string;
      normalizedMerchant: string;
      description: string;
      kind: "income" | "expense";
      categoryId: string | null;
      paymentMethod: PaymentMethod;
      frequency: "weekly" | "biweekly" | "monthly" | "quarterly" | "annual";
      averageCents: string;
      occurrenceCount: number;
      lastDate: string;
      confirmationStatus: "detected" | "confirmed" | "rejected";
      autoConfirmed: false;
      evidence: string[];
      disclaimer: string;
    }>;
    anomalies: Array<{
      id: string;
      transactionId: string;
      normalizedMerchant: string;
      categoryId: string | null;
      amountCents: string;
      baselineMedianCents: string;
      madCents: string;
      absoluteDeltaCents: string;
      percentageDelta: number;
      method: "median_mad" | "mad_zero_rule" | "simple_low_sample_rule";
      sampleSize: number;
      date: string;
      explanation: string;
      disclaimer: string;
    }>;
    costCreepFindings: Array<{
      id: string;
      normalizedMerchant: string;
      categoryId: string | null;
      previousAverageCents: string;
      recentAverageCents: string;
      deltaCents: string;
      percentageIncrease: number;
      changeKind: "total_value_increase" | "frequency_increase" | "pattern_change";
      periodLabel: string;
      evidence: string[];
      disclaimer: string;
    }>;
    lifestyleInflation: {
      detected: boolean;
      monthsAnalyzed: number;
      incomeGrowthPercent: number | null;
      recurringExpenseGrowthPercent: number | null;
      essentialExpenseGrowthPercent: number | null;
      flexibleExpenseGrowthPercent: number | null;
      summary: string;
      evidence: string[];
      caveat: string;
    };
  };
  recommendations: Array<{
    id: string;
    engineVersion: string;
    sourceEngine: string;
    priorityTier: RecommendationPriorityTier;
    priorityScore: number;
    dedupKey: string;
    title: string;
    summary: string;
    suggestedAction: string;
    potentialMonthlyCents: string;
    confidence: "high" | "medium" | "low" | "insufficient";
    status: RecommendationStatus;
    validUntil: string;
    linkedOpportunityId: string | null;
    goalImpact: {
      goalId: string;
      goalName: string;
      allocatedMonthlySavingCents: string;
      currentMonthsRemaining: number | null;
      simulatedMonthsRemaining: number | null;
      monthsSaved: number | null;
      isSimulatedOnly: true;
    } | null;
    evidence: string[];
    limitations: string[];
  }>;
  suppressedRejectedCount: number;
  goalAllocationsSummary: Array<{
    goalId: string;
    goalName: string;
    allocatedMonthlySavingCents: string;
    simulatedMonthsSaved: number | null;
  }>;
  missions: Array<{
    id: string;
    recommendationId: string;
    goalId: string | null;
    title: string;
    description: string;
    actionPlan: string;
    dueDate: string;
    priority: number;
    potentialImpactCents: string;
    observedImpactCents: string | null;
    status: "active" | "completed" | "dismissed" | "expired";
    assignedTo: string | null;
    verificationPending: boolean;
    evidence: string[];
    createdAt: string;
    completedAt?: string | null;
  }>;
  maxActiveMissions: number;
  backtesting: {
    engineVersion: string;
    eligibleMonthsCount: number;
    evaluatedStepsCount: number;
    recommendedMethod: BacktestMethodName | null;
    methods: Array<{
      method: BacktestMethodName;
      label: string;
      sampleCount: number;
      maeCents: string;
      biasCents: string;
      wapePercent: number | null;
    }>;
    limitations: string[];
  };
  educationCards: ContextualEducationCard[];
  memory: {
    preferences: Array<{
      id: string;
      preferenceKey: string;
      preferenceValue: string;
      source: "explicit" | "category_correction" | "feedback";
      scopeType: "household" | "user";
      confidenceStatus: "explicit" | "inferred" | "hypothesis" | "proven";
      isInferred: boolean;
      visibility: Visibility;
      updatedAt: string;
    }>;
    learnedMappings: Array<{
      id: string;
      normalizedMerchant: string;
      categoryId: string;
      categoryName: string;
      source: "explicit" | "history" | "correction";
      confidenceScore: number;
      correctionCount: number;
      visibility: Visibility;
      updatedAt: string;
    }>;
    categories: Array<{
      id: string;
      name: string;
      managementClass: string;
      isProtected: boolean;
    }>;
  };
  copilotPrep: StructuredCopilotPayload;
}

export interface DashboardIntelligenceHighlight {
  fhsScore: number | null;
  fhsStatus: "unavailable" | "preliminary" | "regular";
  fhsCoveragePercent: number;
  fhsRiskCapApplied: number | null;
  stabilizationStageTitle: string;
  consolidatedMonthlyPotentialCents: string;
  priorityOpportunityTitle: string | null;
  priorityOpportunityMonthlyCents: string | null;
  priorityMission: {
    id: string;
    title: string;
    dueDate: string;
    potentialImpactCents: string;
  } | null;
  riskAlert: string | null;
  smartEmptyStateMessage: string | null;
  hasSufficientHistory: boolean;
}
