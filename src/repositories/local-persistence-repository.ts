import crypto from "node:crypto";
import type { Cents } from "@/domain/money";
import type {
  FinancialHealthScoreResult,
  Visibility,
} from "@/domain/types";
import { loadLocalDataset, saveLocalDataset } from "./local-store";
import type { FinancialPersistenceContract } from "./persistence-contract";
import { createAccountService, recordTransactionService } from "@/services/financial-service";
import { allocateReserveToGoalService } from "@/services/planning-service";

/**
 * Implementação local do FinancialPersistenceContract para homologação offline/isolada.
 */
export class LocalPersistenceRepository implements FinancialPersistenceContract {
  readonly mode = "local" as const;

  async getHouseholdMembers(householdId: string) {
    return loadLocalDataset().members.filter((m) => m.householdId === householdId);
  }

  async listAccounts(householdId: string) {
    return loadLocalDataset().accounts.filter((a) => a.householdId === householdId);
  }

  async listIncomeSources(householdId: string) {
    return loadLocalDataset().incomeSources.filter((i) => i.householdId === householdId);
  }

  async listCreditCards(householdId: string) {
    return loadLocalDataset().creditCards.filter((c) => c.householdId === householdId);
  }

  async listTransactions(householdId: string) {
    return loadLocalDataset().transactions.filter((t) => t.householdId === householdId);
  }

  async listRecurrences(householdId: string) {
    return loadLocalDataset().recurrences.filter((r) => r.householdId === householdId);
  }

  async postJournalEntry(params: {
    householdId: string;
    entryDate: string;
    description: string;
    eventType: string;
    postings: Array<{ ledgerAccountId: string; amountCents: Cents }>;
    idempotencyKey?: string;
    visibility?: Visibility;
  }): Promise<string> {
    const ds = loadLocalDataset();
    const sum = params.postings.reduce((acc, p) => acc + p.amountCents, 0n);
    if (sum !== 0n || params.postings.length < 2) {
      throw new Error("LEDGER_IMBALANCE: partidas dobradas devem somar zero.");
    }
    const id = `je-${crypto.randomUUID()}`;
    ds.journalEntries.push({
      id,
      householdId: params.householdId,
      entryDate: params.entryDate,
      description: params.description,
      eventType: params.eventType as "adjustment",
      status: "posted",
      idempotencyKey: params.idempotencyKey ?? null,
      postedBy: ds.currentUserId,
      visibility: params.visibility ?? "shared",
      ownerUserId: ds.currentUserId,
      postings: params.postings.map((p) => ({
        id: `lp-${crypto.randomUUID()}`,
        ledgerAccountId: p.ledgerAccountId,
        amountCents: p.amountCents,
      })),
    });
    saveLocalDataset(ds);
    return id;
  }

  async reverseJournalEntry(params: {
    householdId: string;
    entryId: string;
    reversalDate: string;
    reason: string;
  }): Promise<string> {
    const ds = loadLocalDataset();
    const orig = ds.journalEntries.find((e) => e.id === params.entryId && e.householdId === params.householdId);
    if (!orig) throw new Error("JOURNAL_NOT_FOUND");
    const id = `je-rev-${crypto.randomUUID()}`;
    orig.status = "reversed";
    orig.reversalReason = params.reason;
    ds.journalEntries.push({
      id,
      householdId: params.householdId,
      entryDate: params.reversalDate,
      description: `Estorno: ${orig.description}`,
      eventType: "reversal",
      status: "posted",
      reversesEntryId: orig.id,
      reversalReason: params.reason,
      postedBy: ds.currentUserId,
      visibility: orig.visibility,
      ownerUserId: orig.ownerUserId,
      postings: orig.postings.map((p) => ({
        id: `lp-${crypto.randomUUID()}`,
        ledgerAccountId: p.ledgerAccountId,
        amountCents: -p.amountCents,
      })),
    });
    saveLocalDataset(ds);
    return id;
  }

  async recordInstallmentPurchase(params: {
    creditCardId: string;
    categoryId: string | null;
    description: string;
    amountCents: Cents;
    purchaseDate: string;
    installmentCount: number;
    visibility?: Visibility;
  }): Promise<string> {
    const res = recordTransactionService({
      kind: "card_purchase",
      status: "posted",
      description: params.description,
      amountInput: (Number(params.amountCents) / 100).toFixed(2),
      purchaseDate: params.purchaseDate,
      creditCardId: params.creditCardId,
      categoryId: params.categoryId ?? undefined,
      installmentCount: params.installmentCount,
      visibility: params.visibility ?? "shared",
    });
    return res.transactionId;
  }

