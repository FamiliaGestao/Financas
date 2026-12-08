import crypto from "node:crypto";
import { centsToJsonString, sumCents } from "@/domain/money";
import type {
  AiQuotaConfig,
  Budget,
  CopilotConversation,
  CopilotDraftAction,
  CopilotFact,
  CopilotMessage,
  FinancialMission,
  NotificationEventType,
  NotificationPreferences,
  ReceiptItemRecord,
  RecommendationItem,
  Visibility,
} from "@/domain/types";
import { runWalkForwardBacktest } from "@/engines/backtesting/forecast-eval";
import { validateAndRestoreBackupIsolated, type BackupValidationReport } from "@/engines/backup/portability";
import { evaluateBudget } from "@/engines/bie/budget";
import { validateDraftActionForApplication } from "@/engines/copilot/draft-actions";
import {
  DeterministicLocalCopilotProvider,
  runFinancialCopilot,
} from "@/engines/copilot/copilot";
import type { ScopedToolDataset } from "@/engines/copilot/tools";
import { evaluateDataQuality } from "@/engines/data-quality/quality";
import { evaluateDebts } from "@/engines/dme/debt";
import { computeLedgerBalances } from "@/engines/fce/ledger";
import { computeFinancialHealthScore } from "@/engines/fhe/health";
import { runFinancialIntelligenceEngine } from "@/engines/fie/intelligence";
import { previewAdvancedBankImport } from "@/engines/importer/advanced-import";
import { compareProductPricesSafely, parseReceiptItemsText } from "@/engines/importer/receipt-items";
import { buildScopedNotifications } from "@/engines/notifications/notifications";
import { buildIntelligentMonthlyReport, buildWeeklyFinancialSummary } from "@/engines/reports/weekly-monthly";
import { computeSafeToSpend, type AccountWithBalance } from "@/engines/safe-to-spend/safe-to-spend";
import { runSavingsIntelligenceEngine } from "@/engines/sie/savings";
import { computeWealthEvolution } from "@/engines/wee/wealth";
import type {
  SerializedAiQuotaStatus,
  SerializedCopilotConversation,
  SerializedCopilotDraftAction,
  SerializedCopilotFact,
  SerializedCopilotOverview,
  SerializedIntelligentMonthlyReport,
  SerializedNotificationsCenter,
  SerializedNotificationPreferences,
  SerializedReceiptItem,
  SerializedWeeklySummary,
} from "@/lib/copilot-types";
import { loadLocalDataset, saveLocalDataset } from "@/repositories/local-store";
import type { HouseholdDataset } from "@/repositories/types";
import { canManageHouseholdRole, canWriteRole, type ScopedRecord, type SecurityContext } from "@/security/auth";
import {
  getMonthBounds,
  getTodayIso,
  resolveDatasetSecurityContext,
  suggestCategoryForDescription,
} from "./financial-service";

function filterByScope<T extends ScopedRecord>(
  ctx: SecurityContext,
  scope: "shared" | "personal",
  records: readonly T[],
): T[] {
  if (scope === "shared") {
    // D14 & D15: registros private de qualquer usuário jamais entram no escopo compartilhado
    return records.filter((r) => r.householdId === ctx.householdId && r.visibility === "shared");
  }
  return records.filter(
    (r) => r.householdId === ctx.householdId && r.visibility === "private" && r.ownerUserId === ctx.userId,
  );
}

function defaultQuotaConfig(dataset: HouseholdDataset): AiQuotaConfig {
  return (
    dataset.aiQuotaConfig ?? {
      householdId: dataset.householdId,
      monthlyBudgetUsdMicros: 500000n,
      monthlyCallLimit: 120,
      perOperationMaxTokens: 4096,
      isEnabled: false,
      familyConsentGranted: false,
      updatedAt: new Date().toISOString(),
    }
  );
}

function defaultNotificationPrefs(householdId: string, userId: string): NotificationPreferences {
  return {
    id: `npref-${userId}`,
    householdId,
    userId,
    quietHoursStart: 22,
    quietHoursEnd: 7,
    frequency: "immediate",
    minPriority: "low",
    hideAmountsOnLockScreen: true,
    mutedEventTypes: [],
    updatedAt: new Date().toISOString(),
  };
}

function computeCopilotFingerprint(params: {
  scope: "shared" | "personal";
  today: string;
  accounts: readonly AccountWithBalance[];
  transactions: readonly { id: string; status: string; amountCents: bigint; categoryId?: string | null }[];
  budgets: readonly { id: string; status: string; version: number; plannedIncomeCents: bigint }[];
  goals: readonly { id: string; status: string; allocatedCents: bigint }[];
  debts: readonly { id: string; status: string; currentBalanceCents: bigint }[];
}): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        scope: params.scope,
        today: params.today,
        accounts: params.accounts.map((a) => `${a.id}:${a.calculatedBalanceCents.toString()}`),
        txs: params.transactions.map((t) => `${t.id}:${t.status}:${t.amountCents.toString()}:${t.categoryId ?? ""}`),
        budgets: params.budgets.map((b) => `${b.id}:${b.status}:${b.version}:${b.plannedIncomeCents.toString()}`),
        goals: params.goals.map((g) => `${g.id}:${g.status}:${g.allocatedCents.toString()}`),
        debts: params.debts.map((d) => `${d.id}:${d.status}:${d.currentBalanceCents.toString()}`),
      }),
    )
    .digest("hex")
    .slice(0, 16);
}

