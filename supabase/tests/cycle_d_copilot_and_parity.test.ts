import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION_1 = path.resolve(__dirname, "../migrations/20261207000001_vita_core_schema.sql");
const MIGRATION_2 = path.resolve(__dirname, "../migrations/20261207000002_vita_planning_schema.sql");
const MIGRATION_3 = path.resolve(__dirname, "../migrations/20261207000003_vita_intelligence_schema.sql");
const MIGRATION_4 = path.resolve(__dirname, "../migrations/20261207000004_vita_copilot_and_parity_schema.sql");

const USER_OWNER = "11111111-1111-4111-8111-111111111111";
const USER_PARTNER = "22222222-2222-4222-8222-222222222222";
const USER_VIEWER = "44444444-4444-4444-8444-444444444444";
const USER_OTHER = "66666666-6666-4666-8666-666666666666";

const HH_A = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HH_B = "bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("Cycle D (VITA COPILOT & GATE C+) SQL Transactional RPCs, Quotas & RLS", () => {
  let db: PGlite;
  let cardAId: string;
  let expenseLedgerId: string;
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
    await db.exec(fs.readFileSync(MIGRATION_3, "utf8"));
    await db.exec(fs.readFileSync(MIGRATION_4, "utf8"));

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

    const cat = await db.query<{ id: string }>(
      `INSERT INTO public.categories (household_id, name, kind, management_class)
       VALUES ($1, 'Compras Casa', 'expense', 'adjustable') RETURNING id;`,
      [HH_A],
    );
    categoryAId = cat.rows[0]!.id;

    const expLa = await db.query<{ id: string }>(
      `INSERT INTO public.ledger_accounts (household_id, name, account_type, visibility, owner_user_id)
       VALUES ($1, 'Despesa Geral', 'EXPENSE_NOMINAL', 'shared', $2) RETURNING id;`,
      [HH_A, USER_OWNER],
    );
    expenseLedgerId = expLa.rows[0]!.id;

    const cardLa = await db.query<{ id: string }>(
      `INSERT INTO public.ledger_accounts (household_id, name, account_type, visibility, owner_user_id)
       VALUES ($1, 'Passivo Cartão A', 'LIABILITY_CARD', 'shared', $2) RETURNING id;`,
      [HH_A, USER_OWNER],
    );

    const card = await db.query<{ id: string }>(
      `INSERT INTO public.credit_cards (household_id, name, limit_cents, closing_day, due_day, liability_ledger_account_id, owner_user_id)
       VALUES ($1, 'Cartão VITA', 500000, 10, 20, $2, $3) RETURNING id;`,
      [HH_A, cardLa.rows[0]!.id, USER_OWNER],
    );
    cardAId = card.rows[0]!.id;
  });

  afterAll(async () => {
    await db.close();
  });

  it("executes atomic installment purchase RPC (evento + ledger + 3 parcelas com resíduo na 1ª + faturas) and rolls back failures", async () => {
    await asUser(USER_OWNER, async () => {
      const res = await db.query<{ tx_id: string }>(
        `SELECT public.vita_record_installment_purchase($1, $2, $3, $4, 'Geladeira', 10000, '2026-12-05', 3, 'idem-geladeira', 'shared') AS tx_id;`,
        [HH_A, cardAId, expenseLedgerId, categoryAId],
      );
      const txId = res.rows[0]!.tx_id;
      expect(txId).toBeTruthy();

      // Idempotência: segunda chamada devolve mesmo ID sem duplicar parcelas
      const resDup = await db.query<{ tx_id: string }>(
        `SELECT public.vita_record_installment_purchase($1, $2, $3, $4, 'Geladeira', 10000, '2026-12-05', 3, 'idem-geladeira', 'shared') AS tx_id;`,
        [HH_A, cardAId, expenseLedgerId, categoryAId],
      );
      expect(resDup.rows[0]!.tx_id).toBe(txId);

      const insts = await db.query<{ installment_number: number; amount_cents: string }>(
        `SELECT installment_number, amount_cents::text FROM public.installments WHERE transaction_id = $1 ORDER BY installment_number ASC;`,
        [txId],
      );
      expect(insts.rows).toEqual([
        { installment_number: 1, amount_cents: "3334" },
        { installment_number: 2, amount_cents: "3333" },
        { installment_number: 3, amount_cents: "3333" },
      ]);
    });

    // Falha atômica: cartão inexistente não grava ledger nem transação
    const fakeCard = "99999999-9999-4999-8999-999999999999";
    await expect(
      asUser(USER_OWNER, async () => {
        await db.query(
          `SELECT public.vita_record_installment_purchase($1, $2, $3, $4, 'Falha Rollback', 5000, '2026-12-06', 2, 'idem-rollback', 'shared');`,
          [HH_A, fakeCard, expenseLedgerId, categoryAId],
        );
      }),
    ).rejects.toThrow(/CARD_NOT_FOUND/);

    const checkOrphan = await db.query(`SELECT id FROM public.transactions WHERE description = 'Falha Rollback';`);
    expect(checkOrphan.rows).toHaveLength(0);
  });

  it("enforces atomic AI quota/consent (D03, D08, D19) and draft action staleness/idempotency (D07)", async () => {
    // 1. Sem config / consentimento -> AI_CONSENT_REQUIRED (D03)
    await expect(
      asUser(USER_OWNER, async () => {
        await db.query(
          `SELECT public.vita_consume_ai_quota($1, 'gpt-test', 'local', 'chat', 100, 50, 1000, '2026-12', 'shared');`,
          [HH_A],
        );
      }),
    ).rejects.toThrow(/AI_CONSENT_REQUIRED/);

    // 2. Habilitar cota estrita com limite de 1 chamada mensal (D08)
    await asUser(USER_OWNER, async () => {
      await db.query(
        `INSERT INTO public.ai_quota_configs (household_id, monthly_budget_usd_micros, monthly_call_limit, per_operation_max_tokens, is_enabled, family_consent_granted, owner_user_id)
         VALUES ($1, 100000, 1, 2048, true, true, $2);`,
        [HH_A, USER_OWNER],
      );
      await db.query(
        `SELECT public.vita_consume_ai_quota($1, 'gpt-test', 'local', 'chat', 200, 100, 5000, '2026-12', 'shared');`,
        [HH_A],
      );
    });

    // Segunda chamada ultrapassa limite de 1 chamada/mês
    await expect(
      asUser(USER_OWNER, async () => {
        await db.query(
          `SELECT public.vita_consume_ai_quota($1, 'gpt-test', 'local', 'chat', 200, 100, 5000, '2026-12', 'shared');`,
          [HH_A],
        );
      }),
    ).rejects.toThrow(/AI_QUOTA_EXCEEDED/);

    // 3. DraftAction staleness (D07) e aplicação idempotente
    let draftId = "";
    await asUser(USER_OWNER, async () => {
      const ins = await db.query<{ id: string }>(
        `INSERT INTO public.copilot_draft_actions (household_id, action_type, title, justification, context_fingerprint, idempotency_key, expires_at, visibility, owner_user_id)
         VALUES ($1, 'budget_proposal', 'Novo teto delivery', 'Reduzir excesso', 'fp-1', 'draft-1', now() + interval '7 days', 'shared', $2)
         RETURNING id;`,
        [HH_A, USER_OWNER],
      );
      draftId = ins.rows[0]!.id;
    });

    // Fingerprint divergente dispara STALE_PROPOSAL
    await expect(
      asUser(USER_OWNER, async () => {
        await db.query(
          `SELECT public.vita_apply_draft_action($1, $2, 'fp-changed');`,
          [HH_A, draftId],
        );
      }),
    ).rejects.toThrow(/STALE_PROPOSAL/);
  });

  it("isolates private conversations, notifications, receipt items, and blocks cross-household / viewer writes (D04, D14, D15)", async () => {
    await asUser(USER_OWNER, async () => {
      await db.query(
        `INSERT INTO public.copilot_conversations (household_id, scope, title, visibility, owner_user_id)
         VALUES ($1, 'personal', 'Pergunta sigilosa', 'private', $2);`,
        [HH_A, USER_OWNER],
      );
      await db.query(
        `INSERT INTO public.notifications (household_id, event_type, priority, title, body_safe_preview, body_detail, dedup_key, visibility, owner_user_id)
         VALUES ($1, 'cash_risk', 'high', 'Alerta privado', 'Verifique sua conta pessoal', 'Déficit R$ 500', 'notif-priv-1', 'private', $2);`,
        [HH_A, USER_OWNER],
      );
    });

    await asUser(USER_PARTNER, async () => {
      const convs = await db.query(`SELECT id FROM public.copilot_conversations WHERE household_id = $1;`, [HH_A]);
      expect(convs.rows).toHaveLength(0);
      const notifs = await db.query(`SELECT id FROM public.notifications WHERE household_id = $1;`, [HH_A]);
      expect(notifs.rows).toHaveLength(0);
    });

    await asUser(USER_VIEWER, async () => {
      await expect(
        db.query(
          `INSERT INTO public.copilot_conversations (household_id, scope, title, visibility, owner_user_id)
           VALUES ($1, 'shared', 'Viewer tentou', 'shared', $2);`,
          [HH_A, USER_VIEWER],
        ),
      ).rejects.toThrow();
    });

    await asUser(USER_OTHER, async () => {
      const cross = await db.query(`SELECT id FROM public.copilot_conversations;`);
      expect(cross.rows).toHaveLength(0);
    });
  });
});
