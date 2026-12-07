import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION_1 = path.resolve(__dirname, "../migrations/20261207000001_vita_core_schema.sql");
const MIGRATION_2 = path.resolve(__dirname, "../migrations/20261207000002_vita_planning_schema.sql");

const USER_OWNER = "11111111-1111-4111-8111-111111111111";
const USER_PARTNER = "22222222-2222-4222-8222-222222222222";
const USER_VIEWER = "44444444-4444-4444-8444-444444444444";
const USER_OTHER = "66666666-6666-4666-8666-666666666666";

const HH_A = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HH_B = "bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("Cycle B (VITA PLANNING) SQL Constraints & RLS Matrix", () => {
  let db: PGlite;
  let accountAId: string;
  let categoryAId: string;

  async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    await db.exec("BEGIN;");
    try {
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true);`, [userId]);
      await db.exec(`SET LOCAL ROLE authenticated;`);
      const res = await fn();
      await db.exec("COMMIT;");
      return res;
    } catch (err) {
      await db.exec("ROLLBACK;");
      throw err;
    }
  }

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      END $$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text UNIQUE);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
    `);

    await db.exec(fs.readFileSync(MIGRATION_1, "utf8"));
    await db.exec(fs.readFileSync(MIGRATION_2, "utf8"));

    for (const [id, email] of [
      [USER_OWNER, "owner@test.local"],
      [USER_PARTNER, "partner@test.local"],
      [USER_VIEWER, "viewer@test.local"],
      [USER_OTHER, "other@test.local"],
    ]) {
      await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2);`, [id, email]);
    }

    await db.query(
      `INSERT INTO public.households (id, name, created_by) VALUES ($1, 'Família A', $2), ($3, 'Família B', $4);`,
      [HH_A, USER_OWNER, HH_B, USER_OTHER],
    );

    await db.query(
      `INSERT INTO public.household_members (household_id, user_id, display_name, role, status) VALUES
        ($1, $2, 'Owner', 'owner', 'active'),
        ($1, $3, 'Partner', 'partner', 'active'),
        ($1, $4, 'Viewer', 'viewer', 'active'),
        ($5, $6, 'Other', 'owner', 'active');`,
      [HH_A, USER_OWNER, USER_PARTNER, USER_VIEWER, HH_B, USER_OTHER],
    );

    const la = await db.query<{ id: string }>(
      `INSERT INTO public.ledger_accounts (household_id, name, account_type, visibility, owner_user_id)
       VALUES ($1, 'Conta A', 'ASSET_LIQUID', 'shared', $2) RETURNING id;`,
      [HH_A, USER_OWNER],
    );
    const acc = await db.query<{ id: string }>(
      `INSERT INTO public.accounts (household_id, name, account_kind, ledger_account_id, visibility, owner_user_id)
       VALUES ($1, 'Conta A', 'checking', $2, 'shared', $3) RETURNING id;`,
      [HH_A, la.rows[0]!.id, USER_OWNER],
    );
    accountAId = acc.rows[0]!.id;

    const cat = await db.query<{ id: string }>(
      `INSERT INTO public.categories (household_id, name, kind, management_class)
       VALUES ($1, 'Moradia', 'expense', 'essential') RETURNING id;`,
      [HH_A],
    );
    categoryAId = cat.rows[0]!.id;
  });

  afterAll(async () => {
    await db.close();
  });

  it("enforces closure reconciliation invariant and idempotent CSV import file_hash uniqueness", async () => {
    // Fechamento não pode ser marcado is_reconciled=true quando reconciliation_diff_cents <> 0
    await expect(
      asUser(USER_OWNER, async () => {
        await db.query(
          `INSERT INTO public.monthly_closures (household_id, cycle_year, cycle_month, version, status, reconciliation_diff_cents, is_reconciled, snapshot, owner_user_id)
           VALUES ($1, 2026, 12, 1, 'closed', 500, true, '{}'::jsonb, $2);`,
          [HH_A, USER_OWNER],
        );
      }),
    ).rejects.toThrow();

    // Import batch com mesmo file_hash na mesma família deve ser rejeitado
    await asUser(USER_OWNER, async () => {
      await db.query(
        `INSERT INTO public.import_batches (household_id, account_id, file_name, file_hash, status, total_rows, imported_rows, created_by, owner_user_id)
         VALUES ($1, $2, 'extrato.csv', 'sha256-abc', 'completed', 10, 10, $3, $3);`,
        [HH_A, accountAId, USER_OWNER],
      );
    });

    await expect(
      asUser(USER_PARTNER, async () => {
        await db.query(
          `INSERT INTO public.import_batches (household_id, account_id, file_name, file_hash, status, total_rows, imported_rows, created_by, owner_user_id)
           VALUES ($1, $2, 'extrato_dup.csv', 'sha256-abc', 'completed', 10, 10, $3, $3);`,
          [HH_A, accountAId, USER_PARTNER],
        );
      }),
    ).rejects.toThrow();
  });

  it("enforces RLS isolation across families, private visibility on budgets/debts/assets, and blocks viewer writes", async () => {
    // Owner cria orçamento shared e dívida private
    const bId = await asUser(USER_OWNER, async () => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO public.budgets (household_id, name, period_type, period_year, period_month, version, status, planned_income_cents, owner_user_id, created_by)
         VALUES ($1, 'Dezembro 2026', 'monthly', 2026, 12, 1, 'approved', 800000, $2, $2) RETURNING id;`,
        [HH_A, USER_OWNER],
      );
      await db.query(
        `INSERT INTO public.budget_categories (household_id, budget_id, category_id, envelope_name, planned_cents)
         VALUES ($1, $2, $3, 'Moradia', 250000);`,
        [HH_A, r.rows[0]!.id, categoryAId],
      );
      await db.query(
        `INSERT INTO public.debts (household_id, creditor, debt_type, current_balance_cents, visibility, owner_user_id)
         VALUES ($1, 'Dívida Privada Owner', 'loan', 150000, 'private', $2);`,
        [HH_A, USER_OWNER],
      );
      await db.query(
        `INSERT INTO public.assets (household_id, name, asset_type, current_valuation_cents, valuation_date, valuation_source, visibility, owner_user_id)
         VALUES ($1, 'Apartamento Família', 'real_estate', 45000000, '2026-12-01', 'Avaliação', 'shared', $2);`,
        [HH_A, USER_OWNER],
      );
      return r.rows[0]!.id;
    });
    expect(bId).toBeTruthy();

    // Partner vê orçamento shared e ativo shared, mas NÃO vê dívida private do Owner
    const partnerData = await asUser(USER_PARTNER, async () => {
      const budgets = await db.query(`SELECT id FROM public.budgets WHERE household_id = $1;`, [HH_A]);
      const debts = await db.query(`SELECT id FROM public.debts WHERE household_id = $1;`, [HH_A]);
      const assets = await db.query(`SELECT id FROM public.assets WHERE household_id = $1;`, [HH_A]);
      return { budgets: budgets.rows.length, debts: debts.rows.length, assets: assets.rows.length };
    });
    expect(partnerData).toEqual({ budgets: 1, debts: 0, assets: 1 });

    // Outra família vê 0 registros
    const otherCount = await asUser(USER_OTHER, async () => {
      const budgets = await db.query(`SELECT id FROM public.budgets;`);
      const assets = await db.query(`SELECT id FROM public.assets;`);
      return budgets.rows.length + assets.rows.length;
    });
    expect(otherCount).toBe(0);

    // Viewer pode ler orçamento, mas não pode criar cenário nem orçamento
    const viewerRead = await asUser(USER_VIEWER, async () => {
      const r = await db.query(`SELECT id FROM public.budgets WHERE household_id = $1;`, [HH_A]);
      return r.rows.length;
    });
    expect(viewerRead).toBe(1);

    await expect(
      asUser(USER_VIEWER, async () => {
        await db.query(
          `INSERT INTO public.simulation_scenarios (household_id, name, scenario_type, parameters, result_snapshot, created_by, owner_user_id)
           VALUES ($1, 'Hack', 'cash_purchase', '{}'::jsonb, '{}'::jsonb, $2, $2);`,
          [HH_A, USER_VIEWER],
        );
      }),
    ).rejects.toThrow(/row-level security/);
  });
});