function buildScopedCopilotState(params: {
  dataset: HouseholdDataset;
  ctx: SecurityContext;
  scope: "shared" | "personal";
  today: string;
}) {
  const { dataset, ctx, scope, today } = params;
  const visibility: Visibility = scope === "shared" ? "shared" : "private";
  const [curYear, curMonth] = today.split("-").map(Number);
  const { start: monthStart, end: monthEnd } = getMonthBounds(today);

  const accounts = filterByScope(ctx, scope, dataset.accounts);
  const entries = filterByScope(ctx, scope, dataset.journalEntries);
  const transactions = filterByScope(ctx, scope, dataset.transactions);
  const statements = filterByScope(ctx, scope, dataset.statements);
  const reserves = filterByScope(ctx, scope, dataset.reserves);
  const goals = filterByScope(ctx, scope, dataset.goals);
  const incomeSources = filterByScope(ctx, scope, dataset.incomeSources);
  const recurrences = filterByScope(ctx, scope, dataset.recurrences);
  const budgets = filterByScope(ctx, scope, dataset.budgets);
  const seasonalEvents = filterByScope(ctx, scope, dataset.seasonalEvents);
  const debts = filterByScope(ctx, scope, dataset.debts);
  const assets = filterByScope(ctx, scope, dataset.assets);
  const creditCards = filterByScope(ctx, scope, dataset.creditCards);
  const closures = filterByScope(ctx, scope, dataset.monthlyClosures);
  const preferences = filterByScope(ctx, scope, dataset.financialPreferences);
  const missions = filterByScope(ctx, scope, dataset.financialMissions);
  const opportunitiesExisting = filterByScope(ctx, scope, dataset.savingsOpportunities);
  const existingMappings = filterByScope(ctx, scope, dataset.merchantCategoryMappings);
  const existingPatterns = filterByScope(ctx, scope, dataset.financialPatterns);
  const scopedInstallments = dataset.installments.filter((inst) =>
    transactions.some((t) => t.id === inst.transactionId),
  );

  const ledgerBalances = computeLedgerBalances(dataset.ledgerAccounts, entries);
  const accountsWithBalances: AccountWithBalance[] = accounts.map((acc) => ({
    ...acc,
    calculatedBalanceCents: ledgerBalances.data.rawAccountSums[acc.ledgerAccountId] ?? 0n,
  }));

  const contextFingerprint = computeCopilotFingerprint({
    scope,
    today,
    accounts: accountsWithBalances,
    transactions,
    budgets,
    goals,
    debts,
  });

  const dq = evaluateDataQuality({
    today,
    accounts,
    incomeSources,
    transactions,
    closures,
    seasonalEvents,
  });

  const approvedBudget =
    budgets
      .filter(
        (b) =>
          b.status === "approved" &&
          b.periodType === "monthly" &&
          b.periodYear === curYear &&
          b.periodMonth === curMonth,
      )
      .sort((a, b) => b.version - a.version)[0] ?? null;

  const budgetEval = evaluateBudget({
    today,
    periodStart: monthStart,
    periodEnd: monthEnd,
    budget: approvedBudget,
    categories: dataset.categories,
    transactions,
    installments: scopedInstallments,
    recurrences,
    seasonalEvents,
  });

  const sts = computeSafeToSpend({
    today,
    accounts: accountsWithBalances,
    reserves,
    goals,
    statements,
    transactions,
    incomeSources,
    recurrences,
    debts,
    safetyMarginCents: approvedBudget?.safetyMarginCents ?? 0n,
    approvedBudgetSlackCents: budgetEval.data.approvedBudgetSlackCents,
  });

  const fie = runFinancialIntelligenceEngine({
    today,
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility,
    transactions,
    categories: dataset.categories,
    incomeSources,
    creditCards,
    dataQuality: dq.data,
    existingPatterns,
    existingMappings,
  });

  const sie = runSavingsIntelligenceEngine({
    today,
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility,
    transactions,
    categories: dataset.categories,
    budgets,
    detectedRecurrences: fie.data.detectedRecurrences,
    costCreepFindings: fie.data.costCreepFindings,
    dataQuality: dq.data,
    preferences,
    existingOpportunities: opportunitiesExisting,
  });

  const scopedFhsHistory = filterByScope(ctx, scope, dataset.financialHealthScores);
  const prevFhs =
    scopedFhsHistory
      .filter((f) => !(f.periodYear === curYear && f.periodMonth === curMonth && f.engineVersion === "fhe-v1.0.0"))
      .sort((a, b) => b.periodYear * 12 + b.periodMonth - (a.periodYear * 12 + a.periodMonth))[0] ?? null;

  const fhe = computeFinancialHealthScore({
    id: `fhs-cop-${scope}-${curYear}-${String(curMonth).padStart(2, "0")}`,
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility,
    today,
    periodYear: curYear!,
    periodMonth: curMonth!,
    accounts: accountsWithBalances,
    incomeSources,
    transactions,
    debts,
    reserves,
    goals,
    budget: approvedBudget,
    budgetReport: approvedBudget ? budgetEval.data : null,
    safeToSpend: sts.data,
    dataQuality: dq.data,
    hasConfirmedNoDebts: dataset.onboarding.hasConfirmedNoDebts,
    essentialMonthlyEstimateCents: dataset.onboarding.essentialMonthlyEstimateCents,
    previousStage: prevFhs?.stabilizationStage ?? null,
  });

  const toolDataset: ScopedToolDataset = {
    ctx,
    scope,
    today,
    monthStart,
    monthEnd,
    accounts: accountsWithBalances,
    ledgerAccounts: dataset.ledgerAccounts,
    journalEntries: entries,
    categories: dataset.categories,
    incomeSources,
    creditCards,
    statements,
    installments: scopedInstallments,
    recurrences,
    transactions,
    reserves,
    goals,
    budgets,
    seasonalEvents,
    debts,
    assets,
    monthlyClosures: closures,
    preferences,
    dataQuality: dq.data,
    fhs: fhe.data,
    stage: fhe.stageResult,
    opportunities: sie.data.opportunities,
    consolidatedMonthlyPotentialCents: sie.data.consolidatedMonthlyPotentialCents,
    missions,
    essentialMonthlyEstimateCents: dataset.onboarding.essentialMonthlyEstimateCents,
    desiredStandardMonthlyCents: dataset.onboarding.desiredStandardMonthlyCents ?? null,
  };

  return {
    toolDataset,
    contextFingerprint,
    approvedBudget,
    budgetReport: budgetEval.data,
    sts: sts.data,
    fie: fie.data,
    sie: sie.data,
    fhe: fhe.data,
    debtReport: evaluateDebts({ debts }).data,
  };
}

