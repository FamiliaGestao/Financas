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
  `;
}

describe("Migration 000005 — Release Hardening, Bootstrap, Invites & Role Revocation (PostgreSQL 17)", () => {
  let db: PGlite;
  const ownerId = "aaaaaaaa-0000-4000-8000-000000000001";
  const partnerId = "bbbbbbbb-0000-4000-8000-000000000002";
  const outsiderId = "cccccccc-0000-4000-8000-000000000003";

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(authShimSql());
    await db.exec(loadMigration("20261207000001_vita_core_schema.sql"));
    await db.exec(loadMigration("20261207000002_vita_planning_schema.sql"));
    await db.exec(loadMigration("20261207000003_vita_intelligence_schema.sql"));
    await db.exec(loadMigration("20261207000004_vita_copilot_and_parity_schema.sql"));
    await db.exec(loadMigration("20261207000005_vita_release_hardening.sql"));

    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES
        ('${ownerId}', 'owner@release.test'),
        ('${partnerId}', 'partner@release.test'),
        ('${outsiderId}', 'outsider@release.test');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it("executa vita_bootstrap_user_household de forma idempotente e cria contas nominais, categorias e cota de IA", async () => {
    await db.exec(`SET ROLE authenticated;`);
    await db.exec(`SET request.jwt.claim.sub = '${ownerId}';`);
    const first = await db.query<{ id: string }>(
      `SELECT public.vita_bootstrap_user_household('Titular Alpha', 'Família Alpha') AS id;`,
    );
    const second = await db.query<{ id: string }>(
      `SELECT public.vita_bootstrap_user_household('Titular Alpha', 'Família Alpha') AS id;`,
    );
    const hhId = first.rows[0]!.id;
    expect(second.rows[0]!.id).toBe(hhId);

    const ledgerNominal = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.ledger_accounts WHERE household_id = $1;`,
      [hhId],
    );
    expect(Number(ledgerNominal.rows[0]!.cnt)).toBe(4);

    const cats = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.categories WHERE household_id = $1;`,
      [hhId],
    );
    expect(Number(cats.rows[0]!.cnt)).toBeGreaterThanOrEqual(15);

    const quota = await db.query<{ is_enabled: boolean; family_consent_granted: boolean }>(
      `SELECT is_enabled, family_consent_granted FROM public.ai_quota_configs WHERE household_id = $1;`,
      [hhId],
    );
    expect(quota.rows[0]).toEqual({ is_enabled: false, family_consent_granted: false });
    await db.exec(`RESET ROLE;`);
  });

  it("permite convite atômico via vita_accept_household_invite, alteração/revogação de papel e bloqueia acesso cross-family", async () => {
    await db.exec(`SET request.jwt.claim.sub = '${ownerId}';`);
    const hhRes = await db.query<{ id: string }>(
      `SELECT household_id AS id FROM public.household_members WHERE user_id = '${ownerId}' LIMIT 1;`,
    );
    const hhId = hhRes.rows[0]!.id;

    await db.query(
      `INSERT INTO public.household_invitations (household_id, invite_code, display_name, role, invited_by)
       VALUES ($1, 'VITA-INV-2026', 'Parceiro Alpha', 'partner', $2);`,
      [hhId, ownerId],
    );

    // Parceiro aceita convite
    await db.exec(`SET request.jwt.claim.sub = '${partnerId}';`);
    const accepted = await db.query<{ hh: string }>(
      `SELECT public.vita_accept_household_invite('VITA-INV-2026', 'Parceiro Alpha') AS hh;`,
    );
    expect(accepted.rows[0]!.hh).toBe(hhId);

    // Segundo uso do mesmo convite falha
    await expect(
      db.query(`SELECT public.vita_accept_household_invite('VITA-INV-2026', 'Outro')`),
    ).rejects.toThrow(/INVITE_INVALID_STATUS/);

    // Owner altera parceiro para viewer e depois revoga
    await db.exec(`SET request.jwt.claim.sub = '${ownerId}';`);
    const memberRow = await db.query<{ id: string }>(
      `SELECT id FROM public.household_members WHERE household_id = $1 AND user_id = $2;`,
      [hhId, partnerId],
    );
    const partnerMemberId = memberRow.rows[0]!.id;
    await db.query(`SELECT public.vita_update_member_role($1, $2, 'viewer', 'active');`, [
      hhId,
      partnerMemberId,
    ]);
    await db.query(`SELECT public.vita_update_member_role($1, $2, 'viewer', 'revoked');`, [
      hhId,
      partnerMemberId,
    ]);

    // Usuário revogado não enxerga linhas sob RLS
    await db.exec(`SET ROLE authenticated;`);
    await db.exec(`SET request.jwt.claim.sub = '${partnerId}';`);
    const afterRevoke = await db.query(`SELECT id FROM public.households WHERE id = $1;`, [hhId]);
    expect(afterRevoke.rows).toHaveLength(0);

    // Usuário de outra família também não enxerga
    await db.exec(`SET request.jwt.claim.sub = '${outsiderId}';`);
    const outsiderRead = await db.query(`SELECT id FROM public.households WHERE id = $1;`, [hhId]);
    expect(outsiderRead.rows).toHaveLength(0);
    await db.exec(`RESET ROLE;`);
  });
});
