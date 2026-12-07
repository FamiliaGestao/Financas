import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  __dirname,
  "../migrations/20261207000001_vita_core_schema.sql",
);

const USER_OWNER = "11111111-1111-4111-8111-111111111111";
const USER_PARTNER = "22222222-2222-4222-8222-222222222222";
const USER_MEMBER = "33333333-3333-4333-8333-333333333333";
const USER_VIEWER = "44444444-4444-4444-8444-444444444444";
const USER_REVOKED = "55555555-5555-4555-8555-555555555555";
const USER_OTHER_FAMILY = "66666666-6666-4666-8666-666666666666";

const HOUSEHOLD_A = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HOUSEHOLD_B = "bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("PostgreSQL Schema, Double-Entry Ledger Invariants & RLS Matrix", () => {
  let db: PGlite;

  let acctALiquidId: string;
  let acctAIncomeId: string;
  let acctAExpenseId: string;
  let acctAPrivateId: string;
  let acctBLiquidId: string;
  let bankAccountAId: string;
  let bankAccountAPrivateId: string;
  let bankAccountBId: string;
  let reserveAId: string;
  let goalA1Id: string;
  let goalA2Id: string;

  async function asUser<T>(userId: string | null, role: "authenticated" | "anon", fn: () => Promise<T>): Promise<T> {
    await db.exec("BEGIN;");
    try {
      if (userId) {
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true);`, [userId]);
      } else {
        await db.exec(`SELECT set_config('request.jwt.claim.sub', '', true);`);
      }
      await db.exec(`SET LOCAL ROLE ${role};`);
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

    // Bootstrap roles e schema auth compatíveis com Supabase
    await db.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
      END $$;

      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE
      );

      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
    `);

    const migrationSql = fs.readFileSync(MIGRATION_PATH, "utf8");
    await db.exec(migrationSql);

    // Seed de usuários de teste
    for (const [id, email] of [
      [USER_OWNER, "owner@vita.test"],
      [USER_PARTNER, "partner@vita.test"],
      [USER_MEMBER, "member@vita.test"],
      [USER_VIEWER, "viewer@vita.test"],
      [USER_REVOKED, "revoked@vita.test"],
      [USER_OTHER_FAMILY, "other@vita.test"],
    ]) {
      await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2);`, [id, email]);
    }

    // Criar Família A e Família B (setup inicial como postgres)
    await db.query(
      `INSERT INTO public.households (id, name, created_by) VALUES ($1, 'Família Silva', $2), ($3, 'Família Souza', $4);`,
      [HOUSEHOLD_A, USER_OWNER, HOUSEHOLD_B, USER_OTHER_FAMILY],
    );

    await db.query(
      `INSERT INTO public.household_members (household_id, user_id, display_name, role, status) VALUES
        ($1, $2, 'Ana (Owner)', 'owner', 'active'),
        ($1, $3, 'Bruno (Partner)', 'partner', 'active'),
        ($1, $4, 'Clara (Member)', 'member', 'active'),
        ($1, $5, 'Davi (Viewer)', 'viewer', 'active'),
        ($1, $6, 'Ex-Integrante', 'member', 'revoked'),
        ($7, $8, 'Lucas (Outra Família)', 'owner', 'active');`,
      [HOUSEHOLD_A, USER_OWNER, USER_PARTNER, USER_MEMBER, USER_VIEWER, USER_REVOKED, HOUSEHOLD_B, USER_OTHER_FAMILY],
    );

    const laRes = await db.query<{ id: string; name: string }>(`
      INSERT INTO public.ledger_accounts (household_id, name, account_type, visibility, owner_user_id)
      VALUES
        ('${HOUSEHOLD_A}', 'Conta Principal', 'ASSET_LIQUID', 'shared', '${USER_OWNER}'),
        ('${HOUSEHOLD_A}', 'Receitas', 'INCOME_NOMINAL', 'shared', '${USER_OWNER}'),
        ('${HOUSEHOLD_A}', 'Despesas', 'EXPENSE_NOMINAL', 'shared', '${USER_OWNER}'),
        ('${HOUSEHOLD_A}', 'Conta Pessoal Owner', 'ASSET_LIQUID', 'private', '${USER_OWNER}'),
        ('${HOUSEHOLD_B}', 'Conta Família B', 'ASSET_LIQUID', 'shared', '${USER_OTHER_FAMILY}')
      RETURNING id, name;
    `);
    const byName = Object.fromEntries(laRes.rows.map((r) => [r.name, r.id]));
    acctALiquidId = byName["Conta Principal"]!;
    acctAIncomeId = byName["Receitas"]!;
    acctAExpenseId = byName["Despesas"]!;
    acctAPrivateId = byName["Conta Pessoal Owner"]!;
    acctBLiquidId = byName["Conta Família B"]!;

    const accRes = await db.query<{ id: string; name: string }>(`
      INSERT INTO public.accounts (household_id, name, account_kind, ledger_account_id, visibility, owner_user_id)
      VALUES
        ('${HOUSEHOLD_A}', 'Nubank Conjunto', 'checking', '${acctALiquidId}', 'shared', '${USER_OWNER}'),
        ('${HOUSEHOLD_A}', 'Carteira Privada Ana', 'wallet', '${acctAPrivateId}', 'private', '${USER_OWNER}'),
        ('${HOUSEHOLD_B}', 'Conta B', 'checking', '${acctBLiquidId}', 'shared', '${USER_OTHER_FAMILY}')
      RETURNING id, name;
    `);
    const accMap = Object.fromEntries(accRes.rows.map((r) => [r.name, r.id]));
    bankAccountAId = accMap["Nubank Conjunto"]!;
    bankAccountAPrivateId = accMap["Carteira Privada Ana"]!;
    bankAccountBId = accMap["Conta B"]!;

    const resv = await db.query<{ id: string }>(`
      INSERT INTO public.financial_reserves (household_id, name, account_id, balance_cents, is_protected, visibility, owner_user_id)
      VALUES ('${HOUSEHOLD_A}', 'Reserva Emergência', '${bankAccountAId}', 100000, true, 'shared', '${USER_OWNER}')
      RETURNING id;
    `);
    reserveAId = resv.rows[0]!.id;

    const goals = await db.query<{ id: string; name: string }>(`
      INSERT INTO public.financial_goals (household_id, name, target_cents, priority, status, visibility, owner_user_id)
      VALUES
        ('${HOUSEHOLD_A}', 'Viagem', 500000, 1, 'active', 'shared', '${USER_OWNER}'),
        ('${HOUSEHOLD_A}', 'Reforma', 300000, 2, 'active', 'shared', '${USER_OWNER}')
      RETURNING id, name;
    `);
    const gMap = Object.fromEntries(goals.rows.map((r) => [r.name, r.id]));
    goalA1Id = gMap["Viagem"]!;
    goalA2Id = gMap["Reforma"]!;
  });

  afterAll(async () => {
    await db.close();
  });

  it("enforces double-entry ledger balance and >=2 postings via deferred constraint triggers", async () => {
    // 1. Cabeçalho órfão sem postings deve falhar no COMMIT
    try {
      await expect(
        db.exec(`
          BEGIN;
          INSERT INTO public.ledger_journal_entries (household_id, entry_date, description, event_type, posted_by, visibility, owner_user_id)
          VALUES ('${HOUSEHOLD_A}'::uuid, '2026-12-01', 'Órfão', 'expense', '${USER_OWNER}'::uuid, 'shared', '${USER_OWNER}'::uuid);
          COMMIT;
        `),
      ).rejects.toThrow(/LEDGER_INTEGRITY_ERROR/);
    } finally {
      await db.exec("ROLLBACK;").catch(() => {});
    }

    // 2. Lançamento desbalanceado deve falhar no COMMIT
    try {
      await expect(
        db.exec(`
          BEGIN;
          WITH je AS (
            INSERT INTO public.ledger_journal_entries (household_id, entry_date, description, event_type, posted_by, visibility, owner_user_id)
            VALUES ('${HOUSEHOLD_A}'::uuid, '2026-12-01', 'Desbalanceado', 'expense', '${USER_OWNER}'::uuid, 'shared', '${USER_OWNER}'::uuid)
            RETURNING id
          )
          INSERT INTO public.ledger_postings (household_id, entry_id, ledger_account_id, amount_cents)
          SELECT '${HOUSEHOLD_A}'::uuid, id, '${acctAExpenseId}'::uuid, 10000 FROM je
          UNION ALL
          SELECT '${HOUSEHOLD_A}'::uuid, id, '${acctALiquidId}'::uuid, -9900 FROM je;
          COMMIT;
        `),
      ).rejects.toThrow(/LEDGER_INTEGRITY_ERROR/);
    } finally {
      await db.exec("ROLLBACK;").catch(() => {});
    }
  });

  it("enforces immutability of posted ledger entries and supports audited reversal via RPC", async () => {
    const postingsPayload = JSON.stringify([
      { ledger_account_id: acctALiquidId, amount_cents: 500000 },
      { ledger_account_id: acctAIncomeId, amount_cents: -500000 },
    ]);

    const entryId = await asUser(USER_OWNER, "authenticated", async () => {
      const r = await db.query<{ id: string }>(
        `SELECT public.vita_post_journal_entry($1, '2026-12-01', 'Salário Dezembro', 'income', $2::jsonb, 'sal-dez-1', 'shared') AS id;`,
        [HOUSEHOLD_A, postingsPayload],
      );
      return r.rows[0]!.id;
    });

    // Idempotência: mesma chave retorna mesmo ID
    const sameId = await asUser(USER_OWNER, "authenticated", async () => {
      const r = await db.query<{ id: string }>(
        `SELECT public.vita_post_journal_entry($1, '2026-12-01', 'Salário Dezembro', 'income', $2::jsonb, 'sal-dez-1', 'shared') AS id;`,
        [HOUSEHOLD_A, postingsPayload],
      );
      return r.rows[0]!.id;
    });
    expect(sameId).toBe(entryId);

    // Proibido INSERT/UPDATE/DELETE direto por authenticated em ledger_postings
    await expect(
      asUser(USER_OWNER, "authenticated", async () => {
        await db.query(`DELETE FROM public.ledger_postings WHERE entry_id = $1;`, [entryId]);
      }),
    ).rejects.toThrow(/permission denied|LEDGER_IMMUTABILITY_ERROR/);

    // Reversão via RPC cria novo lançamento compensatório e marca original como reversed
    const reversalId = await asUser(USER_OWNER, "authenticated", async () => {
      const r = await db.query<{ id: string }>(
        `SELECT public.vita_reverse_journal_entry($1, $2, '2026-12-02', 'Lançado em duplicidade') AS id;`,
        [HOUSEHOLD_A, entryId],
      );
      return r.rows[0]!.id;
    });
    expect(reversalId).toBeTruthy();

    const netRes = await db.query<{ net: string }>(
      `SELECT COALESCE(SUM(amount_cents), 0)::text AS net FROM public.ledger_postings WHERE ledger_account_id = $1;`,
      [acctALiquidId],
    );
    expect(netRes.rows[0]!.net).toBe("0");
  });

  it("prevents cross-tenant references via composite foreign keys", async () => {
    await expect(
      db.query(
        `INSERT INTO public.transactions (household_id, kind, status, description, amount_cents, purchase_date, account_id, owner_user_id, created_by)
         VALUES ($1, 'expense', 'posted', 'Cross tenant attempt', 1000, '2026-12-01', $2, $3, $3);`,
        [HOUSEHOLD_A, bankAccountBId, USER_OWNER],
      ),
    ).rejects.toThrow();
  });

  it("Caso F: prevents over-allocation of a R$ 1.000 reserve with R$ 700 already allocated", async () => {
    const alloc1 = await asUser(USER_OWNER, "authenticated", async () => {
      const r = await db.query<{ id: string }>(
        `SELECT public.vita_allocate_reserve_to_goal($1, $2, $3, 70000) AS id;`,
        [HOUSEHOLD_A, reserveAId, goalA1Id],
      );
      return r.rows[0]!.id;
    });
    expect(alloc1).toBeTruthy();

    // Tentar alocar mais R$ 500 (50000 centavos) quando só há R$ 300 livres deve falhar
    await expect(
      asUser(USER_PARTNER, "authenticated", async () => {
        await db.query(
          `SELECT public.vita_allocate_reserve_to_goal($1, $2, $3, 50000) AS id;`,
          [HOUSEHOLD_A, reserveAId, goalA2Id],
        );
      }),
    ).rejects.toThrow(/RESERVE_INSUFFICIENT_UNALLOCATED_FUNDS/);
  });

  it("Caso I + RLS Matrix: isolates families, enforces private visibility, blocks viewer writes & revoked users", async () => {
    // 1. Usuário anônimo não vê nada
    await expect(
      asUser(null, "anon", async () => {
        return db.query(`SELECT id FROM public.accounts;`);
      }),
    ).rejects.toThrow(/permission denied/);

    // 2. Usuário de outra família (Caso I) vê 0 contas da Família A
    const otherRows = await asUser(USER_OTHER_FAMILY, "authenticated", async () => {
      const r = await db.query(`SELECT id FROM public.accounts WHERE household_id = $1;`, [HOUSEHOLD_A]);
      return r.rows;
    });
    expect(otherRows).toHaveLength(0);

    // 3. Usuário revogado vê 0 contas da Família A
    const revokedRows = await asUser(USER_REVOKED, "authenticated", async () => {
      const r = await db.query(`SELECT id FROM public.accounts WHERE household_id = $1;`, [HOUSEHOLD_A]);
      return r.rows;
    });
    expect(revokedRows).toHaveLength(0);

    // 4. Partner vê conta shared, mas NÃO vê conta private de Owner (nem na view v_account_balances!)
    const partnerAccounts = await asUser(USER_PARTNER, "authenticated", async () => {
      const r = await db.query<{ id: string }>(`SELECT id FROM public.accounts WHERE household_id = $1;`, [HOUSEHOLD_A]);
      return r.rows.map((x) => x.id);
    });
    expect(partnerAccounts).toContain(bankAccountAId);
    expect(partnerAccounts).not.toContain(bankAccountAPrivateId);

    const partnerView = await asUser(USER_PARTNER, "authenticated", async () => {
      const r = await db.query<{ account_id: string }>(
        `SELECT account_id FROM public.v_account_balances WHERE household_id = $1;`,
        [HOUSEHOLD_A],
      );
      return r.rows.map((x) => x.account_id);
    });
    expect(partnerView).toContain(bankAccountAId);
    expect(partnerView).not.toContain(bankAccountAPrivateId);

    // 5. Partner não pode converter conta shared de Owner em private
    await expect(
      asUser(USER_PARTNER, "authenticated", async () => {
        await db.query(`UPDATE public.accounts SET visibility = 'private' WHERE id = $1;`, [bankAccountAId]);
      }),
    ).rejects.toThrow(/SECURITY_ERROR|row-level security/);

    // 6. Viewer pode ler shared, mas NÃO pode escrever no ledger nem inserir transações
    const viewerRows = await asUser(USER_VIEWER, "authenticated", async () => {
      const r = await db.query<{ id: string }>(`SELECT id FROM public.accounts WHERE household_id = $1;`, [HOUSEHOLD_A]);
      return r.rows.map((x) => x.id);
    });
    expect(viewerRows).toEqual([bankAccountAId]);

    await expect(
      asUser(USER_VIEWER, "authenticated", async () => {
        await db.query(
          `INSERT INTO public.transactions (household_id, kind, status, description, amount_cents, purchase_date, account_id, owner_user_id, created_by)
           VALUES ($1, 'expense', 'posted', 'Viewer write', 500, '2026-12-01', $2, $3, $3);`,
          [HOUSEHOLD_A, bankAccountAId, USER_VIEWER],
        );
      }),
    ).rejects.toThrow(/row-level security/);

    await expect(
      asUser(USER_VIEWER, "authenticated", async () => {
        await db.query(
          `SELECT public.vita_post_journal_entry($1, '2026-12-01', 'Viewer hack', 'expense', $2::jsonb);`,
          [
            HOUSEHOLD_A,
            JSON.stringify([
              { ledger_account_id: acctAExpenseId, amount_cents: 1000 },
              { ledger_account_id: acctALiquidId, amount_cents: -1000 },
            ]),
          ],
        );
      }),
    ).rejects.toThrow(/FORBIDDEN_HOUSEHOLD_WRITE/);

    // 7. Member pode registrar transação própria
    const memberTx = await asUser(USER_MEMBER, "authenticated", async () => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO public.transactions (household_id, kind, status, description, amount_cents, purchase_date, account_id, owner_user_id, created_by)
         VALUES ($1, 'expense', 'posted', 'Padaria', 1500, '2026-12-03', $2, $3, $3)
         RETURNING id;`,
        [HOUSEHOLD_A, bankAccountAId, USER_MEMBER],
      );
      return r.rows[0]!.id;
    });
    expect(memberTx).toBeTruthy();
  });
});
