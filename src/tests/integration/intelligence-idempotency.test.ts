import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDraftAction } from "@/engines/copilot/draft-actions";
import {
  LOCAL_HOUSEHOLD_ID,
  LOCAL_OWNER_ID,
  loadLocalDataset,
  resetLocalDataset,
  saveLocalDataset,
} from "@/repositories/local-store";
import {
  IdCodec,
  syncRemoteDatasetChanges,
  type RemoteDatasetHandle,
} from "@/repositories/supabase-dataset-adapter";
import { applyDraftActionService } from "@/services/copilot-service";
import {
  createAccountService,
  recordTransactionService,
} from "@/services/financial-service";
import { getSerializedIntelligenceOverview } from "@/services/intelligence-service";

interface RecordedCall {
  table: string;
  op: "insert" | "upsert" | "update" | "delete";
  payload: unknown;
  options?: unknown;
  inColumn?: string;
  inValues?: unknown[];
}

const recordedCalls: RecordedCall[] = [];

function createMockSupabaseClient() {
  return {
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    from: (table: string) => {
      const builder = {
        insert: (payload: unknown) => {
          recordedCalls.push({ table, op: "insert", payload });
          return Promise.resolve({ data: null, error: null });
        },
        upsert: (payload: unknown, options?: unknown) => {
          recordedCalls.push({ table, op: "upsert", payload, options });
          return Promise.resolve({ data: null, error: null });
        },
        update: (payload: unknown) => {
          const entry: RecordedCall = { table, op: "update", payload };
          recordedCalls.push(entry);
          return {
            eq: () => ({
              eq: () => ({
                select: () => Promise.resolve({ data: [{ id: "mock-id" }], error: null }),
              }),
              select: () => Promise.resolve({ data: [{ id: "mock-id" }], error: null }),
              then: (resolve: (v: { data: null; error: null }) => void) =>
                resolve({ data: null, error: null }),
            }),
          };
        },
        delete: () => {
          const entry: RecordedCall = { table, op: "delete", payload: null };
          recordedCalls.push(entry);
          return {
            in: (col: string, values: unknown[]) => {
              entry.inColumn = col;
              entry.inValues = values;
              return Promise.resolve({ data: null, error: null });
            },
            eq: () => Promise.resolve({ data: null, error: null }),
          };
        },
      };
      return builder;
    },
  };
}

vi.mock("@/security/supabase/server", () => ({
  createSupabaseServerClient: async () => createMockSupabaseClient(),
}));

