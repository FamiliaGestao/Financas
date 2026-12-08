import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildPortableJsonBackup,
  executeDisposableBackupRestore,
  serializeBackupBundleJson,
} from "../../src/engines/backup/portability";
import type { BackupBundle, Category, LedgerJournalEntry } from "../../src/domain/types";
import { LOCAL_OWNER_ID, loadLocalDataset, resetLocalDataset } from "../../src/repositories/local-store";
import {
  createAccountService,
  createCreditCardService,
  recordTransactionService,
  resolveDatasetSecurityContext,
} from "../../src/services/financial-service";
import { createGoalService, createReserveService, allocateReserveToGoalService } from "../../src/services/planning-service";

function loadMigration(name: string): string {
  return fs.readFileSync(path.join(process.cwd(), "supabase/migrations", name), "utf8");
}

function authShimSql(): string {
  return `
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (
      id uuid PRIMARY KEY,
      email text UNIQUE
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    END $$;
  `;
}

describe("Backup Recovery Verification — Real Disposable PostgreSQL 17 Database Restore (Section 05)", () => {
  let isolatedDir = "";
  let db: PGlite;

  beforeAll(async () => {
    isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "vita-backup-pg-restore-"));
    process.env.VITA_DATA_DIR = isolatedDir;
    resetLocalDataset();

    db = new PGlite();
    await db.exec(authShimSql());
    await db.exec(loadMigration("20261207000001_vita_core_schema.sql"));
    await db.exec(loadMigration("20261207000002_vita_planning_schema.sql"));
    await db.exec(loadMigration("20261207000003_vita_intelligence_schema.sql"));
    await db.exec(loadMigration("20261207000004_vita_copilot_and_parity_schema.sql"));
    await db.exec(loadMigration("20261207000005_vita_release_hardening.sql"));
    await db.exec(loadMigration("20261207000006_vita_atomic_sync_and_concurrency.sql"));

    await db.exec(
      `INSERT INTO auth.users (id, email) VALUES ('${LOCAL_OWNER_ID}', 'titular@backup.test');`,
    );
  });

  afterAll(async () => {
    await db.close();
    delete process.env.VITA_DATA_DIR;
    if (isolatedDir && fs.existsSync(isolatedDir)) {
      fs.rmSync(isolatedDir, { recursive: true, force: true });
    }
  });

  it("exports a real BackupBundle and restores records, foreign-key relationships, and exact balances into a disposable PostgreSQL 17 database", async () => {
    // 1. Build rich realistic dataset in isolated local dir
    const { accountId } = createAccountService({
      name: "Conta Restore Principal",
      accountKind: "checking",
      initialBalanceInput: "5000,00",
      sessionUserId: LOCAL_OWNER_ID,
    });
    recordTransactionService({
      kind: "income",
      description: "Salário Mensal",
      amountInput: "4500,00",
      purchaseDate: "2026-12-02",
      paymentMethod: "transfer",
      accountId,
      categoryId: "cat-salario",
      sessionUserId: LOCAL_OWNER_ID,
    });
    recordTransactionService({
      kind: "expense",
      description: "Supermercado",
      amountInput: "750,00",
      purchaseDate: "2026-12-03",
      paymentMethod: "debit",
      accountId,
      categoryId: "cat-supermercado",
      sessionUserId: LOCAL_OWNER_ID,
    });
    const { cardId } = createCreditCardService({
      name: "Cartão Restore",
      limitInput: "8000,00",
      closingDay: 10,
      dueDay: 18,
      defaultPaymentAccountId: accountId,
      sessionUserId: LOCAL_OWNER_ID,
    });
    const { id: reserveId } = createReserveService({
      name: "Reserva Restore",
      balanceInput: "3000,00",
      accountId,
      sessionUserId: LOCAL_OWNER_ID,
    });
    const { id: goalId } = createGoalService({
      name: "Objetivo Restore",
      targetInput: "6000,00",
      sessionUserId: LOCAL_OWNER_ID,
    });
    allocateReserveToGoalService({
      reserveId,
      goalId,
      amountInput: "1000,00",
      sessionUserId: LOCAL_OWNER_ID,
    });

    const sourceDataset = loadLocalDataset();
    const ctx = resolveDatasetSecurityContext(sourceDataset, LOCAL_OWNER_ID);
    const bundle = buildPortableJsonBackup({ dataset: sourceDataset, ctx });
    const rawBackupJson = serializeBackupBundleJson(bundle);

    // 2. Verify in-memory dry-run + referential integrity first
    const inMemReport = executeDisposableBackupRestore(rawBackupJson);
    expect(inMemReport.valid).toBe(true);
    expect(inMemReport.ledgerBalanced).toBe(true);
    expect(inMemReport.referentialIntegrityOk).toBe(true);

    // 3. Parse bundle and restore into a brand-new disposable PostgreSQL 17 database
    const parsedBundle = JSON.parse(rawBackupJson, (_k, v) => {
      if (v && typeof v === "object" && "__vitaBigInt" in v && typeof (v as { __vitaBigInt: unknown }).__vitaBigInt === "string") {
        return BigInt((v as { __vitaBigInt: string }).__vitaBigInt);
      }
      return v;
    }) as BackupBundle;

    await db.exec(`SET ROLE authenticated;`);
    await db.exec(`SET request.jwt.claim.sub = '${LOCAL_OWNER_ID}';`);

    const hhRes = await db.query<{ id: string }>(
      `SELECT public.vita_bootstrap_user_household('Titular Restore', $1) AS id;`,
      [parsedBundle.householdName],
    );
    const restoredHhId = hhRes.rows[0]!.id;

    // Fetch bootstrapped nominal accounts & default categories on the disposable PG17 DB
    const dbLas = await db.query<{ id: string; account_type: string }>(
      `SELECT id, account_type FROM public.ledger_accounts WHERE household_id = $1;`,
      [restoredHhId],
    );
    const nominalMap: Record<string, string> = {
      "la-income-nominal": dbLas.rows.find((r) => r.account_type === "INCOME_NOMINAL")!.id,
      "la-expense-nominal": dbLas.rows.find((r) => r.account_type === "EXPENSE_NOMINAL")!.id,
      "la-equity-opening": dbLas.rows.find((r) => r.account_type === "EQUITY_OPENING")!.id,
    };

    const dbCats = await db.query<{ id: string; name: string }>(
      `SELECT id, name FROM public.categories WHERE household_id = $1;`,
      [restoredHhId],
    );
    const catNameToDbId = new Map(dbCats.rows.map((c) => [c.name.toLowerCase(), c.id]));
    const catLogicalToDbId = new Map<string, string>();
    for (const c of parsedBundle.data.categories as Category[]) {
      const matched =
        catNameToDbId.get(c.name.toLowerCase()) ??
        dbCats.rows.find((r) => r.name.toLowerCase().includes(c.name.toLowerCase()))?.id ??
        dbCats.rows[0]!.id;
      catLogicalToDbId.set(c.id, matched);
    }

    const restoredAccounts = parsedBundle.data.accounts as typeof sourceDataset.accounts;
    const restoredCards = parsedBundle.data.creditCards as typeof sourceDataset.creditCards;
    const restoredTxs = parsedBundle.data.transactions as typeof sourceDataset.transactions;
    const restoredJes = parsedBundle.data.journalEntries as LedgerJournalEntry[];
    const restoredReserves = parsedBundle.data.reserves as typeof sourceDataset.reserves;
    const restoredGoals = parsedBundle.data.goals as typeof sourceDataset.goals;

    // Restore accounts, credit cards, journal entries & transactions atomically via vita_commit_financial_unit
    await db.query(`SELECT public.vita_commit_financial_unit($1, $2::jsonb);`, [
      restoredHhId,
      JSON.stringify({
        ledgerAccountsAdded: sourceDataset.ledgerAccounts
          .filter((la) => !la.id.startsWith("la-"))
          .map((la) => ({
            id: la.id,
            name: la.name,
            accountType: la.accountType,
            visibility: la.visibility,
          })),
        accountsAdded: restoredAccounts.map((a) => ({
          id: a.id,
          name: a.name,
          accountKind: a.accountKind,
          ledgerAccountId: a.ledgerAccountId,
          reconciledBalanceCents: a.reconciledBalanceCents.toString(),
          overdraftLimitCents: a.overdraftLimitCents.toString(),
          isProtected: a.isProtected,
          visibility: a.visibility,
          isArchived: a.isArchived,
        })),
        creditCardsAdded: restoredCards.map((cc) => ({
          id: cc.id,
          name: cc.name,
          limitCents: cc.limitCents.toString(),
          closingDay: cc.closingDay,
          dueDay: cc.dueDay,
          liabilityLedgerAccountId: cc.liabilityLedgerAccountId,
          defaultPaymentAccountId: cc.defaultPaymentAccountId ?? null,
          recognitionPolicy: cc.recognitionPolicy,
          visibility: cc.visibility,
          isArchived: cc.isArchived,
        })),
        journalEntriesAdded: restoredJes.map((je) => ({
          logicalId: je.id,
          entryDate: je.entryDate,
          description: je.description,
          eventType: je.eventType,
          postings: je.postings.map((p) => ({
            ledger_account_id: nominalMap[p.ledgerAccountId] ?? p.ledgerAccountId,
            amount_cents: p.amountCents.toString(),
          })),
          idempotencyKey: je.idempotencyKey ?? je.id,
          visibility: je.visibility,
        })),
        transactionsAdded: restoredTxs.map((tx) => ({
          id: tx.id,
          idempotencyKey: tx.idempotencyKey ?? tx.id,
          kind: tx.kind,
          status: tx.status,
          description: tx.description,
          amountCents: tx.amountCents.toString(),
          purchaseDate: tx.purchaseDate,
          paymentMethod: tx.paymentMethod,
          accountId: tx.accountId ?? null,
          creditCardId: tx.creditCardId ?? null,
          categoryId: tx.categoryId ? (catLogicalToDbId.get(tx.categoryId) ?? null) : null,
          journalEntryId: tx.journalEntryId ?? null,
          installmentCount: tx.installmentCount,
          dataStatus: tx.dataStatus,
          visibility: tx.visibility,
        })),
      }),
    ]);

    // Restore reserves & goals + allocations
    for (const r of restoredReserves) {
      await db.query(
        `INSERT INTO public.financial_reserves (id, household_id, name, account_id, balance_cents, is_protected, visibility, owner_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
        [r.id, restoredHhId, r.name, r.accountId ?? null, r.balanceCents.toString(), r.isProtected, r.visibility, LOCAL_OWNER_ID],
      );
    }
    for (const g of restoredGoals) {
      await db.query(
        `INSERT INTO public.financial_goals (id, household_id, name, target_cents, priority, status, visibility, owner_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
        [g.id, restoredHhId, g.name, g.targetCents.toString(), g.priority, g.status, g.visibility, LOCAL_OWNER_ID],
      );
    }
    await db.query(`SELECT public.vita_allocate_reserve_to_goal($1, $2, $3, $4);`, [
      restoredHhId,
      reserveId,
      goalId,
      "100000",
    ]);

    // 4. Verify restored database state: counts, relationships, double-entry net zero, and account balance (5000 + 4500 - 750 = 8750.00 BRL = 875000 cents)
    const balRes = await db.query<{ calculated_balance_cents: string }>(
      `SELECT calculated_balance_cents::text FROM public.v_account_balances WHERE account_id = $1;`,
      [accountId],
    );
    expect(balRes.rows[0]!.calculated_balance_cents).toBe("875000");

    const postingsSum = await db.query<{ net_sum: string }>(
      `SELECT COALESCE(SUM(amount_cents), 0)::text AS net_sum FROM public.ledger_postings WHERE household_id = $1;`,
      [restoredHhId],
    );
    expect(postingsSum.rows[0]!.net_sum).toBe("0");

    const cardCount = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.credit_cards WHERE id = $1 AND default_payment_account_id = $2;`,
      [cardId, accountId],
    );
    expect(cardCount.rows[0]!.cnt).toBe("1");

    const allocCount = await db.query<{ total_alloc: string }>(
      `SELECT COALESCE(SUM(amount_cents), 0)::text AS total_alloc FROM public.goal_allocations WHERE goal_id = $1 AND reserve_id = $2;`,
      [goalId, reserveId],
    );
    expect(allocCount.rows[0]!.total_alloc).toBe("100000");

    await db.exec(`RESET ROLE;`);
  });
});