function serializeFact(fact: CopilotFact): SerializedCopilotFact {
  return {
    ...fact,
    valueCents: fact.valueCents !== null ? centsToJsonString(fact.valueCents) : null,
  };
}

function serializeDraftAction(draft: CopilotDraftAction): SerializedCopilotDraftAction {
  return {
    id: draft.id,
    householdId: draft.householdId,
    conversationId: draft.conversationId,
    actionType: draft.actionType,
    status: draft.status,
    title: draft.title,
    currentState: draft.currentState,
    proposedChange: draft.proposedChange,
    justification: draft.justification,
    estimatedImpactCents: centsToJsonString(draft.estimatedImpactCents),
    risks: draft.risks,
    assumptions: draft.assumptions,
    consequences: draft.consequences,
    alternatives: draft.alternatives,
    contextFingerprint: draft.contextFingerprint,
    idempotencyKey: draft.idempotencyKey,
    expiresAt: draft.expiresAt,
    appliedBy: draft.appliedBy ?? null,
    appliedAt: draft.appliedAt ?? null,
    visibility: draft.visibility,
    createdAt: draft.createdAt,
  };
}

function serializeConversation(c: CopilotConversation): SerializedCopilotConversation {
  return {
    id: c.id,
    scope: c.scope,
    title: c.title,
    memoryEnabled: c.memoryEnabled,
    visibility: c.visibility,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    messages: c.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt,
      facts: m.facts?.map(serializeFact),
      toolsUsed: m.toolsUsed,
      validationFallbackApplied: m.validationFallbackApplied,
      limitations: m.limitations,
      draftActionId: m.draftActionId ?? null,
    })),
  };
}

function serializeQuotaStatus(
  dataset: HouseholdDataset,
  ctx: SecurityContext,
  usageMonth: string,
): SerializedAiQuotaStatus {
  const cfg = defaultQuotaConfig(dataset);
  const monthEntries = dataset.aiUsageLedger.filter(
    (e) => e.householdId === ctx.householdId && e.usageMonth === usageMonth,
  );
  const usedCalls = monthEntries.reduce((acc, e) => acc + e.callsCount, 0);
  const usedTokens = monthEntries.reduce((acc, e) => acc + e.inputTokens + e.outputTokens, 0);
  const usedCost = sumCents(monthEntries.map((e) => e.estimatedCostUsdMicros));
  return {
    monthlyCallLimit: cfg.monthlyCallLimit,
    monthlyBudgetUsdMicros: centsToJsonString(cfg.monthlyBudgetUsdMicros),
    perOperationMaxTokens: cfg.perOperationMaxTokens,
    usedCallsThisMonth: usedCalls,
    usedTokensThisMonth: usedTokens,
    usedCostUsdMicrosThisMonth: centsToJsonString(usedCost),
    remainingCalls: Math.max(0, cfg.monthlyCallLimit - usedCalls),
    isEnabled: cfg.isEnabled,
    familyConsentGranted: cfg.familyConsentGranted,
    aiConsentEnabled: ctx.aiConsentEnabled,
  };
}

export function getCopilotOverviewService(params: {
  sessionUserId?: string | null;
  scope?: "shared" | "personal";
  todayOverride?: string;
}): SerializedCopilotOverview {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const scope = params.scope ?? "shared";
  const today = params.todayOverride ?? getTodayIso();
  const scoped = buildScopedCopilotState({ dataset, ctx, scope, today });
  const quotaConfig = defaultQuotaConfig(dataset);
  const member = dataset.members.find((m) => m.userId === ctx.userId)!;

  const conversations = filterByScope(ctx, scope, dataset.copilotConversations).filter(
    (c) => c.scope === scope,
  );
  const draftActions = filterByScope(ctx, scope, dataset.copilotDraftActions);

  const externalReady = ctx.aiConsentEnabled && quotaConfig.familyConsentGranted && process.env.VITA_EXTERNAL_AI_ENABLED === "true";

  return {
    today,
    scope,
    aiConsentEnabled: ctx.aiConsentEnabled,
    familyConsentGranted: quotaConfig.familyConsentGranted,
    modeLabel: externalReady
      ? "Modo Híbrido Controlado (IA autorizada + validação determinística)"
      : "Modo Determinístico Local (sem envio externo de dados)",
    activeProviderId: externalReady ? "vita-external-gateway" : "vita-deterministic-local",
    contextFingerprint: scoped.contextFingerprint,
    currentUser: {
      userId: ctx.userId,
      displayName: member.displayName,
      role: ctx.role,
    },
    conversations: conversations.map(serializeConversation),
    draftActions: draftActions.map(serializeDraftAction),
    quota: serializeQuotaStatus(dataset, ctx, today.slice(0, 7)),
  };
}

