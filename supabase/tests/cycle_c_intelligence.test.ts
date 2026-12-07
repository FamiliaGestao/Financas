import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION_1 = path.resolve(__dirname, "../migrations/20261207000001_vita_core_schema.sql");
const MIGRATION_2 = path.resolve(__dirname, "../migrations/20261207000002_vita_planning_schema.sql");
const MIGRATION_3 = path.resolve(__dirname, "../migrations/20261207000003_vita_intelligence_schema.sql");

const USER_OWNER = "11111111-1111-4111-8111-111111111111";
const USER_PARTNER = "22222222-2222-4222-8222-222222222222";
const USER_VIEWER = "44444444-4444-4444-8444-444444444444";
const USER_OTHER = "66666666-6666-4666-8666-666666666666";

const HH_A = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HH_B = "bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("Cycle C (VITA INTELLIGENCE) SQL Constraints, Idempotency & Privacy RLS", () => {
  let db: PGlite;
  let categoryAId: string;
  let goalAId: string;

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
       VALUES ($1, 'Delivery', 'expense', 'flexible') RETURNING id;`,
      [HH_A],
    );
    categoryAId = cat.rows[0]!.id;

    const goal = await db.query<{ id: string }>(
      `INSERT INTO public.financial_goals (household_id, name, target_cents, owner_user_id, visibility)
       VALUES ($1, 'Reserva de Emergência', 1200000, $2, 'shared') RETURNING id;`,
      [HH_A, USER_OWNER],
    );
    goalAId = goal.rows[0]!.id;
  });

  afterAll(async () => {
    await db.close();
  });

  it("enforces evolved preferences, FHS versioning (C18), and idempotency on patterns/recommendations (C17)", async () => {
    await asUser(USER_OWNER, async () => {
      await db.query(
        `INSERT INTO public.financial_preferences
          (household_id, preference_key, preference_value, source, scope_type, confidence_status, is_inferred, visibility, owner_user_id)
         VALUES ($1, 'protect_health', '"true"'::jsonb, 'explicit', 'household', 'explicit', false, 'shared', $2);`,
        [HH_A, USER_OWNER],
      );

      // FHS versionamento preservando histórico (C18)
      await db.query(
        `INSERT INTO public.financial_health_scores
          (household_id, period_year, period_month, engine_version, score, status, coverage_ratio, stabilization_stage, visibility, owner_user_id)
         VALUES
          ($1, 2026, 11, 'fhe-v1.0.0', 74, 'regular', 0.92, 'seguranca', 'shared', $2),
          ($1, 2026, 11, 'fhe-v2.0.0', 78, 'regular', 0.92, 'seguranca', 'shared', $2);`,
        [HH_A, USER_OWNER],
      );

      const fhsRows = await db.query<{ engine_version: string; score: number }>(
        `SELECT engine_version, score FROM public.financial_health_scores
         WHERE household_id = $1 AND period_year = 2026 AND period_month = 11
         ORDER BY engine_version ASC;`,
        [HH_A],
      );
      expect(fhsRows.rows).toEqual([
        { engine_version: "fhe-v1.0.0", score: 74 },
        { engine_version: "fhe-v2.0.0", score: 78 },
      ]);

      // Idempotência em financial_patterns (C17)
      await db.query(
        `INSERT INTO public.financial_patterns
          (household_id, pattern_type, normalized_merchant, category_id, frequency, average_cents, idempotency_key, visibility, owner_user_id)
         VALUES ($1, 'recurring_expense', 'STREAMING PLUS', $2, 'monthly', 4990, 'pat-streaming-monthly', 'shared', $3);`,
        [HH_A, categoryAId, USER_OWNER],
      );
    });

    // Duplicata em outra transação confirma que o commit anterior persistiu e UNIQUE barra reprocessamento duplo
    await asUser(USER_OWNER, async () => {
      await expect(
        db.query(
          `INSERT INTO public.financial_patterns
            (household_id, pattern_type, normalized_merchant, category_id, frequency, average_cents, idempotency_key, visibility, owner_user_id)
           VALUES ($1, 'recurring_expense', 'STREAMING PLUS', $2, 'monthly', 4990, 'pat-streaming-monthly', 'shared', $3);`,
          [HH_A, categoryAId, USER_OWNER],
        ),
      ).rejects.toThrow();
    });
  });

  it("isolates private financial memory, recommendations, and FHS from partner and cross-household (C12 & C20)", async () => {
    let privateRecId = "";
    let sharedOppId = "";
    let sharedRecId = "";

    await asUser(USER_OWNER, async () => {
      await db.query(
        `INSERT INTO public.financial_preferences
          (household_id, preference_key, preference_value, source, scope_type, confidence_status, is_inferred, visibility, owner_user_id)
         VALUES ($1, 'private_budget_cap', '"150000"'::jsonb, 'explicit', 'user', 'explicit', false, 'private', $2);`,
        [HH_A, USER_OWNER],
      );

      const recPriv = await db.query<{ id: string }>(
        `INSERT INTO public.recommendations
          (household_id, source_engine, priority_tier, priority_score, dedup_key, title, summary, valid_until, visibility, owner_user_id)
         VALUES ($1, 'sie', 'intermediate', 80, 'rec-private-only', 'Revisar gasto pessoal', 'Resumo privado', '2026-12-31', 'private', $2)
         RETURNING id;`,
        [HH_A, USER_OWNER],
      );
      privateRecId = recPriv.rows[0]!.id;

      await db.query(
        `INSERT INTO public.financial_health_scores
          (household_id, period_year, period_month, engine_version, score, status, coverage_ratio, stabilization_stage, visibility, owner_user_id)
         VALUES ($1, 2026, 12, 'fhe-v1.0.0', NULL, 'unavailable', 0.35, 'conhecimento', 'private', $2);`,
        [HH_A, USER_OWNER],
      );

      const oppShared = await db.query<{ id: string }>(
        `INSERT INTO public.savings_opportunities
          (household_id, rule_id, category_id, overlap_group_id, title, period_start, period_end, monthly_potential_cents, annual_potential_cents, is_recurring, confidence, difficulty, qol_impact, suggested_action, valid_until, idempotency_key, visibility, owner_user_id)
         VALUES ($1, 'SIE_FLEXIBLE_FREQUENCY', $2, 'grp-delivery', 'Reorganizar delivery', '2026-10-01', '2026-11-30', 20000, 120000, true, 'medium', 'medium', 'minimal', 'Reduzir frequência semanal', '2026-12-31', 'opp-delivery-1', 'shared', $3)
         RETURNING id;`,
        [HH_A, categoryAId, USER_OWNER],
      );
      sharedOppId = oppShared.rows[0]!.id;

      const recShared = await db.query<{ id: string }>(
        `INSERT INTO public.recommendations
          (household_id, source_engine, priority_tier, priority_score, dedup_key, title, summary, valid_until, visibility, owner_user_id)
         VALUES ($1, 'sie', 'intermediate', 75, 'rec-delivery-shared', 'Reduzir delivery em R$ 200', 'Meta acelerada', '2026-12-31', 'shared', $2)
         RETURNING id;`,
        [HH_A, USER_OWNER],
      );
      sharedRecId = recShared.rows[0]!.id;

      const mission = await db.query<{ id: string }>(
        `INSERT INTO public.financial_missions
          (household_id, recommendation_id, goal_id, title, description, action_plan, due_date, priority, potential_impact_cents, visibility, owner_user_id)
         VALUES ($1, $2, $3, 'Planejar refeições da semana', 'Evitar pedidos de última hora', 'Definir cardápio domingo', '2026-12-20', 10, 20000, 'shared', $4)
         RETURNING id;`,
        [HH_A, sharedRecId, goalAId, USER_OWNER],
      );

      await db.query(
        `INSERT INTO public.savings_results
          (household_id, opportunity_id, mission_id, classification, potential_cents, observed_cents, difference_cents, compensated_by_other_categories, period_start, period_end, coverage_ratio, visibility, owner_user_id)
         VALUES ($1, $2, $3, 'unproven', 20000, 0, 20000, false, '2026-12-01', '2026-12-31', 0.40, 'shared', $4);`,
        [HH_A, sharedOppId, mission.rows[0]!.id, USER_OWNER],
      );
    });

    // Partner NÃO enxerga preferência privada, FHS privado nem recomendação privada
    await asUser(USER_PARTNER, async () => {
      const prefs = await db.query<{ preference_key: string }>(
        `SELECT preference_key FROM public.financial_preferences WHERE household_id = $1;`,
        [HH_A],
      );
      expect(prefs.rows.map((r) => r.preference_key)).toEqual(["protect_health"]);

      const recs = await db.query<{ id: string; dedup_key: string }>(
        `SELECT id, dedup_key FROM public.recommendations WHERE household_id = $1;`,
        [HH_A],
      );
      expect(recs.rows.map((r) => r.dedup_key)).toEqual(["rec-delivery-shared"]);

      const scores = await db.query<{ period_month: number; visibility: string }>(
        `SELECT period_month, visibility FROM public.financial_health_scores WHERE household_id = $1;`,
        [HH_A],
      );
      expect(scores.rows.every((s) => s.visibility === "shared")).toBe(true);
    });

    await asUser(USER_PARTNER, async () => {
      // Partner não consegue inserir feedback em recomendação privada de Owner
      await expect(
        db.query(
          `INSERT INTO public.recommendation_feedback (household_id, recommendation_id, action, data_fingerprint, actor_user_id)
           VALUES ($1, $2, 'rejected', 'fp-1', $3);`,
          [HH_A, privateRecId, USER_PARTNER],
        ),
      ).rejects.toThrow();
    });

    await asUser(USER_PARTNER, async () => {
      // Trigger impede roubo de ownership em recomendações compartilhadas
      await expect(
        db.query(
          `UPDATE public.recommendations SET visibility = 'private' WHERE id = $1;`,
          [sharedRecId],
        ),
      ).rejects.toThrow(/SECURITY_ERROR/);
    });

    // Viewer não pode gravar
    await asUser(USER_VIEWER, async () => {
      await expect(
        db.query(
          `INSERT INTO public.financial_patterns
            (household_id, pattern_type, normalized_merchant, idempotency_key, visibility, owner_user_id)
           VALUES ($1, 'anomaly', 'TESTE', 'pat-viewer', 'shared', $2);`,
          [HH_A, USER_VIEWER],
        ),
      ).rejects.toThrow();
    });

    // Outra família vê zero registros da Família A
    await asUser(USER_OTHER, async () => {
      const otherRecs = await db.query(`SELECT id FROM public.recommendations;`);
      expect(otherRecs.rows).toHaveLength(0);
    });
  });
});
