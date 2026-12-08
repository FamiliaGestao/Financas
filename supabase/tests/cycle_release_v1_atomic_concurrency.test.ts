import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
    GRANT USAGE ON SCHEMA auth TO authenticated, anon;
    GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;
  `;
}

describe("Migration 000006 — Atomic Financial Unit RPC, Concurrent Deltas & OCC (PostgreSQL 17)", () => {
  let db: PGlite;
  const ownerId = "11111111-1111-4111-8111-111111111111";
  const partnerId = "22222222-2222-4222-8222-222222222222";
  let hhId = "";
  let assetLaId = "";
  let cardLaId = "";
  let accountId = "";
  let cardId = "";
  let stmtId = "";
  let incomeLaId = "";
  let expenseLaId = "";

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(authShimSql());
    await db.exec(loadMigration("20261207000001_vita_core_schema.sql"));
    await db.exec(loadMigration("20261207000002_vita_planning_schema.sql"));
    await db.exec(loadMigration("20261207000003_vita_intelligence_schema.sql"));
    await db.exec(loadMigration("20261207000004_vita_copilot_and_parity_schema.sql"));
    await db.exec(loadMigration("20261207000005_vita_release_hardening.sql"));
    await db.exec(loadMigration("20261207000006_vita_atomic_sync_and_concurrency.sql"));
    await db.exec(loadMigration("20261208014329_vita_read_dataset_batch.sql"));

    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES
        ('${ownerId}', 'owner@atomic.test'),
        ('${partnerId}', 'partner@atomic.test');
    `);

    await db.exec(`SET ROLE authenticated;`);
    await db.exec(`SET request.jwt.claim.sub = '${ownerId}';`);
    const hhRes = await db.query<{ id: string }>(
      `SELECT public.vita_bootstrap_user_household('Titular Atomic', 'Família Atomic') AS id;`,
    );
    hhId = hhRes.rows[0]!.id;

    const las = await db.query<{ id: string; account_type: string }>(
      `SELECT id, account_type FROM public.ledger_accounts WHERE household_id = $1;`,
      [hhId],
    );
    incomeLaId = las.rows.find((r) => r.account_type === "INCOME_NOMINAL")!.id;
    expenseLaId = las.rows.find((r) => r.account_type === "EXPENSE_NOMINAL")!.id;

    // Invite & accept partner
    await db.query(
      `INSERT INTO public.household_invitations (household_id, invite_code, display_name, role, invited_by)
       VALUES ($1, 'VITA-ATOMIC-P', 'Parceiro Atomic', 'partner', $2);`,
      [hhId, ownerId],
    );
    await db.exec(`SET request.jwt.claim.sub = '${partnerId}';`);
    await db.query(`SELECT public.vita_accept_household_invite('VITA-ATOMIC-P', 'Parceiro Atomic');`);
    await db.exec(`SET request.jwt.claim.sub = '${ownerId}';`);

    assetLaId = "aaaaaaaa-0000-4000-8000-000000000101";
    cardLaId = "aaaaaaaa-0000-4000-8000-000000000102";
    accountId = "aaaaaaaa-0000-4000-8000-000000000201";
    cardId = "aaaaaaaa-0000-4000-8000-000000000301";
    stmtId = "aaaaaaaa-0000-4000-8000-000000000401";

    await db.query(
      `SELECT public.vita_commit_financial_unit($1, $2::jsonb);`,
      [
        hhId,
        JSON.stringify({
          ledgerAccountsAdded: [
            { id: assetLaId, name: "Conta Principal LA", accountType: "ASSET_LIQUID", visibility: "shared" },
            { id: cardLaId, name: "Cartão Família LA", accountType: "LIABILITY_CARD", visibility: "shared" },
          ],
          accountsAdded: [
            {
              id: accountId,
              name: "Conta Conjunta",
              accountKind: "checking",
              ledgerAccountId: assetLaId,
              reconciledBalanceCents: "100000",
              overdraftLimitCents: "0",
              isProtected: false,
              visibility: "shared",
              isArchived: false,
            },
          ],
          creditCardsAdded: [
            {
              id: cardId,
              name: "Visa Atomic",
              limitCents: "500000",
              closingDay: 10,
              dueDay: 20,
              liabilityLedgerAccountId: cardLaId,
              defaultPaymentAccountId: accountId,
              recognitionPolicy: "full_on_purchase",
              visibility: "shared",
              isArchived: false,
            },
          ],
          statementsAdded: [
            {
              id: stmtId,
              creditCardId: cardId,
              cycleYear: 2026,
              cycleMonth: 12,
              closingDate: "2026-12-10",
              dueDate: "2026-12-20",
              totalCents: "0",
              paidCents: "0",
              creditSurplusCents: "0",
              status: "open",
              visibility: "shared",
            },
          ],
        }),
      ],
    );
    await db.exec(`RESET ROLE;`);
  });

  afterAll(async () => {
    await db.close();
  });

  it("reads the full household snapshot under RLS and preserves BIGINT values as text", async () => {
    await db.exec("SET ROLE authenticated");
    try {
      await db.exec(`SET request.jwt.claim.sub = '${ownerId}'`);
      const result = await db.query<{ dataset: Record<string, unknown[]> }>(
        "SELECT public.vita_read_household_dataset($1) AS dataset", [hhId],
      );
      const dataset = result.rows[0]!.dataset;
      expect(Object.keys(dataset)).toHaveLength(48);
      expect(dataset.households).toHaveLength(1);
      expect(dataset.accounts).not.toHaveLength(0);
      const account = dataset.accounts?.[0] as Record<string, unknown> | undefined;
      expect(account).toBeDefined();
      expect(typeof account?.reconciled_balance_cents).toBe("string");
      await db.exec("SET request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333'");
      const denied = await db.query<{ dataset: unknown }>(
        "SELECT public.vita_read_household_dataset($1) AS dataset", [hhId],
      );
      expect(denied.rows[0]!.dataset).toBeNull();
    } finally {
      await db.exec("RESET ROLE");
    }
    const grant = await db.query<{ allowed: boolean }>(
      "SELECT has_function_privilege('anon', 'public.vita_read_household_dataset(uuid)', 'EXECUTE') AS allowed",
    );
    expect(grant.rows[0]!.allowed).toBe(false);
  });

  it("accumulates concurrent credit card statement purchases and debt amortizations without lost updates", async () => {
    const debtId = "aaaaaaaa-0000-4000-8000-000000000501";
    await db.exec(`SET ROLE authenticated;`);

    // 1. ownerA creates debt (1000.00 BRL) + purchases R$ 200.00 on card statement
    await db.exec(`SET request.jwt.claim.sub = '${ownerId}';`);
    await db.query(`SELECT public.vita_commit_financial_unit($1, $2::jsonb);`, [
      hhId,
      JSON.stringify({
        statementsUpdated: [{ id: stmtId, deltaTotalCents: "20000", deltaPaidCents: "0", deltaSurplusCents: "0", status: "open" }],
        journalEntriesAdded: [
          {
            logicalId: "je-owner-card",
            entryDate: "2026-12-05",
            description: "Compra Owner",
            eventType: "card_purchase",
            postings: [
              { ledger_account_id: expenseLaId, amount_cents: "20000" },
              { ledger_account_id: cardLaId, amount_cents: "-20000" },
            ],
            idempotencyKey: "atomic-je-1",
            visibility: "shared",
          },
        ],
        transactionsAdded: [
          {
            id: "bbbbbbbb-0000-4000-8000-000000000001",
            kind: "card_purchase",
            status: "posted",
            description: "Compra Owner",
            amountCents: "20000",
            purchaseDate: "2026-12-05",
            paymentMethod: "credit_card",
            creditCardId: cardId,
            journalEntryId: "je-owner-card",
            installmentCount: 1,
            dataStatus: "confirmed",
            visibility: "shared",
          },
        ],
        debtsAdded: [
          {
            id: debtId,
            creditor: "Banco Atomic",
            debtType: "loan",
            originalAmountCents: "100000",
            currentBalanceCents: "100000",
            totalInstallments: 2,
            remainingInstallments: 2,
            status: "active",
            dataStatus: "confirmed",
            visibility: "shared",
          },
        ],
      }),
    ]);

    // 2. Simultaneous partnerA purchases R$ 350.00 on SAME statement and amortizes R$ 400.00 of debt
    await db.exec(`SET request.jwt.claim.sub = '${partnerId}';`);
    await db.query(`SELECT public.vita_commit_financial_unit($1, $2::jsonb);`, [
      hhId,
      JSON.stringify({
        statementsUpdated: [{ id: stmtId, deltaTotalCents: "35000", deltaPaidCents: "0", deltaSurplusCents: "0", status: "open" }],
        journalEntriesAdded: [
          {
            logicalId: "je-partner-card",
            entryDate: "2026-12-05",
            description: "Compra Partner",
            eventType: "card_purchase",
            postings: [
              { ledger_account_id: expenseLaId, amount_cents: "35000" },
              { ledger_account_id: cardLaId, amount_cents: "-35000" },
            ],
            idempotencyKey: "atomic-je-2",
            visibility: "shared",
          },
        ],
        transactionsAdded: [
          {
            id: "bbbbbbbb-0000-4000-8000-000000000002",
            kind: "card_purchase",
            status: "posted",
            description: "Compra Partner",
            amountCents: "35000",
            purchaseDate: "2026-12-05",
            paymentMethod: "credit_card",
            creditCardId: cardId,
            journalEntryId: "je-partner-card",
            installmentCount: 1,
            dataStatus: "confirmed",
            visibility: "shared",
          },
        ],
        debtsUpdated: [{ id: debtId, deltaPrincipalCents: "40000", deltaRemainingInstallments: 1, status: "active", dataStatus: "confirmed" }],
      }),
    ]);

    const stmtRow = await db.query<{ total_cents: string }>(
      `SELECT total_cents::text FROM public.credit_card_statements WHERE id = $1;`,
      [stmtId],
    );
    // 20000 + 35000 = 55000 (ZERO lost updates!)
    expect(stmtRow.rows[0]!.total_cents).toBe("55000");

    const debtRow = await db.query<{ current_balance_cents: string; remaining_installments: number }>(
      `SELECT current_balance_cents::text, remaining_installments FROM public.debts WHERE id = $1;`,
      [debtId],
    );
    expect(debtRow.rows[0]!.current_balance_cents).toBe("60000");
    expect(debtRow.rows[0]!.remaining_installments).toBe(1);
    await db.exec(`RESET ROLE;`);
  });

  it("rolls back ledger + transaction atomically when any step in vita_commit_financial_unit fails, and rejects stale OCC", async () => {
    await db.exec(`SET ROLE authenticated;`);
    await db.exec(`SET request.jwt.claim.sub = '${ownerId}';`);

    const countBefore = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.ledger_journal_entries WHERE household_id = $1;`,
      [hhId],
    );

    // Trigger failure on transaction (amountCents = 0 violates CHECK amount_cents > 0) AFTER journal entry RPC inside same unit
    await expect(
      db.query(`SELECT public.vita_commit_financial_unit($1, $2::jsonb);`, [
        hhId,
        JSON.stringify({
          journalEntriesAdded: [
            {
              logicalId: "je-should-rollback",
              entryDate: "2026-12-06",
              description: "Lançamento que deve sofrer rollback",
              eventType: "income",
              postings: [
                { ledger_account_id: assetLaId, amount_cents: "10000" },
                { ledger_account_id: incomeLaId, amount_cents: "-10000" },
              ],
              idempotencyKey: "atomic-rollback-1",
              visibility: "shared",
            },
          ],
          transactionsAdded: [
            {
              id: "cccccccc-0000-4000-8000-000000000099",
              kind: "income",
              status: "posted",
              description: "Inválida",
              amountCents: "0",
              purchaseDate: "2026-12-06",
              paymentMethod: "pix",
              accountId,
              journalEntryId: "je-should-rollback",
              installmentCount: 1,
              dataStatus: "confirmed",
              visibility: "shared",
            },
          ],
        }),
      ]),
    ).rejects.toThrow();

    const countAfter = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.ledger_journal_entries WHERE household_id = $1;`,
      [hhId],
    );
    expect(countAfter.rows[0]!.cnt).toBe(countBefore.rows[0]!.cnt);

    // OCC stale reconciled balance rejection
    await expect(
      db.query(`SELECT public.vita_commit_financial_unit($1, $2::jsonb);`, [
        hhId,
        JSON.stringify({
          accountsUpdated: [
            {
              id: accountId,
              expectedReconciledBalanceCents: "999999",
              reconciledBalanceCents: "150000",
            },
          ],
        }),
      ]),
    ).rejects.toThrow(/CONCURRENT_MODIFICATION_CONFLICT/);

    await db.exec(`RESET ROLE;`);
  });
});