describe("Intelligence & Adapter Idempotency + FK Integrity", () => {
  let isolatedDir = "";

  beforeAll(() => {
    isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "vita-intel-idempotency-"));
    process.env.VITA_DATA_DIR = isolatedDir;
  });

  afterAll(() => {
    delete process.env.VITA_DATA_DIR;
    if (isolatedDir && fs.existsSync(isolatedDir)) {
      fs.rmSync(isolatedDir, { recursive: true, force: true });
    }
  });

  beforeEach(() => {
    resetLocalDataset();
    recordedCalls.length = 0;
  });

  it("preserves persisted PostgreSQL UUIDs across repeated getSerializedIntelligenceOverview calls (FHS, patterns, mappings, opps, recs)", () => {
    const { accountId } = createAccountService({
      name: "Conta Idempotência",
      accountKind: "checking",
      initialBalanceInput: "5000,00",
      sessionUserId: LOCAL_OWNER_ID,
    });

    for (const ym of ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]) {
      recordTransactionService({
        kind: "income",
        description: "Salário Mensal",
        amountInput: "7500,00",
        purchaseDate: `${ym}-05`,
        accountId,
        categoryId: "cat-salario",
        sessionUserId: LOCAL_OWNER_ID,
      });
      recordTransactionService({
        kind: "expense",
        description: "Streaming Familiar",
        amountInput: ym >= "2026-11" ? "79,90" : "49,90",
        purchaseDate: `${ym}-12`,
        accountId,
        categoryId: "cat-assinaturas",
        sessionUserId: LOCAL_OWNER_ID,
      });
    }

    // 1. Primeira geração cria registros
    getSerializedIntelligenceOverview({
      scope: "shared",
      sessionUserId: LOCAL_OWNER_ID,
      todayOverride: "2026-12-07",
      forceRecompute: true,
      persist: true,
    });

    // Simular UUIDs reais vindos do PostgreSQL (loadRemoteDataset)
    const ds = loadLocalDataset();
    const pgFhsId = crypto.randomUUID();
    expect(ds.financialHealthScores.length).toBeGreaterThanOrEqual(1);
    ds.financialHealthScores = ds.financialHealthScores.map((f) => ({ ...f, id: pgFhsId }));

    const pgPatternIds = ds.financialPatterns.map(() => crypto.randomUUID());
    ds.financialPatterns = ds.financialPatterns.map((p, idx) => ({ ...p, id: pgPatternIds[idx]! }));

    const pgOppIds = ds.savingsOpportunities.map(() => crypto.randomUUID());
    ds.savingsOpportunities = ds.savingsOpportunities.map((o, idx) => ({ ...o, id: pgOppIds[idx]! }));

    const pgRecIds = ds.recommendations.map(() => crypto.randomUUID());
    ds.recommendations = ds.recommendations.map((r, idx) => ({ ...r, id: pgRecIds[idx]! }));

    const pgMapIds = ds.merchantCategoryMappings.map(() => crypto.randomUUID());
    ds.merchantCategoryMappings = ds.merchantCategoryMappings.map((m, idx) => ({
      ...m,
      id: pgMapIds[idx]!,
    }));

    saveLocalDataset(ds);

    // 2. Segunda execução (inclusive com forceRecompute: true, como ocorre em reloads/troca de aba)
    const secondOverview = getSerializedIntelligenceOverview({
      scope: "shared",
      sessionUserId: LOCAL_OWNER_ID,
      todayOverride: "2026-12-07",
      forceRecompute: true,
      persist: true,
    });

    expect(secondOverview.fhs.id).toBe(pgFhsId);

    const after = loadLocalDataset();
    expect(after.financialHealthScores).toHaveLength(1);
    expect(after.financialHealthScores[0]!.id).toBe(pgFhsId);

    for (const id of pgPatternIds) {
      expect(after.financialPatterns.some((p) => p.id === id)).toBe(true);
    }
    for (const id of pgOppIds) {
      expect(after.savingsOpportunities.some((o) => o.id === id)).toBe(true);
    }
    for (const id of pgRecIds) {
      expect(after.recommendations.some((r) => r.id === id)).toBe(true);
    }
    for (const id of pgMapIds) {
      expect(after.merchantCategoryMappings.some((m) => m.id === id)).toBe(true);
    }
  });

  it("ensures mission DraftActions create their referenced RecommendationItem to satisfy PostgreSQL FK", () => {
    const today = "2026-12-07";
    const expectedCopilotFingerprint = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          scope: "shared",
          today,
          accounts: [],
          txs: [],
          budgets: [],
          goals: [],
          debts: [],
        }),
      )
      .digest("hex")
      .slice(0, 16);

    const ds = loadLocalDataset();
    const validDraft = buildDraftAction({
      id: "draft-mission-fk-2",
      householdId: LOCAL_HOUSEHOLD_ID,
      conversationId: null,
      actionType: "mission_activation",
      title: "Revisar assinaturas mensais",
      currentState: { activeSubscriptions: 3 },
      proposedChange: { targetSavingsCents: "10000" },
      justification: "Reduzir custo fixo mensal em assinaturas.",
      estimatedImpactCents: 10000n,
      risks: [],
      assumptions: ["Sem multa contratual"],
      consequences: ["Criar missão ativa para cancelar assinatura ociosa"],
      alternatives: [],
      contextFingerprint: expectedCopilotFingerprint,
      idempotencyKey: "draft-mission-fk-2",
      todayIso: today,
      visibility: "shared",
      ownerUserId: LOCAL_OWNER_ID,
    });
    ds.copilotDraftActions.push(validDraft);
    saveLocalDataset(ds);

    const applied = applyDraftActionService({
      sessionUserId: LOCAL_OWNER_ID,
      draftId: validDraft.id,
      todayOverride: today,
    });

    expect(applied.ok).toBe(true);
    const after = loadLocalDataset();
    const createdMission = after.financialMissions.find(
      (m) => m.recommendationId === `rec-from-${validDraft.id}`,
    );
    expect(createdMission).toBeDefined();
    const matchingRec = after.recommendations.find(
      (r) => r.id === createdMission!.recommendationId,
    );
    expect(matchingRec).toBeDefined();
    expect(matchingRec!.householdId).toBe(after.householdId);
  });

  it("syncRemoteDatasetChanges uses idempotent upsert(ignoreDuplicates) for FHS and deletes removed preferences", async () => {
    const before = loadLocalDataset();
    const prefId = crypto.randomUUID();
    before.financialPreferences.push({
      id: prefId,
      householdId: LOCAL_HOUSEHOLD_ID,
      preferenceKey: "pref_removida",
      preferenceValue: "valor",
      source: "explicit",
      visibility: "shared",
      ownerUserId: LOCAL_OWNER_ID,
      updatedAt: "2026-12-07",
    });

    const after = loadLocalDataset();
    after.financialHealthScores.push({
      id: "fhs-shared-2026-12-v1",
      householdId: LOCAL_HOUSEHOLD_ID,
      periodYear: 2026,
      periodMonth: 12,
      engineVersion: "fhe-v1.0.0",
      score: null,
      uncappedScore: null,
      status: "unavailable",
      coverageRatio: 0,
      eligibleWeightPercent: 0,
      riskCapApplied: null,
      capReasons: [],
      stabilizationStage: "conhecimento",
      dimensions: [],
      positiveFactors: [],
      attentionFactors: [],
      improvementOpportunities: [],
      educationalDisclaimer: "Indicador educacional.",
      visibility: "shared",
      ownerUserId: LOCAL_OWNER_ID,
      createdAt: "2026-12-07",
    });

    const handle: RemoteDatasetHandle = {
      userId: LOCAL_OWNER_ID,
      householdId: LOCAL_HOUSEHOLD_ID,
      codec: new IdCodec(LOCAL_HOUSEHOLD_ID),
      before,
    };

    await syncRemoteDatasetChanges({ handle, after });

    const fhsUpsert = recordedCalls.find((c) => c.table === "financial_health_scores");
    expect(fhsUpsert).toBeDefined();
    expect(fhsUpsert!.op).toBe("upsert");
    expect(fhsUpsert!.options).toEqual({ ignoreDuplicates: true });

    const prefDelete = recordedCalls.find(
      (c) => c.table === "financial_preferences" && c.op === "delete",
    );
    expect(prefDelete).toBeDefined();
    expect(prefDelete!.inColumn).toBe("id");
    expect(prefDelete!.inValues).toEqual([prefId]);
  });
});
