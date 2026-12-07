import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LocalPersistenceRepository } from "@/repositories/local-persistence-repository";
import {
  LOCAL_OWNER_ID,
  loadLocalDataset,
  resetLocalDataset,
} from "@/repositories/local-store";
import {
  assertLocalStoreAllowed,
  assertSafeLocalDataPath,
  PersistenceConfigurationError,
} from "@/repositories/runtime-mode";
import {
  RepositoryOperationError,
  SupabaseFinancialRepository,
} from "@/repositories/supabase-repository";
import {
  addHouseholdMemberService,
  createAccountService,
  createIncomeSourceService,
  recordTransactionService,
} from "@/services/financial-service";
import {
  applyDraftActionService,
  askCopilotService,
  deleteCopilotConversationService,
  getCopilotOverviewService,
  getIntelligentMonthlyReportService,
  getNotificationsCenterService,
  getReceiptItemsComparisonService,
  getWeeklySummaryService,
  markNotificationReadService,
  previewAdvancedImportService,
  rejectDraftActionService,
  saveReceiptItemsService,
  toggleCopilotMemoryService,
  updateAiQuotaConfigService,
  updateNotificationPreferencesService,
  validateBackupRestoreDryRunService,
} from "@/services/copilot-service";
import { buildPortableJsonBackup, serializeBackupBundleJson } from "@/engines/backup/portability";

