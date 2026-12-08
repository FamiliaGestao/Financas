import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildPortableJsonBackup, executeDisposableBackupRestore, serializeBackupBundleJson } from "@/engines/backup/portability";
import { computeLedgerBalances } from "@/engines/fce/ledger";
import { LOCAL_OWNER_ID, loadLocalDataset, resetLocalDataset } from "@/repositories/local-store";
import { resolveDatasetSecurityContext } from "@/services/financial-service";
import {
  addHouseholdMemberService,
  createAccountService,
  createCreditCardService,
  getSerializedDashboard,
  recordTransactionService,
  reverseTransactionService,
  updateHouseholdMemberRoleService,
  payCardStatementService,
} from "@/services/financial-service";
import {
  allocateReserveToGoalService,
  closeMonthlyCycleService,
  createAssetService,
  createDebtService,
  createGoalService,
  createOrUpdateBudgetService,
  createReserveService,
  getPlanningOverview,
  payDebtService,
} from "@/services/planning-service";
import { getSerializedIntelligenceOverview } from "@/services/intelligence-service";
import {
  askCopilotService,
  getIntelligentMonthlyReportService,
  getWeeklySummaryService,
} from "@/services/copilot-service";

describe("VITA Finance V1.0 — Release Integrity, Disposable Restore & Latency Gate", () => {
  let isolatedDir = "";

  beforeAll(() => {
    isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "vita-release-v1-test-"));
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

  it("executes the full 16-step family financial journey and keeps double-entry + balance consistency", async () => {
    const t0 = performance.now();

    // 1. Criar conta corrente com saldo inicial
    const { accountId } = createAccountService({
      name: "Conta Família Principal",
      accountKind: "checking",
      initialBalanceInput: "10000,00",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 2. Registrar receita
    recordTransactionService({
      kind: "income",
      description: "Salário Titular",
      amountInput: "8000,00",
      purchaseDate: "2026-12-01",
      paymentMethod: "transfer",
      accountId,
      categoryId: "cat-salario",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 3. Registrar despesa
    const { transactionId: expenseTxId } = recordTransactionService({
      kind: "expense",
      description: "Supermercado da Semana",
      amountInput: "650,00",
      purchaseDate: "2026-12-03",
      paymentMethod: "debit",
      accountId,
      categoryId: "cat-supermercado",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 4. Criar cartão de crédito
    const { cardId } = createCreditCardService({
      name: "Cartão Família Gold",
      last4: "4242",
      limitInput: "12000,00",
      closingDay: 10,
      dueDay: 17,
      defaultPaymentAccountId: accountId,
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 5. Compra parcelada em 3x no cartão
    recordTransactionService({
      kind: "card_purchase",
      description: "Geladeira Eco",
      amountInput: "3000,00",
      purchaseDate: "2026-12-04",
      paymentMethod: "credit_card",
      creditCardId: cardId,
      categoryId: "cat-manutencao",
      installmentCount: 3,
      sessionUserId: LOCAL_OWNER_ID,
    });

    const firstStatement = loadLocalDataset().statements.find((s) => s.creditCardId === cardId);
    expect(firstStatement).toBeDefined();

    // 6. Pagar parcela atual da fatura
    payCardStatementService({
      statementId: firstStatement!.id,
      accountId,
      amountInput: "1000,00",
      paymentDate: "2026-12-17",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 7. Estornar despesa de teste (imutabilidade + contra-lançamento)
    reverseTransactionService({
      transactionId: expenseTxId,
      reason: "Lançamento duplicado durante conferência",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 8. Criar e aprovar orçamento mensal
    createOrUpdateBudgetService({
      name: "Orçamento Dezembro",
      periodType: "monthly",
      periodYear: 2026,
      periodMonth: 12,
      plannedIncomeInput: "8000,00",
      safetyMarginInput: "800,00",
      approveImmediately: true,
      envelopes: [
        {
          categoryId: "cat-supermercado",
          envelopeName: "Supermercado",
          plannedInput: "1500,00",
          isContinuous: true,
        },
        {
          categoryId: "cat-moradia",
          envelopeName: "Moradia",
          plannedInput: "2500,00",
          isContinuous: true,
        },
      ],
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 9. Criar reserva e meta, e alocar reserva à meta
    const { id: reserveId } = createReserveService({
      name: "Reserva Emergência",
      balanceInput: "5000,00",
      accountId,
      sessionUserId: LOCAL_OWNER_ID,
    });
    const { id: goalId } = createGoalService({
      name: "Viagem em Família",
      targetInput: "4000,00",
      plannedMonthlyInput: "500,00",
      priority: 1,
      sessionUserId: LOCAL_OWNER_ID,
    });
    allocateReserveToGoalService({
      reserveId,
      goalId,
      amountInput: "1500,00",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 10. Criar e amortizar dívida
    const { id: debtId } = createDebtService({
      creditor: "Banco Sul",
      debtType: "loan",
      originalAmountInput: "2000,00",
      currentBalanceInput: "2000,00",
      monthlyInterestPercent: 1.5,
      totalInstallments: 4,
      remainingInstallments: 4,
      sessionUserId: LOCAL_OWNER_ID,
    });
    payDebtService({
      debtId,
      accountId,
      principalInput: "500,00",
      interestAndFeesInput: "30,00",
      paymentDate: "2026-12-06",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 11. Registrar patrimônio
    createAssetService({
      name: "Veículo Familiar",
      assetType: "vehicle",
      valuationInput: "65000,00",
      valuationDate: "2026-12-01",
      valuationSource: "Tabela FIPE",
      valuationMethod: "fipe",
      isEstimated: false,
      monthlyMaintenanceInput: "250,00",
      sessionUserId: LOCAL_OWNER_ID,
    });

    // 12. Gerenciar membros e RBAC (adicionar + rebaixar + guardar titular/auto-revogação)
    const { memberId } = addHouseholdMemberService({
      displayName: "Parceiro Familiar",
      role: "partner",
      sessionUserId: LOCAL_OWNER_ID,
    });
    const roleUpdated = updateHouseholdMemberRoleService({
      memberId,
      role: "viewer",
      status: "active",
      sessionUserId: LOCAL_OWNER_ID,
    });
    expect(roleUpdated.role).toBe("viewer");
    const ownerMember = loadLocalDataset().members.find((m) => m.role === "owner")!;
    expect(() =>
      updateHouseholdMemberRoleService({
        memberId: ownerMember.id,
        role: "viewer",
        status: "revoked",
        sessionUserId: LOCAL_OWNER_ID,
      }),
    ).toThrow(/AUTH_FORBIDDEN/);

    // 13. Fechamento mensal
    const closure = closeMonthlyCycleService({
      cycleYear: 2026,
      cycleMonth: 12,
      sessionUserId: LOCAL_OWNER_ID,
    });
    expect(closure.closureId).toBeTruthy();

    // 14. Inteligência financeira (FIE + DQ + FHS + SIE + RE)
    const intelStart = performance.now();
    const intel = getSerializedIntelligenceOverview({
      scope: "shared",
      sessionUserId: LOCAL_OWNER_ID,
      todayOverride: "2026-12-07",
      forceRecompute: true,
    });
    const intelMs = performance.now() - intelStart;
    expect(intel.dataQuality).toBeDefined();
    expect(intel.fhs).toBeDefined();

    // 15. Copiloto + Relatórios semanais/mensais
    const copilotRes = await askCopilotService({
      scope: "shared",
      question: "Qual o meu saldo livre seguro neste mês?",
      todayOverride: "2026-12-07",
      sessionUserId: LOCAL_OWNER_ID,
    });
    expect(copilotRes.reply.content.length).toBeGreaterThan(10);

    const weekly = getWeeklySummaryService({
      scope: "shared",
      todayOverride: "2026-12-07",
      sessionUserId: LOCAL_OWNER_ID,
    });
    const monthly = getIntelligentMonthlyReportService({
      scope: "shared",
      todayOverride: "2026-12-07",
      sessionUserId: LOCAL_OWNER_ID,
    });
    expect(weekly.safeToSpendMonthlyCents).toBeTruthy();
    expect(BigInt(monthly.netWorthCents)).toBeGreaterThan(0n);

    // 16. Verificação contábil global (soma zero em partidas dobradas) + saldo esperado da conta
    // Saldo esperado: 10000 (inicial) + 8000 (salário) - 650 (compra) + 650 (estorno) - 1000 (fatura) - 530 (dívida+juros) = 16470,00 BRL
    const finalDataset = loadLocalDataset();
    const ledgerCheck = computeLedgerBalances(finalDataset.ledgerAccounts, finalDataset.journalEntries);
    expect(ledgerCheck.data.netLedgerCheckCents).toBe(0n);

    const dashStart = performance.now();
    const dashFinal = getSerializedDashboard("2026-12-07", LOCAL_OWNER_ID);
    const dashMs = performance.now() - dashStart;
    expect(dashFinal.accounts.length).toBeGreaterThanOrEqual(1);

    const planningEnd = getPlanningOverview({ sessionUserId: LOCAL_OWNER_ID });
    const mainAcc = planningEnd.accounts.find((a) => a.id === accountId);
    expect(mainAcc?.calculatedBalanceCents).toBe("1647000");

    const totalMs = performance.now() - t0;
    expect(dashMs).toBeLessThan(1000);
    expect(intelMs).toBeLessThan(2000);
    expect(totalMs).toBeLessThan(5000);
  });

  it("verifies real disposable backup restore integrity and catches tampering or orphan references", () => {
    const { accountId } = createAccountService({
      name: "Conta Backup",
      accountKind: "checking",
      initialBalanceInput: "2500,00",
      sessionUserId: LOCAL_OWNER_ID,
    });
    recordTransactionService({
      kind: "expense",
      description: "Mercado Backup",
      amountInput: "150,00",
      purchaseDate: "2026-12-05",
      paymentMethod: "debit",
      accountId,
      categoryId: "cat-supermercado",
      sessionUserId: LOCAL_OWNER_ID,
    });

    const dataset = loadLocalDataset();
    const ctx = resolveDatasetSecurityContext(dataset, LOCAL_OWNER_ID);
    const bundle = buildPortableJsonBackup({ dataset, ctx, nowIso: "2026-12-07T12:00:00.000Z" });
    const json = serializeBackupBundleJson(bundle);

    const okReport = executeDisposableBackupRestore(json);
    expect(okReport.valid).toBe(true);
    expect(okReport.checksumMatch).toBe(true);
    expect(okReport.ledgerBalanced).toBe(true);
    expect(okReport.referentialIntegrityOk).toBe(true);
    expect(okReport.netLedgerCheckCents).toBe("0");
    expect(okReport.counts.accounts).toBe(1);
    expect(okReport.counts.transactions).toBe(2);

    // Invalid JSON / corrupted file
    const invalidJsonReport = executeDisposableBackupRestore("{broken-json");
    expect(invalidJsonReport.valid).toBe(false);
    expect(invalidJsonReport.referentialIntegrityOk).toBe(false);

    // Tampered checksum
    const tamperedBundle = { ...bundle, householdName: "Alterado", checksumSha256: "0".repeat(64) };
    const tamperedReport = executeDisposableBackupRestore(serializeBackupBundleJson(tamperedBundle));
    expect(tamperedReport.valid).toBe(false);
    expect(tamperedReport.checksumMatch).toBe(false);

    // Valid checksum on bundle containing orphan transaction references
    const orphanDataset = {
      ...dataset,
      accounts: [],
      creditCards: [],
      categories: [dataset.categories[0]!],
      transactions: [
        {
          ...dataset.transactions[0]!,
          creditCardId: "cc-missing",
          categoryId: "cat-missing",
        },
      ],
    };
    const orphanBundle = buildPortableJsonBackup({
      dataset: orphanDataset,
      ctx,
      nowIso: "2026-12-07T12:00:00.000Z",
    });
    const orphanReport = executeDisposableBackupRestore(serializeBackupBundleJson(orphanBundle));
    expect(orphanReport.valid).toBe(false);
    expect(orphanReport.referentialIntegrityOk).toBe(false);
    expect(orphanReport.errors.some((e) => e.includes("BACKUP_REF_ERROR"))).toBe(true);
  });
});
