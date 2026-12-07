import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LOCAL_OWNER_ID, LOCAL_PARTNER_ID, resetLocalDataset } from "@/repositories/local-store";
import {
  assertLocalDevAuthAllowed,
  isLocalDevAuthAllowed,
  PersistenceConfigurationError,
} from "@/repositories/runtime-mode";
import {
  addHouseholdMemberService,
  createAccountService,
  createIncomeSourceService,
  recordTransactionService,
} from "@/services/financial-service";
import {
  getSerializedIntelligenceOverview,
  saveFinancialPreferenceService,
  saveMerchantCategoryCorrectionService,
} from "@/services/intelligence-service";

describe("Cycle C Integration, Privacy, Idempotency & Auth Hardening (C12, C17, C19, C20)", () => {
  let isolatedDir = "";

  beforeAll(() => {
    isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "vita-intel-test-"));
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

  it("bloqueia impersonação/troca simulada de integrantes em ambiente remoto ou de produção", () => {
    expect(isLocalDevAuthAllowed({ VERCEL: "1" })).toBe(false);
    expect(isLocalDevAuthAllowed({ VITA_ENV: "production" })).toBe(false);
    expect(isLocalDevAuthAllowed({ VITA_DISABLE_LOCAL_DEV_AUTH: "true" })).toBe(false);
    expect(
      isLocalDevAuthAllowed({
        NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_real_123",
      }),
    ).toBe(false);

    expect(() => assertLocalDevAuthAllowed({ VITA_ENV: "production" })).toThrow(
      PersistenceConfigurationError,
    );
  });

  it("C12 & C20 — Memória financeira e transações privadas nunca vazam direta nem indiretamente no espaço compartilhado", () => {
    const { accountId: sharedAcc } = createAccountService({
      name: "Conta Família",
      accountKind: "checking",
      initialBalanceInput: "5000,00",
      visibility: "shared",
      sessionUserId: LOCAL_OWNER_ID,
    });
    createIncomeSourceService({
      name: "Salário Família",
      classification: "fixed",
      predictability: "high",
      expectedDay: 5,
      defaultAmountInput: "6000,00",
      dataStatus: "confirmed",
      accountId: sharedAcc,
      visibility: "shared",
      sessionUserId: LOCAL_OWNER_ID,
    });
    addHouseholdMemberService({
      displayName: "Parceiro",
      role: "partner",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // Conta e despesas PRIVADAS elevadas pertencentes ao Titular
    const { accountId: privAcc } = createAccountService({
      name: "Conta Pessoal Titular",
      accountKind: "checking",
      initialBalanceInput: "2000,00",
      visibility: "private",
      sessionUserId: LOCAL_OWNER_ID,
    });
    for (let i = 1; i <= 5; i += 1) {
      recordTransactionService({
        kind: "expense",
        status: "posted",
        description: `Despesa Sigilosa ${i}`,
        amountInput: "1500,00",
        purchaseDate: `2026-10-${String(i * 2).padStart(2, "0")}`,
        accountId: privAcc,
        categoryId: "cat-delivery",
        visibility: "private",
        sessionUserId: LOCAL_OWNER_ID,
      });
    }

    saveFinancialPreferenceService({
      preferenceKey: "segredo_pessoal_titular",
      preferenceValue: "Economizar R$ 1.234 pessoal",
      visibility: "private",
      sessionUserId: LOCAL_OWNER_ID,
    });
    saveMerchantCategoryCorrectionService({
      description: "Despesa Sigilosa",
      categoryId: "cat-assinaturas",
      visibility: "private",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // Visão compartilhada vista pelo Partner NÃO contém nada do gasto privado (C20)
    const partnerShared = getSerializedIntelligenceOverview({
      scope: "shared",
      sessionUserId: LOCAL_PARTNER_ID,
      todayOverride: "2026-11-30",
    });
    const sharedJson = JSON.stringify(partnerShared);
    expect(sharedJson).not.toContain("Despesa Sigilosa");
    expect(sharedJson).not.toContain("segredo_pessoal_titular");
    expect(sharedJson).not.toContain("150000");

    // Espaço pessoal do Partner NÃO enxerga o espaço pessoal do Titular (C12)
    const partnerPersonal = getSerializedIntelligenceOverview({
      scope: "personal",
      sessionUserId: LOCAL_PARTNER_ID,
      todayOverride: "2026-11-30",
    });
    expect(partnerPersonal.dataQuality.observationCount).toBe(0);
    expect(partnerPersonal.memory.preferences).toHaveLength(0);
    expect(partnerPersonal.memory.learnedMappings).toHaveLength(0);

    // Espaço pessoal do Titular enxerga normalmente suas próprias informações
    const ownerPersonal = getSerializedIntelligenceOverview({
      scope: "personal",
      sessionUserId: LOCAL_OWNER_ID,
      todayOverride: "2026-11-30",
    });
    expect(ownerPersonal.dataQuality.observationCount).toBe(5);
    expect(ownerPersonal.memory.preferences.some((p) => p.preferenceKey === "segredo_pessoal_titular")).toBe(true);
  });

  it("C17 & C19 — Reprocessamento idempotente em dupla execução sem duplicar registros e sem IA externa", () => {
    const { accountId } = createAccountService({
      name: "Conta Principal",
      accountKind: "checking",
      initialBalanceInput: "4000,00",
    });
    for (let m = 7; m <= 10; m += 1) {
      recordTransactionService({
        kind: "expense",
        status: "posted",
        description: "Streaming Mensal",
        amountInput: "49,90",
        purchaseDate: `2026-${String(m).padStart(2, "0")}-10`,
        accountId,
        categoryId: "cat-assinaturas",
      });
    }

    const first = getSerializedIntelligenceOverview({
      scope: "shared",
      sessionUserId: LOCAL_OWNER_ID,
      todayOverride: "2026-11-30",
      forceRecompute: true,
    });
    const second = getSerializedIntelligenceOverview({
      scope: "shared",
      sessionUserId: LOCAL_OWNER_ID,
      todayOverride: "2026-11-30",
      forceRecompute: true,
    });

    expect(second.recommendations.length).toBe(first.recommendations.length);
    expect(second.savings.opportunities.length).toBe(first.savings.opportunities.length);
    expect(second.patterns.detectedRecurrences.length).toBe(first.patterns.detectedRecurrences.length);
    // Consentimento permanece desligado por padrão — inteligência opera 100% offline/determinística (C19)
    expect(second.aiConsentEnabled).toBe(false);
    expect(second.copilotPrep.consentGranted).toBe(false);
  });
});
