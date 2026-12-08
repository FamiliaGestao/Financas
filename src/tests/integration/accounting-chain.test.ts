import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { LOCAL_OWNER_ID, resetLocalDataset } from "@/repositories/local-store";
import { PersistenceConfigurationError, resolvePersistenceMode } from "@/repositories/runtime-mode";
import {
  addHouseholdMemberService,
  createAccountService,
  updateAccountService,
  getSerializedDashboard,
  recordTransactionService,
  reverseTransactionService,
} from "@/services/financial-service";
import {
  allocateReserveToGoalService,
  confirmCsvImportService,
  createGoalService,
  createOrUpdateBudgetService,
  createReserveService,
  getPlanningOverview,
} from "@/services/planning-service";

describe("Cycle A Audit & End-to-End Accounting Integration Chain", () => {
  let isolatedDir = "";

  beforeAll(() => {
    isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "vita-chain-test-"));
    process.env.VITA_DATA_DIR = isolatedDir;
  });

  afterAll(() => {
    delete process.env.VITA_DATA_DIR;
    if (isolatedDir && fs.existsSync(isolatedDir)) {
      fs.rmSync(isolatedDir, { recursive: true, force: true });
    }
  });

  afterEach(() => {
    resetLocalDataset();
  });

  it("renames, archives and restores accounts without replacing their identity", () => {
    resetLocalDataset();
    const { accountId } = createAccountService({ name: "Conta antiga", accountKind: "checking", sessionUserId: LOCAL_OWNER_ID });
    updateAccountService({ accountId, name: "Conta renomeada", sessionUserId: LOCAL_OWNER_ID });
    updateAccountService({ accountId, isArchived: true, sessionUserId: LOCAL_OWNER_ID });
    const archived = getSerializedDashboard(undefined, LOCAL_OWNER_ID);
    expect(archived.accounts.some((a) => a.id === accountId)).toBe(false);
    expect(archived.archivedAccounts?.find((a) => a.id === accountId)?.name).toBe("Conta renomeada");
    updateAccountService({ accountId, isArchived: false, sessionUserId: LOCAL_OWNER_ID });
    expect(getSerializedDashboard(undefined, LOCAL_OWNER_ID).accounts.find((a) => a.id === accountId)?.name).toBe("Conta renomeada");
    const funded = createAccountService({ name: "Com saldo", accountKind: "checking", initialBalanceInput: "100,00", sessionUserId: LOCAL_OWNER_ID });
    expect(() => updateAccountService({ accountId: funded.accountId, isArchived: true, sessionUserId: LOCAL_OWNER_ID })).toThrow("Zere o saldo");
  });

  it("blocks silent fallback to LocalStore in remote/Vercel/production runtimes without Supabase config", () => {
    expect(() =>
      resolvePersistenceMode({
        VERCEL: "1",
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      }),
    ).toThrow(PersistenceConfigurationError);

    expect(() =>
      resolvePersistenceMode({
        VITA_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: "https://seu-projeto.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_placeholder",
      }),
    ).toThrow(PersistenceConfigurationError);

    expect(
      resolvePersistenceMode({
        NEXT_PUBLIC_SUPABASE_URL: "https://customproj.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_real_key_123",
      }),
    ).toBe("supabase");

    expect(resolvePersistenceMode({})).toBe("local");
  });

  it("executes full accounting chain: Service -> Ledger -> Budget -> SafeToSpend v2 -> Reversal -> Private Isolation", () => {
    resetLocalDataset();
    const { accountId } = createAccountService({
      name: "Conta Principal",
      accountKind: "checking",
      initialBalanceInput: "5000,00",
      visibility: "shared",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // Adiciona Partner e Viewer
    addHouseholdMemberService({
      displayName: "Parceira",
      role: "partner",
      sessionUserId: LOCAL_OWNER_ID,
    });
    const { memberId: _v } = addHouseholdMemberService({
      displayName: "Observador",
      role: "viewer",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // Owner cria conta privada (não pode aparecer para Partner!)
    createAccountService({
      name: "Conta Privada Titular",
      accountKind: "wallet",
      initialBalanceInput: "9999,00",
      visibility: "private",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // Despesa e estorno com integridade do ledger = 0
    const { transactionId } = recordTransactionService({
      kind: "expense",
      status: "posted",
      description: "Compra teste",
      amountInput: "200,00",
      purchaseDate: new Date().toISOString().slice(0, 10),
      accountId,
      categoryId: "cat-supermercado",
      sessionUserId: LOCAL_OWNER_ID,
    });
    reverseTransactionService({
      transactionId,
      reason: "Devolução loja",
      sessionUserId: LOCAL_OWNER_ID,
    });

    const dashOwner = getSerializedDashboard(undefined, LOCAL_OWNER_ID);
    expect(dashOwner.ledgerIntegrityCheckCents).toBe("0");
    // Owner vê suas duas contas: 5000 + 9999 = 14999
    expect(dashOwner.accounts).toHaveLength(2);
    expect(dashOwner.safeToSpend.consolidatedLiquidBalanceCents).toBe("1499900");

    // Partner vê apenas a conta compartilhada de 5000 (privacidade garantida!)
    const partner = dashOwner.members.find((m) => m.role === "partner")!;
    const dashPartner = getSerializedDashboard(undefined, partner.userId);
    expect(dashPartner.accounts).toHaveLength(1);
    expect(dashPartner.safeToSpend.consolidatedLiquidBalanceCents).toBe("500000");

    // Viewer não pode gravar
    const viewer = dashOwner.members.find((m) => m.role === "viewer")!;
    expect(() =>
      recordTransactionService({
        kind: "expense",
        description: "Tentativa viewer",
        amountInput: "10,00",
        purchaseDate: new Date().toISOString().slice(0, 10),
        accountId,
        sessionUserId: viewer.userId,
      }),
    ).toThrow(/AUTH_FORBIDDEN/);

    // Sessão nula é rejeitada
    expect(() => getSerializedDashboard(undefined, null)).toThrow(/AUTH_UNAUTHENTICATED/);

    // Orçamento aprovado limita SafeToSpend v2
    const today = new Date().toISOString().slice(0, 10);
    const [y, m] = today.split("-").map(Number);
    createOrUpdateBudgetService({
      name: "Orçamento Teste",
      periodType: "monthly",
      periodYear: y!,
      periodMonth: m!,
      plannedIncomeInput: "8000,00",
      safetyMarginInput: "0,00",
      approveImmediately: true,
      envelopes: [
        {
          categoryId: "cat-supermercado",
          envelopeName: "Supermercado",
          plannedInput: "1000,00",
        },
      ],
      sessionUserId: LOCAL_OWNER_ID,
    });

    const afterBudget = getSerializedDashboard(today, partner.userId);
    expect(afterBudget.safeToSpend.status).toBe("regular");
    expect(afterBudget.safeToSpend.untilEndOfMonth.safeToSpendCents).toBe("100000");

    // Reserva e Meta sem dupla alocação
    const { id: resId } = createReserveService({
      name: "Reserva",
      balanceInput: "1000,00",
      sessionUserId: LOCAL_OWNER_ID,
    });
    const { id: g1 } = createGoalService({
      name: "Meta 1",
      targetInput: "2000,00",
      sessionUserId: LOCAL_OWNER_ID,
    });
    const { id: g2 } = createGoalService({
      name: "Meta 2",
      targetInput: "2000,00",
      sessionUserId: LOCAL_OWNER_ID,
    });
    allocateReserveToGoalService({
      reserveId: resId,
      goalId: g1,
      amountInput: "700,00",
      sessionUserId: LOCAL_OWNER_ID,
    });
    expect(() =>
      allocateReserveToGoalService({
        reserveId: resId,
        goalId: g2,
        amountInput: "500,00",
        sessionUserId: LOCAL_OWNER_ID,
      }),
    ).toThrow(/possui apenas 30000 centavos livres/);

    // Importação CSV idempotente
    const csv = "Data;Descrição;Valor\n05/12/2026;Padaria Nova;-45,00";
    const imp1 = confirmCsvImportService({
      fileName: "ext.csv",
      csvContent: csv,
      accountId,
      sessionUserId: LOCAL_OWNER_ID,
    });
    const imp2 = confirmCsvImportService({
      fileName: "ext.csv",
      csvContent: csv,
      accountId,
      sessionUserId: LOCAL_OWNER_ID,
    });
    expect(imp1.importedRows).toBe(1);
    expect(imp2.deduplicatedBatch).toBe(true);

    const overview = getPlanningOverview({ sessionUserId: LOCAL_OWNER_ID });
    expect(overview.goals.reserves[0]?.availableCents).toBe("30000");
  });
});