export async function askCopilotService(params: {
  sessionUserId?: string | null;
  scope?: "shared" | "personal";
  question: string;
  conversationId?: string | null;
  todayOverride?: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const scope = params.scope ?? "shared";
  const today = params.todayOverride ?? getTodayIso();
  const visibility: Visibility = scope === "shared" ? "shared" : "private";
  const scoped = buildScopedCopilotState({ dataset, ctx, scope, today });
  const quotaConfig = defaultQuotaConfig(dataset);

  // Nunca usar IA externa paga/real sem autorização dupla + flag explícita em dev/local
  const provider = new DeterministicLocalCopilotProvider();

  let conversation = params.conversationId
    ? dataset.copilotConversations.find((c) => c.id === params.conversationId)
    : undefined;

  if (conversation) {
    if (conversation.householdId !== ctx.householdId || conversation.scope !== scope) {
      throw new Error("AUTH_FORBIDDEN: conversa não pertence ao escopo autorizado.");
    }
    if (conversation.visibility === "private" && conversation.ownerUserId !== ctx.userId) {
      throw new Error("AUTH_FORBIDDEN: conversa pessoal pertence a outro usuário.");
    }
  }

  const nowIso = new Date().toISOString();
  if (!conversation) {
    conversation = {
      id: crypto.randomUUID(),
      householdId: ctx.householdId,
      scope,
      title: params.question.trim().slice(0, 52) || "Consulta financeira",
      memoryEnabled: true,
      messages: [],
      visibility,
      ownerUserId: ctx.userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    dataset.copilotConversations.unshift(conversation);
  }

  const result = await runFinancialCopilot({
    question: params.question,
    dataset: scoped.toolDataset,
    contextFingerprint: scoped.contextFingerprint,
    quotaConfig,
    usageLedger: dataset.aiUsageLedger,
    conversationId: conversation.id,
    provider,
  });

  if (result.proposedDraftAction) {
    const existingDraft = dataset.copilotDraftActions.find(
      (d) =>
        d.householdId === ctx.householdId &&
        d.idempotencyKey === result.proposedDraftAction!.idempotencyKey &&
        d.status === "pending",
    );
    if (!existingDraft) {
      dataset.copilotDraftActions.unshift(result.proposedDraftAction);
    }
  }

  const userMsg: CopilotMessage = {
    id: crypto.randomUUID(),
    role: "user",
    content: params.question.trim(),
    createdAt: nowIso,
  };
  const assistantMsg: CopilotMessage = {
    id: crypto.randomUUID(),
    role: "assistant",
    content: result.answerText,
    createdAt: new Date().toISOString(),
    facts: result.facts,
    toolsUsed: result.toolsUsed,
    validationFallbackApplied: result.validationFallbackApplied,
    limitations: result.limitations,
    draftActionId: result.proposedDraftAction?.id ?? null,
  };

  if (conversation.memoryEnabled) {
    conversation.messages.push(userMsg, assistantMsg);
  } else {
    conversation.messages = [userMsg, assistantMsg];
  }
  conversation.updatedAt = assistantMsg.createdAt;

  dataset.aiUsageLedger.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    model: result.usageRecord.model,
    provider: result.usageRecord.providerId,
    feature: `copilot_${scope}`,
    callsCount: 1,
    inputTokens: result.usageRecord.inputTokens,
    outputTokens: result.usageRecord.outputTokens,
    estimatedCostUsdMicros: result.usageRecord.estimatedCostUsdMicros,
    billedCostUsdMicros: null,
    usageMonth: today.slice(0, 7),
    visibility,
    ownerUserId: ctx.userId,
    createdAt: assistantMsg.createdAt,
  });

  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: "copilot.question_answered",
    entityType: "copilot_conversation",
    entityId: conversation.id,
    createdAt: assistantMsg.createdAt,
  });

  saveLocalDataset(dataset);

  return {
    conversation: serializeConversation(conversation),
    reply: {
      id: assistantMsg.id,
      role: assistantMsg.role,
      content: assistantMsg.content,
      createdAt: assistantMsg.createdAt,
      facts: result.facts.map(serializeFact),
      toolsUsed: result.toolsUsed,
      validationFallbackApplied: result.validationFallbackApplied,
      promptInjectionDetected: result.promptInjectionDetected,
      limitations: result.limitations,
      draftAction: result.proposedDraftAction ? serializeDraftAction(result.proposedDraftAction) : null,
    },
    quota: serializeQuotaStatus(dataset, ctx, today.slice(0, 7)),
  };
}