describe("Gate C+ Parity, Data Protection & Copilot Integration (D06, D07, D12–D16, D19, D20)", () => {
  let isolatedDir = "";

  beforeAll(() => {
    isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "vita-cycle-d-int-"));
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
  });

  it("D13 — Bloqueia acesso de testes automatizados ao diretório real .vita-data (DATA_PROTECTION_ERROR)", () => {
    const realDataDir = path.resolve(process.cwd(), ".vita-data");
    expect(() =>
      assertSafeLocalDataPath(realDataDir, { VITEST: "true" }, process.cwd()),
    ).toThrow(PersistenceConfigurationError);

    try {
      assertSafeLocalDataPath(realDataDir, { VITA_TEST_MODE: "true" }, process.cwd());
      expect.unreachable("Deveria bloquear acesso ao diretório real .vita-data");
    } catch (err) {
      expect(err).toBeInstanceOf(PersistenceConfigurationError);
      expect((err as PersistenceConfigurationError).code).toBe("DATA_PROTECTION_ERROR");
    }
  });

  it("D12 — SupabaseFinancialRepository e runtime-mode jamais fazem fallback silencioso para LocalStore", async () => {
    const remoteRepo = new SupabaseFinancialRepository();
    await expect(remoteRepo.listAccounts("hh-1")).rejects.toThrow(RepositoryOperationError);

    expect(() =>
      assertLocalStoreAllowed({
        NEXT_PUBLIC_SUPABASE_URL: "https://projeto-pessoal.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_real_abc",
      }),
    ).toThrow(PersistenceConfigurationError);
  });

  it("D14 & D15 — Privacidade entre integrantes: Copilot e Notificações nunca vazam dados privados do parceiro", async () => {
    const { accountId: sharedAcc } = createAccountService({
      name: "Conta Família",
      accountKind: "checking",
      initialBalanceInput: "4000,00",
      visibility: "shared",
    });
    recordTransactionService({
      kind: "income",
      status: "posted",
      description: "Salário Família",
      amountInput: "6000,00",
      purchaseDate: "2026-12-01",
      accountId: sharedAcc,
      categoryId: "cat-salario",
      visibility: "shared",
    });

    const { memberId: partnerId } = addHouseholdMemberService({
      displayName: "Parceira",
      role: "partner",
    });
    expect(partnerId).toBeTruthy();
    const partnerUserId = loadLocalDataset().members.find((m) => m.id === partnerId)!.userId;

    const { accountId: partnerPrivateAcc } = createAccountService({
      name: "Reserva Secreta Parceira",
      accountKind: "reserve",
      initialBalanceInput: "9876,54",
      visibility: "private",
      sessionUserId: partnerUserId,
    });
    recordTransactionService({
      kind: "expense",
      status: "planned",
      description: "SegredoParticular9876",
      amountInput: "9876,54",
      purchaseDate: "2026-12-01",
      dueDate: "2026-12-04",
      accountId: partnerPrivateAcc,
      visibility: "private",
      sessionUserId: partnerUserId,
    });

    const ownerSharedReply = await askCopilotService({
      sessionUserId: LOCAL_OWNER_ID,
      scope: "shared",
      question: "Como estão nossas contas e saldo livre?",
      todayOverride: "2026-12-07",
    });
    expect(ownerSharedReply.reply.content).not.toContain("9.876,54");
    expect(ownerSharedReply.reply.content).not.toContain("SegredoParticular9876");

    const ownerSharedNotifs = getNotificationsCenterService({
      sessionUserId: LOCAL_OWNER_ID,
      scope: "shared",
      todayOverride: "2026-12-07",
    });
    expect(
      JSON.stringify(ownerSharedNotifs.items),
    ).not.toContain("SegredoParticular9876");

    const ownerPersonalNotifs = getNotificationsCenterService({
      sessionUserId: LOCAL_OWNER_ID,
      scope: "personal",
      todayOverride: "2026-12-07",
    });
    expect(
      JSON.stringify(ownerPersonalNotifs.items),
    ).not.toContain("SegredoParticular9876");
  });

  it("D06, D07, D19, D20 — Ciclo completo Copilot -> DraftAction -> Invalidação Stale -> Paridade LocalPersistenceRepository", async () => {
    const { accountId } = createAccountService({
      name: "Conta Principal",
      accountKind: "checking",
      initialBalanceInput: "5000,00",
      visibility: "shared",
    });
    createIncomeSourceService({
      name: "Salário Principal",
      classification: "fixed",
      predictability: "high",
      expectedDay: 5,
      defaultAmountInput: "5000,00",
      dataStatus: "confirmed",
      accountId,
      visibility: "shared",
    });
    recordTransactionService({
      kind: "income",
      status: "posted",
      description: "Salário",
      amountInput: "5000,00",
      purchaseDate: "2026-12-02",
      accountId,
      categoryId: "cat-salario",
      visibility: "shared",
    });

    // D06: pergunta gera proposta pendente sem alterar orçamento automaticamente
    const ask1 = await askCopilotService({
      sessionUserId: LOCAL_OWNER_ID,
      scope: "shared",
      question: "Monte um planejamento de orçamento para economizar",
      todayOverride: "2026-12-07",
    });
    expect(ask1.reply.draftAction).not.toBeNull();
    expect(ask1.reply.draftAction?.status).toBe("pending");
    expect(loadLocalDataset().budgets).toHaveLength(0);

    // Aplicação explícita efetiva o rascunho de orçamento e é idempotente
    const applied = applyDraftActionService({
      sessionUserId: LOCAL_OWNER_ID,
      draftId: ask1.reply.draftAction!.id,
      todayOverride: "2026-12-07",
    });
    expect(applied.ok).toBe(true);
    expect(applied.draft.status).toBe("applied");
    expect(loadLocalDataset().budgets.length).toBeGreaterThanOrEqual(1);

    const idempotent = applyDraftActionService({
      sessionUserId: LOCAL_OWNER_ID,
      draftId: ask1.reply.draftAction!.id,
      todayOverride: "2026-12-07",
    });
    expect(idempotent.alreadyApplied).toBe(true);

    // D07: segunda proposta torna-se stale se novo lançamento alterar saldo
    const ask2 = await askCopilotService({
      sessionUserId: LOCAL_OWNER_ID,
      scope: "shared",
      question: "Monte um novo plano para economizar em metas",
      todayOverride: "2026-12-07",
    });
    expect(ask2.reply.draftAction).not.toBeNull();

    recordTransactionService({
      kind: "expense",
      status: "posted",
      description: "Despesa imprevista",
      amountInput: "1500,00",
      purchaseDate: "2026-12-07",
      accountId,
      visibility: "shared",
    });

    expect(() =>
      applyDraftActionService({
        sessionUserId: LOCAL_OWNER_ID,
        draftId: ask2.reply.draftAction!.id,
        todayOverride: "2026-12-07",
      }),
    ).toThrow(/STALE_PROPOSAL/);

    // Rejeição de rascunho + memória de conversa + exclusão + cota + notificações + relatórios + dry-run backup
    const ask3 = await askCopilotService({
      sessionUserId: LOCAL_OWNER_ID,
      scope: "shared",
      question: "Planejar metas de economia",
      todayOverride: "2026-12-07",
    });
    if (ask3.reply.draftAction) {
      const rej = rejectDraftActionService({
        sessionUserId: LOCAL_OWNER_ID,
        draftId: ask3.reply.draftAction.id,
      });
      expect(rej.draft.status).toBe("rejected");
    }

    const mem = toggleCopilotMemoryService({
      sessionUserId: LOCAL_OWNER_ID,
      conversationId: ask3.conversation.id,
      memoryEnabled: false,
    });
    expect(mem.conversation.memoryEnabled).toBe(false);

    deleteCopilotConversationService({
      sessionUserId: LOCAL_OWNER_ID,
      conversationId: ask3.conversation.id,
    });

    const quota = updateAiQuotaConfigService({
      sessionUserId: LOCAL_OWNER_ID,
      monthlyCallLimit: 60,
      familyConsentGranted: false,
    });
    expect(quota.monthlyCallLimit).toBe(60);

    const overview = getCopilotOverviewService({ sessionUserId: LOCAL_OWNER_ID, scope: "shared" });
    expect(overview.activeProviderId).toBe("vita-deterministic-local");

    markNotificationReadService({ sessionUserId: LOCAL_OWNER_ID, dedupKey: "k1" });
    const prefs = updateNotificationPreferencesService({
      sessionUserId: LOCAL_OWNER_ID,
      hideAmountsOnLockScreen: false,
    });
    expect(prefs.hideAmountsOnLockScreen).toBe(false);

    const weekly = getWeeklySummaryService({ sessionUserId: LOCAL_OWNER_ID, todayOverride: "2026-12-07" });
    expect(weekly.weekEnd).toBe("2026-12-07");

    const monthly = getIntelligentMonthlyReportService({
      sessionUserId: LOCAL_OWNER_ID,
      todayOverride: "2026-12-07",
    });
    expect(monthly.cycleMonth).toBe(12);

    const advPrev = previewAdvancedImportService({
      sessionUserId: LOCAL_OWNER_ID,
      format: "ofx",
      fileName: "a.ofx",
      rawBytes: Uint8Array.from(
        Buffer.from("<OFX><STMTTRN><DTPOSTED>20261205<TRNAMT>-50.00<FITID>1<NAME>Padaria</STMTTRN></OFX>"),
      ),
      accountId,
    });
    expect(advPrev.safe).toBe(true);

    const savedRcpt = saveReceiptItemsService({
      sessionUserId: LOCAL_OWNER_ID,
      merchantName: "Mercado Bom",
      purchaseDate: "2026-12-06",
      rawText: "Cafe;500;g;19,90",
    });
    expect(savedRcpt.insertedCount).toBe(1);
    const cmpRcpt = getReceiptItemsComparisonService({ sessionUserId: LOCAL_OWNER_ID, query: "Cafe" });
    expect(cmpRcpt.items).toHaveLength(1);

    const ds = loadLocalDataset();
    const bundle = buildPortableJsonBackup({
      dataset: ds,
      ctx: { householdId: ds.householdId, userId: LOCAL_OWNER_ID, role: "owner", aiConsentEnabled: false },
    });
    const dryRun = validateBackupRestoreDryRunService({
      sessionUserId: LOCAL_OWNER_ID,
      backupJson: serializeBackupBundleJson(bundle),
    });
    expect(dryRun.valid).toBe(true);

    // Gate C+ LocalPersistenceRepository
    const repo = new LocalPersistenceRepository();
    const accounts = await repo.listAccounts(ds.householdId);
    expect(accounts.length).toBeGreaterThanOrEqual(1);
    const jeId = await repo.postJournalEntry({
      householdId: ds.householdId,
      entryDate: "2026-12-07",
      description: "Teste parity",
      eventType: "adjustment",
      postings: [
        { ledgerAccountId: "la-a", amountCents: 100n },
        { ledgerAccountId: "la-b", amountCents: -100n },
      ],
    });
    expect(jeId).toContain("je-");
    await expect(
      repo.postJournalEntry({
        householdId: ds.householdId,
        entryDate: "2026-12-07",
        description: "Desbalanceado",
        eventType: "adjustment",
        postings: [
          { ledgerAccountId: "la-a", amountCents: 100n },
          { ledgerAccountId: "la-b", amountCents: -50n },
        ],
      }),
    ).rejects.toThrow(/LEDGER_IMBALANCE/);
  });
});