  async listBudgets(householdId: string) {
    return loadLocalDataset().budgets.filter((b) => b.householdId === householdId);
  }

  async listDebts(householdId: string) {
    return loadLocalDataset().debts.filter((d) => d.householdId === householdId);
  }

  async listReserves(householdId: string) {
    return loadLocalDataset().reserves.filter((r) => r.householdId === householdId);
  }

  async listGoals(householdId: string) {
    return loadLocalDataset().goals.filter((g) => g.householdId === householdId);
  }

  async allocateReserveToGoal(params: {
    reserveId: string;
    goalId: string;
    amountCents: Cents;
  }): Promise<string> {
    allocateReserveToGoalService({
      reserveId: params.reserveId,
      goalId: params.goalId,
      amountInput: (Number(params.amountCents) / 100).toFixed(2),
    });
    return params.goalId;
  }

  async listAssets(householdId: string) {
    return loadLocalDataset().assets.filter((a) => a.householdId === householdId);
  }

  async listSimulations(householdId: string) {
    return loadLocalDataset().simulationScenarios.filter((s) => s.householdId === householdId);
  }

  async listPurchaseEvaluations(householdId: string) {
    return loadLocalDataset().purchaseEvaluations.filter((p) => p.householdId === householdId);
  }

  async listImportBatches(householdId: string) {
    return loadLocalDataset().importBatches.filter((b) => b.householdId === householdId);
  }

  async listMonthlyClosures(householdId: string) {
    return loadLocalDataset().monthlyClosures.filter((c) => c.householdId === householdId);
  }

  async listFinancialSnapshots(householdId: string) {
    return loadLocalDataset().financialSnapshots.filter((s) => s.householdId === householdId);
  }

  async listFinancialPatterns(householdId: string) {
    return loadLocalDataset().financialPatterns.filter((p) => p.householdId === householdId);
  }

  async listRecommendations(householdId: string) {
    return loadLocalDataset().recommendations.filter((r) => r.householdId === householdId);
  }

  async listSavingsOpportunities(householdId: string) {
    return loadLocalDataset().savingsOpportunities.filter((o) => o.householdId === householdId);
  }

  async listSavingsResults(householdId: string) {
    return loadLocalDataset().savingsResults.filter((s) => s.householdId === householdId);
  }

  async listFinancialHealthScores(householdId: string) {
    return loadLocalDataset().financialHealthScores.filter((f) => f.householdId === householdId);
  }

  async listFinancialMissions(householdId: string) {
    return loadLocalDataset().financialMissions.filter((m) => m.householdId === householdId);
  }

  async listFinancialForecasts(householdId: string) {
    return loadLocalDataset().financialForecasts.filter((f) => f.householdId === householdId);
  }

  async fetchFinancialPreferences(householdId: string) {
    return loadLocalDataset().financialPreferences.filter((p) => p.householdId === householdId);
  }

  async upsertFinancialPreference(params: {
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
  }): Promise<void> {
    const ds = loadLocalDataset();
    const existing = ds.financialPreferences.find(
      (p) =>
        p.householdId === params.householdId &&
        p.ownerUserId === params.ownerUserId &&
        p.visibility === params.visibility &&
        p.preferenceKey === params.preferenceKey,
    );
    const now = new Date().toISOString();
    if (existing) {
      existing.preferenceValue = params.preferenceValue;
      existing.source = params.source;
      existing.scopeType = params.scopeType;
      existing.confidenceStatus = params.confidenceStatus;
      existing.isInferred = params.isInferred;
      existing.isProtectedOverride = params.isProtectedOverride;
      existing.updatedAt = now;
    } else {
      ds.financialPreferences.push({
        id: `pref-${crypto.randomUUID()}`,
        householdId: params.householdId,
        ownerUserId: params.ownerUserId,
        visibility: params.visibility,
        preferenceKey: params.preferenceKey,
        preferenceValue: params.preferenceValue,
        source: params.source,
        scopeType: params.scopeType,
        confidenceStatus: params.confidenceStatus,
        isInferred: params.isInferred,
        isProtectedOverride: params.isProtectedOverride,
        updatedAt: now,
      });
    }
    saveLocalDataset(ds);
  }