export function applyDraftActionService(params: {
  sessionUserId?: string | null;
  draftId: string;
  todayOverride?: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const today = params.todayOverride ?? getTodayIso();
  const draft = dataset.copilotDraftActions.find(
    (d) => d.id === params.draftId && d.householdId === ctx.householdId,
  );
  if (!draft) {
    throw new Error("DRAFT_NOT_FOUND: rascunho assistido não encontrado.");
  }

  const scope: "shared" | "personal" = draft.visibility === "shared" ? "shared" : "personal";
  const scoped = buildScopedCopilotState({ dataset, ctx, scope, today });
  const nowIso = new Date().toISOString();

  const decision = validateDraftActionForApplication({
    draft,
    currentContextFingerprint: scoped.contextFingerprint,
    nowIso,
    actorCanWrite: canWriteRole(ctx.role),
    actorUserId: ctx.userId,
  });

  if (decision.alreadyApplied) {
    return { ok: true, alreadyApplied: true, draft: serializeDraftAction(draft) };
  }

  if (!decision.canApply) {
    if (decision.nextStatus) {
      draft.status = decision.nextStatus;
      saveLocalDataset(dataset);
    }
    throw new Error(decision.error ?? "DRAFT_CANNOT_BE_APPLIED");
  }

  // Efetiva somente após validação explícita: cria rascunho de orçamento ou missão financeira ativa (sem tocar saldos bancários)
  if (draft.actionType === "budget_proposal") {
    const [year, month] = today.split("-").map(Number);
    const plannedIncomeRaw = draft.proposedChange.plannedIncomeCents;
    const plannedIncome = typeof plannedIncomeRaw === "string" ? BigInt(plannedIncomeRaw) : 500000n;
    const newBudget: Budget = {
      id: crypto.randomUUID(),
      householdId: ctx.householdId,
      name: `Orçamento Assistido ${String(month).padStart(2, "0")}/${year}`,
      periodType: "monthly",
      periodYear: year!,
      periodMonth: month!,
      version: dataset.budgets.length + 1,
      status: "draft",
      plannedIncomeCents: plannedIncome,
      safetyMarginCents: (plannedIncome * 10n) / 100n,
      categories: [],
      notes: `Criado via DraftAction ${draft.id} após confirmação explícita do usuário.`,
      visibility: draft.visibility,
      ownerUserId: ctx.userId,
      createdBy: ctx.userId,
      createdAt: nowIso,
    };
    dataset.budgets.push(newBudget);
  } else {
    const recId = `rec-from-${draft.id}`;
    if (!dataset.recommendations.some((r) => r.id === recId)) {
      const recItem: RecommendationItem = {
        id: recId,
        householdId: ctx.householdId,
        engineVersion: "copilot-v1.0.0",
        sourceEngine: "copilot",
        priorityTier: "intermediate",
        priorityScore: 50,
        dedupKey: recId,
        title: draft.title,
        summary: draft.justification,
        suggestedAction: draft.consequences[0] ?? draft.justification,
        potentialMonthlyCents: draft.estimatedImpactCents,
        confidence: "medium",
        status: "in_progress",
        validUntil: today,
        snoozeUntil: null,
        linkedOpportunityId: null,
        goalImpact: null,
        evidence: [draft.justification],
        limitations: draft.assumptions,
        dataFingerprint: draft.contextFingerprint,
        visibility: draft.visibility,
        ownerUserId: ctx.userId,
      };
      dataset.recommendations.push(recItem);
    }

    const mission: FinancialMission = {
      id: crypto.randomUUID(),
      householdId: ctx.householdId,
      recommendationId: recId,
      goalId: null,
      title: draft.title,
      description: draft.justification,
      actionPlan: draft.consequences[0] ?? draft.justification,
      dueDate: today,
      priority: 1,
      potentialImpactCents: draft.estimatedImpactCents,
      observedImpactCents: null,
      status: "active",
      assignedTo: ctx.userId,
      verificationPending: false,
      evidence: [draft.justification],
      visibility: draft.visibility,
      ownerUserId: ctx.userId,
      createdAt: nowIso,
    };
    dataset.financialMissions.unshift(mission);
  }

  draft.status = "applied";
  draft.appliedBy = ctx.userId;
  draft.appliedAt = nowIso;

  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: "copilot.draft_applied",
    entityType: "copilot_draft_action",
    entityId: draft.id,
    createdAt: nowIso,
  });

  saveLocalDataset(dataset);
  return { ok: true, alreadyApplied: false, draft: serializeDraftAction(draft) };
}

export function rejectDraftActionService(params: {
  sessionUserId?: string | null;
  draftId: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");
  const draft = dataset.copilotDraftActions.find(
    (d) => d.id === params.draftId && d.householdId === ctx.householdId,
  );
  if (!draft) throw new Error("DRAFT_NOT_FOUND");
  if (draft.visibility === "private" && draft.ownerUserId !== ctx.userId) {
    throw new Error("AUTH_FORBIDDEN");
  }
  draft.status = "rejected";
  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: "copilot.draft_rejected",
    entityType: "copilot_draft_action",
    entityId: draft.id,
    createdAt: new Date().toISOString(),
  });
  saveLocalDataset(dataset);
  return { ok: true, draft: serializeDraftAction(draft) };
}

export function deleteCopilotConversationService(params: {
  sessionUserId?: string | null;
  conversationId: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");
  const conv = dataset.copilotConversations.find(
    (c) => c.id === params.conversationId && c.householdId === ctx.householdId,
  );
  if (!conv) throw new Error("CONVERSATION_NOT_FOUND");
  if (conv.visibility === "private" && conv.ownerUserId !== ctx.userId) {
    throw new Error("AUTH_FORBIDDEN");
  }
  dataset.copilotConversations = dataset.copilotConversations.filter((c) => c.id !== conv.id);
  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: "copilot.conversation_deleted",
    entityType: "copilot_conversation",
    entityId: conv.id,
    createdAt: new Date().toISOString(),
  });
  saveLocalDataset(dataset);
  return { ok: true };
}