  async saveFinancialHealthScore(params: FinancialHealthScoreResult): Promise<void> {
    const ds = loadLocalDataset();
    ds.financialHealthScores = [
      ...ds.financialHealthScores.filter(
        (f) =>
          !(
            f.householdId === params.householdId &&
            f.visibility === params.visibility &&
            f.ownerUserId === params.ownerUserId &&
            f.periodYear === params.periodYear &&
            f.periodMonth === params.periodMonth &&
            f.engineVersion === params.engineVersion
          ),
      ),
      params,
    ];
    saveLocalDataset(ds);
  }

  async saveRecommendationFeedback(params: {
    householdId: string;
    recommendationId: string;
    action: "accepted" | "rejected" | "snoozed" | "not_applicable" | "review_requested";
    reason?: string | null;
    dataFingerprint: string;
    actorUserId: string;
  }): Promise<void> {
    const ds = loadLocalDataset();
    ds.recommendationFeedback.push({
      id: `fb-${crypto.randomUUID()}`,
      householdId: params.householdId,
      recommendationId: params.recommendationId,
      action: params.action,
      reason: params.reason ?? null,
      dataFingerprint: params.dataFingerprint,
      actorUserId: params.actorUserId,
      createdAt: new Date().toISOString(),
    });
    saveLocalDataset(ds);
  }

  async getAiQuotaConfig(householdId: string) {
    const cfg = loadLocalDataset().aiQuotaConfig;
    return cfg.householdId === householdId ? cfg : null;
  }

  async consumeAiQuota(params: {
    householdId: string;
    model: string;
    provider: string;
    feature: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsdMicros: bigint;
    usageMonth: string;
    visibility?: Visibility;
  }): Promise<string> {
    const ds = loadLocalDataset();
    const cfg = ds.aiQuotaConfig;
    if (!cfg.isEnabled || !cfg.familyConsentGranted) {
      throw new Error("AI_CONSENT_REQUIRED");
    }
    const id = `usage-${crypto.randomUUID()}`;
    ds.aiUsageLedger.push({
      id,
      householdId: params.householdId,
      actorUserId: ds.currentUserId,
      model: params.model,
      provider: params.provider,
      feature: params.feature,
      callsCount: 1,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      estimatedCostUsdMicros: params.estimatedCostUsdMicros,
      billedCostUsdMicros: null,
      usageMonth: params.usageMonth,
      visibility: params.visibility ?? "shared",
      ownerUserId: ds.currentUserId,
      createdAt: new Date().toISOString(),
    });
    saveLocalDataset(ds);
    return id;
  }

  async listAiUsageLedger(householdId: string, usageMonth?: string) {
    return loadLocalDataset().aiUsageLedger.filter(
      (u) => u.householdId === householdId && (!usageMonth || u.usageMonth === usageMonth),
    );
  }

  async listCopilotConversations(householdId: string) {
    return loadLocalDataset().copilotConversations.filter((c) => c.householdId === householdId);
  }

  async listCopilotDraftActions(householdId: string) {
    return loadLocalDataset().copilotDraftActions.filter((d) => d.householdId === householdId);
  }

  async applyDraftAction(params: {
    householdId: string;
    draftId: string;
    currentFingerprint: string;
  }): Promise<string> {
    const ds = loadLocalDataset();
    const draft = ds.copilotDraftActions.find(
      (d) => d.id === params.draftId && d.householdId === params.householdId,
    );
    if (!draft) throw new Error("DRAFT_NOT_FOUND");
    if (draft.status === "applied") return "already_applied";
    if (draft.contextFingerprint !== params.currentFingerprint) {
      draft.status = "stale";
      saveLocalDataset(ds);
      throw new Error("STALE_PROPOSAL");
    }
    draft.status = "applied";
    draft.appliedAt = new Date().toISOString();
    draft.appliedBy = ds.currentUserId;
    saveLocalDataset(ds);
    return "applied";
  }

  async listNotifications(householdId: string) {
    return loadLocalDataset().notifications.filter((n) => n.householdId === householdId);
  }

  async getNotificationPreferences(householdId: string, userId: string) {
    return (
      loadLocalDataset().notificationPreferences.find(
        (p) => p.householdId === householdId && p.userId === userId,
      ) ?? null
    );
  }

  async listReceiptItems(householdId: string) {
    return loadLocalDataset().receiptItems.filter((i) => i.householdId === householdId);
  }

  // Helper conveniente mantido para testes de contrato
  createLocalAccount(name: string, initialBalanceInput: string) {
    return createAccountService({ name, accountKind: "checking", initialBalanceInput });
  }
}