export function toggleCopilotMemoryService(params: {
  sessionUserId?: string | null;
  conversationId: string;
  memoryEnabled: boolean;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");
  const conv = dataset.copilotConversations.find(
    (c) => c.id === params.conversationId && c.householdId === ctx.householdId,
  );
  if (!conv) throw new Error("CONVERSATION_NOT_FOUND");
  if (conv.visibility === "private" && conv.ownerUserId !== ctx.userId) {
    throw new Error("AUTH_FORBIDDEN");
  }
  conv.memoryEnabled = params.memoryEnabled;
  if (!params.memoryEnabled) {
    conv.messages = conv.messages.slice(-2);
  }
  conv.updatedAt = new Date().toISOString();
  saveLocalDataset(dataset);
  return { ok: true, conversation: serializeConversation(conv) };
}

export function updateAiQuotaConfigService(params: {
  sessionUserId?: string | null;
  monthlyCallLimit?: number;
  familyConsentGranted?: boolean;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  if (!canManageHouseholdRole(ctx.role)) {
    throw new Error("AUTH_FORBIDDEN: somente admin/owner pode ajustar cota de IA da família.");
  }
  const current = defaultQuotaConfig(dataset);
  const next: AiQuotaConfig = {
    householdId: ctx.householdId,
    monthlyBudgetUsdMicros: current.monthlyBudgetUsdMicros,
    monthlyCallLimit: params.monthlyCallLimit ?? current.monthlyCallLimit,
    perOperationMaxTokens: current.perOperationMaxTokens,
    isEnabled: params.familyConsentGranted ?? current.isEnabled,
    familyConsentGranted: params.familyConsentGranted ?? current.familyConsentGranted,
    updatedAt: new Date().toISOString(),
  };
  dataset.aiQuotaConfig = next;
  dataset.auditLogs.push({
    id: crypto.randomUUID(),
    householdId: ctx.householdId,
    actorUserId: ctx.userId,
    action: "privacy.ai_quota_updated",
    entityType: "ai_quota_config",
    entityId: ctx.householdId,
    createdAt: next.updatedAt,
  });
  saveLocalDataset(dataset);
  return serializeQuotaStatus(dataset, ctx, getTodayIso().slice(0, 7));
}

export function getNotificationsCenterService(params: {
  sessionUserId?: string | null;
  scope?: "shared" | "personal";
  todayOverride?: string;
  currentHour?: number;
}): SerializedNotificationsCenter {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const scope = params.scope ?? "shared";
  const today = params.todayOverride ?? getTodayIso();
  const visibility: Visibility = scope === "shared" ? "shared" : "private";
  const scoped = buildScopedCopilotState({ dataset, ctx, scope, today });

  const prefs =
    dataset.notificationPreferences.find((p) => p.householdId === ctx.householdId && p.userId === ctx.userId) ??
    defaultNotificationPrefs(ctx.householdId, ctx.userId);

  const readKeys = new Set(
    dataset.notifications
      .filter((n) => n.householdId === ctx.householdId && n.isRead && (n.visibility === "shared" || n.ownerUserId === ctx.userId))
      .map((n) => n.dedupKey),
  );

  const items = buildScopedNotifications({
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility,
    today,
    currentHour: params.currentHour,
    safeToSpend: scoped.sts,
    transactions: scoped.toolDataset.transactions,
    statements: scoped.toolDataset.statements,
    budgetReport: scoped.approvedBudget ? scoped.budgetReport : null,
    goals: scoped.toolDataset.goals,
    missions: scoped.toolDataset.missions,
    opportunities: scoped.sie.opportunities,
    costCreepFindings: scoped.fie.costCreepFindings,
    preferences: prefs,
    existingReadKeys: readKeys,
  });

  return {
    today,
    scope,
    unreadCount: items.filter((i) => !i.isRead && !i.isMuted).length,
    items: items.map((item) => ({
      id: item.id,
      eventType: item.eventType,
      priority: item.priority,
      title: item.title,
      bodyPreview: prefs.hideAmountsOnLockScreen ? item.bodySafePreview : item.bodyDetail,
      bodyDetail: item.bodyDetail,
      dedupKey: item.dedupKey,
      isRead: item.isRead,
      isMuted: item.isMuted,
      visibility: item.visibility,
      createdAt: item.createdAt,
    })),
    preferences: {
      quietHoursStart: prefs.quietHoursStart,
      quietHoursEnd: prefs.quietHoursEnd,
      frequency: prefs.frequency,
      minPriority: prefs.minPriority,
      hideAmountsOnLockScreen: prefs.hideAmountsOnLockScreen,
      mutedEventTypes: prefs.mutedEventTypes,
    },
  };
}

export function markNotificationReadService(params: {
  sessionUserId?: string | null;
  dedupKey: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const existing = dataset.notifications.find(
    (n) => n.householdId === ctx.householdId && n.dedupKey === params.dedupKey,
  );
  if (existing) {
    existing.isRead = true;
  } else {
    dataset.notifications.push({
      id: crypto.randomUUID(),
      householdId: ctx.householdId,
      eventType: "upcoming_due",
      priority: "low",
      title: "Notificação lida",
      bodySafePreview: "Marcada como lida.",
      bodyDetail: "Marcada como lida.",
      dedupKey: params.dedupKey,
      isRead: true,
      isMuted: false,
      visibility: "private",
      ownerUserId: ctx.userId,
      createdAt: new Date().toISOString(),
    });
  }
  saveLocalDataset(dataset);
  return { ok: true };
}

export function updateNotificationPreferencesService(params: {
  sessionUserId?: string | null;
  quietHoursStart?: number;
  quietHoursEnd?: number;
  frequency?: NotificationPreferences["frequency"];
  minPriority?: NotificationPreferences["minPriority"];
  hideAmountsOnLockScreen?: boolean;
  mutedEventTypes?: NotificationEventType[];
}): SerializedNotificationPreferences {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  let prefs = dataset.notificationPreferences.find(
    (p) => p.householdId === ctx.householdId && p.userId === ctx.userId,
  );
  if (!prefs) {
    prefs = defaultNotificationPrefs(ctx.householdId, ctx.userId);
    dataset.notificationPreferences.push(prefs);
  }
  if (params.quietHoursStart !== undefined) prefs.quietHoursStart = params.quietHoursStart;
  if (params.quietHoursEnd !== undefined) prefs.quietHoursEnd = params.quietHoursEnd;
  if (params.frequency !== undefined) prefs.frequency = params.frequency;
  if (params.minPriority !== undefined) prefs.minPriority = params.minPriority;
  if (params.hideAmountsOnLockScreen !== undefined) {
    prefs.hideAmountsOnLockScreen = params.hideAmountsOnLockScreen;
  }
  if (params.mutedEventTypes !== undefined) prefs.mutedEventTypes = params.mutedEventTypes;
  prefs.updatedAt = new Date().toISOString();

  saveLocalDataset(dataset);
  return {
    quietHoursStart: prefs.quietHoursStart,
    quietHoursEnd: prefs.quietHoursEnd,
    frequency: prefs.frequency,
    minPriority: prefs.minPriority,
    hideAmountsOnLockScreen: prefs.hideAmountsOnLockScreen,
    mutedEventTypes: prefs.mutedEventTypes,
  };
}

export function getWeeklySummaryService(params: {
  sessionUserId?: string | null;
  scope?: "shared" | "personal";
  todayOverride?: string;
}): SerializedWeeklySummary {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const scope = params.scope ?? "shared";
  const today = params.todayOverride ?? getTodayIso();
  const scoped = buildScopedCopilotState({ dataset, ctx, scope, today });

  const summary = buildWeeklyFinancialSummary({
    today,
    transactions: scoped.toolDataset.transactions,
    safeToSpend: scoped.sts,
    budgetReport: scoped.approvedBudget ? scoped.budgetReport : null,
    goals: scoped.toolDataset.goals,
    opportunities: scoped.sie.opportunities,
    missions: scoped.toolDataset.missions,
  });

  return {
    weekStart: summary.weekStart,
    weekEnd: summary.weekEnd,
    safeToSpendMonthlyCents: centsToJsonString(summary.safeToSpendMonthlyCents),
    recentInflowsCents: centsToJsonString(summary.recentInflowsCents),
    recentOutflowsCents: centsToJsonString(summary.recentOutflowsCents),
    upcomingDueCount: summary.upcomingDueCount,
    upcomingDueTotalCents: centsToJsonString(summary.upcomingDueTotalCents),
    overdueCount: summary.overdueCount,
    riskSummary: summary.riskSummary,
    budgetUtilizationPercent: summary.budgetUtilizationPercent,
    topGoalProgressNote: summary.topGoalProgressNote,
    priorityOpportunityTitle: summary.priorityOpportunityTitle,
    priorityMissionTitle: summary.priorityMissionTitle,
    decisionsFocus: summary.decisionsFocus,
  };
}

export function getIntelligentMonthlyReportService(params: {
  sessionUserId?: string | null;
  scope?: "shared" | "personal";
  todayOverride?: string;
}): SerializedIntelligentMonthlyReport {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const scope = params.scope ?? "shared";
  const today = params.todayOverride ?? getTodayIso();
  const [curYear, curMonth] = today.split("-").map(Number);
  const scoped = buildScopedCopilotState({ dataset, ctx, scope, today });

  const wealth = computeWealthEvolution({
    accounts: scoped.toolDataset.accounts,
    reserves: scoped.toolDataset.reserves,
    assets: scoped.toolDataset.assets,
    debts: scoped.toolDataset.debts,
    statements: scoped.toolDataset.statements,
    periodTransactions: scoped.toolDataset.transactions,
  });

  const backtesting = runWalkForwardBacktest({
    today,
    monthlySeries: scoped.toolDataset.dataQuality.monthlyCoverage,
    targetMetric: "expense",
  });

  const plannedIncomeCents = sumCents(
    scoped.toolDataset.incomeSources
      .filter((s) => s.isActive && s.defaultAmountCents !== null)
      .map((s) => s.defaultAmountCents!),
  );

  const scopedRecommendations = filterByScope(ctx, scope, dataset.recommendations);
  const scopedSavingsResults = filterByScope(ctx, scope, dataset.savingsResults);
  const fullMonthExpenses = scoped.toolDataset.dataQuality.monthlyCoverage
    .filter((m) => m.isCompleteMonth)
    .map((m) => m.totalExpenseCents);
  const avgExpenseCents =
    fullMonthExpenses.length > 0
      ? sumCents(fullMonthExpenses) / BigInt(fullMonthExpenses.length)
      : scoped.toolDataset.transactions
          .filter((t) => t.kind === "expense" && t.status === "posted")
          .reduce((acc, t) => acc + t.amountCents, 0n);

  const report = buildIntelligentMonthlyReport({
    cycleYear: curYear!,
    cycleMonth: curMonth!,
    validFullMonths: scoped.toolDataset.dataQuality.validFullMonths,
    consolidatedMonthlyPotentialCents: scoped.sie.consolidatedMonthlyPotentialCents,
    savingsResults: scopedSavingsResults,
    recommendations: scopedRecommendations,
    missions: scoped.toolDataset.missions,
    wealthReport: wealth.data,
    debtReport: scoped.debtReport,
    fhs: scoped.fhe,
    backtesting: backtesting.data,
    plannedIncomeCents,
    averageExpenseCents: avgExpenseCents,
  });

  return {
    cycleYear: report.cycleYear,
    cycleMonth: report.cycleMonth,
    diagnosis: report.diagnosis,
    historicalComparisonNote: report.historicalComparisonNote,
    isComparablePeriod: report.isComparablePeriod,
    potentialSavingsMonthlyCents: centsToJsonString(report.potentialSavingsMonthlyCents),
    observedSavingsCents: centsToJsonString(report.observedSavingsCents),
    causalityCaveat: report.causalityCaveat,
    acceptedRecommendationsCount: report.acceptedRecommendationsCount,
    completedMissionsCount: report.completedMissionsCount,
    netWorthCents: centsToJsonString(report.netWorthCents),
    totalDebtCents: centsToJsonString(report.totalDebtCents),
    fhsScore: report.fhsScore,
    forecastRecommendedMethod: report.forecastRecommendedMethod,
    nextMonthSuggestedIncomeCents: centsToJsonString(report.nextMonthSuggestedIncomeCents),
    nextMonthSuggestedExpenseCeilingCents: centsToJsonString(report.nextMonthSuggestedExpenseCeilingCents),
  };
}

export function previewAdvancedImportService(params: {
  sessionUserId?: string | null;
  format: "csv" | "ofx" | "xlsx";
  fileName: string;
  rawBytes: Uint8Array;
  accountId: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const existing = filterByScope(ctx, "shared", dataset.transactions).concat(
    filterByScope(ctx, "personal", dataset.transactions),
  );
  const { security, preview } = previewAdvancedBankImport({
    format: params.format,
    fileName: params.fileName,
    rawBytes: params.rawBytes,
    existingTransactions: existing,
    accountId: params.accountId,
    suggestCategory: (desc) => suggestCategoryForDescription(desc, params.sessionUserId),
  });
  if (!security.safe || !preview) {
    return {
      safe: false,
      rejectedReason: security.rejectedReason ?? "IMPORT_REJECTED",
      preview: null,
    };
  }
  const normalizedCsv = [
    "Data;Descrição;Valor",
    ...preview.rows
      .filter((r) => r.dateIso && r.signedAmountCents !== null)
      .map(
        (r) =>
          `${r.dateIso};${r.description.replace(/;/g, ",")};${(Number(r.signedAmountCents!) / 100)
            .toFixed(2)
            .replace(".", ",")}`,
      ),
  ].join("\n");

  return {
    safe: true,
    rejectedReason: null,
    normalizedCsv,
    preview: {
      ...preview,
      rows: preview.rows.map((r) => ({
        ...r,
        signedAmountCents: r.signedAmountCents !== null ? centsToJsonString(r.signedAmountCents) : null,
      })),
    },
  };
}

export function saveReceiptItemsService(params: {
  sessionUserId?: string | null;
  merchantName: string;
  purchaseDate: string;
  rawText: string;
  visibility?: Visibility;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  if (!canWriteRole(ctx.role)) throw new Error("AUTH_FORBIDDEN");
  const parsed = parseReceiptItemsText({
    householdId: ctx.householdId,
    ownerUserId: ctx.userId,
    visibility: params.visibility ?? "shared",
    merchantName: params.merchantName,
    purchaseDate: params.purchaseDate,
    rawText: params.rawText,
  });
  for (const item of parsed) {
    dataset.receiptItems.push(item);
  }
  saveLocalDataset(dataset);
  return {
    insertedCount: parsed.length,
    items: parsed.map(serializeReceiptItem),
  };
}

function serializeReceiptItem(item: ReceiptItemRecord): SerializedReceiptItem {
  return {
    id: item.id,
    merchantNormalized: item.merchantNormalized,
    productName: item.productName,
    quantity: item.quantity,
    rawUnit: item.rawUnit,
    normalizedUnit: item.normalizedUnit,
    normalizedQuantity: item.normalizedQuantity,
    unitPriceCents: centsToJsonString(item.unitPriceCents),
    totalPriceCents: centsToJsonString(item.totalPriceCents),
    discountCents: centsToJsonString(item.discountCents),
    purchaseDate: item.purchaseDate,
  };
}

export function getReceiptItemsComparisonService(params: {
  sessionUserId?: string | null;
  query?: string;
}) {
  const dataset = loadLocalDataset();
  const ctx = resolveDatasetSecurityContext(dataset, params.sessionUserId);
  const authorized = dataset.receiptItems.filter(
    (r) => r.householdId === ctx.householdId && (r.visibility === "shared" || r.ownerUserId === ctx.userId),
  );
  const comparison = params.query ? compareProductPricesSafely(authorized, params.query) : null;
  return {
    items: authorized.map(serializeReceiptItem),
    comparison: comparison
      ? {
          ...comparison,
          lowestNormalizedPriceCentsPerUnit:
            comparison.lowestNormalizedPriceCentsPerUnit !== null
              ? centsToJsonString(comparison.lowestNormalizedPriceCentsPerUnit)
              : null,
        }
      : null,
  };
}

export function validateBackupRestoreDryRunService(params: {
  sessionUserId?: string | null;
  backupJson: string;
}): BackupValidationReport {
  const dataset = loadLocalDataset();
  resolveDatasetSecurityContext(dataset, params.sessionUserId);
  return validateAndRestoreBackupIsolated(params.backupJson);
}
