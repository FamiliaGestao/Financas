-- =============================================================================
-- VITA Finance — Release V1.0.0 Hardening, Bootstrap, Invites, Storage & Advisors Fix
-- =============================================================================
-- Regras aplicadas:
-- - Migração estritamente incremental (000001-000004 preservadas).
-- - Corrige search_path em trigger functions de vita_private.
-- - Elimina múltiplas políticas permissivas (FOR ALL -> INSERT/UPDATE/DELETE).
-- - Adiciona estado de onboarding em households, convites com código atômico,
--   bootstrap seguro de domicílio e bucket privado vita-receipts com RLS.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Hardening de search_path nas trigger functions de imutabilidade (000001)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION vita_private.prevent_ledger_posting_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'LEDGER_IMMUTABILITY_ERROR: ledger_postings are immutable; create a reversal entry instead';
END;
$$;

CREATE OR REPLACE FUNCTION vita_private.guard_journal_entry_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABILITY_ERROR: ledger_journal_entries cannot be deleted';
  END IF;

  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABILITY_ERROR: reversed journal entry % cannot be modified', OLD.id;
  END IF;

  IF NEW.status <> 'reversed'
     OR NEW.household_id <> OLD.household_id
     OR NEW.entry_date <> OLD.entry_date
     OR NEW.description <> OLD.description
     OR NEW.event_type <> OLD.event_type
     OR NEW.posted_by <> OLD.posted_by
     OR NEW.owner_user_id <> OLD.owner_user_id
     OR NEW.visibility <> OLD.visibility THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABILITY_ERROR: only status transition posted -> reversed is allowed on ledger_journal_entries';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION vita_private.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_LOG_IMMUTABLE: audit_logs cannot be updated or deleted';
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Substituição de políticas FOR ALL por INSERT/UPDATE/DELETE explícitos
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS ai_quota_configs_write ON public.ai_quota_configs;
CREATE POLICY ai_quota_configs_insert ON public.ai_quota_configs
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_manage_household(household_id) AND owner_user_id = (SELECT auth.uid()));
CREATE POLICY ai_quota_configs_update ON public.ai_quota_configs
  FOR UPDATE TO authenticated
  USING (vita_private.can_manage_household(household_id))
  WITH CHECK (vita_private.can_manage_household(household_id));
CREATE POLICY ai_quota_configs_delete ON public.ai_quota_configs
  FOR DELETE TO authenticated
  USING (vita_private.can_manage_household(household_id));

DROP POLICY IF EXISTS budget_categories_write ON public.budget_categories;
CREATE POLICY budget_categories_insert ON public.budget_categories
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id));
CREATE POLICY budget_categories_update ON public.budget_categories
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id))
  WITH CHECK (vita_private.can_write_household(household_id));
CREATE POLICY budget_categories_delete ON public.budget_categories
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id));

DROP POLICY IF EXISTS cc_overrides_write ON public.credit_card_cycle_overrides;
CREATE POLICY cc_overrides_insert ON public.credit_card_cycle_overrides
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id));
CREATE POLICY cc_overrides_update ON public.credit_card_cycle_overrides
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id))
  WITH CHECK (vita_private.can_write_household(household_id));
CREATE POLICY cc_overrides_delete ON public.credit_card_cycle_overrides
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id));

DROP POLICY IF EXISTS notification_prefs_write ON public.notification_preferences;
CREATE POLICY notification_prefs_insert ON public.notification_preferences
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.is_household_member(household_id) AND user_id = (SELECT auth.uid()));
CREATE POLICY notification_prefs_update ON public.notification_preferences
  FOR UPDATE TO authenticated
  USING (vita_private.is_household_member(household_id) AND user_id = (SELECT auth.uid()))
  WITH CHECK (vita_private.is_household_member(household_id) AND user_id = (SELECT auth.uid()));
CREATE POLICY notification_prefs_delete ON public.notification_preferences
  FOR DELETE TO authenticated
  USING (vita_private.is_household_member(household_id) AND user_id = (SELECT auth.uid()));

-- -----------------------------------------------------------------------------
-- 3. Evolução de households (Onboarding persistente remoto) & Convites Familiares
-- -----------------------------------------------------------------------------
ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS essential_monthly_estimate_cents bigint,
  ADD COLUMN IF NOT EXISTS essential_data_status text NOT NULL DEFAULT 'unknown'
    CHECK (essential_data_status IN ('confirmed', 'estimated', 'unknown', 'not_applicable')),
  ADD COLUMN IF NOT EXISTS desired_standard_monthly_cents bigint,
  ADD COLUMN IF NOT EXISTS has_confirmed_no_debts boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.household_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  invite_code text NOT NULL UNIQUE CHECK (length(trim(invite_code)) >= 8),
  email text,
  display_name text NOT NULL CHECK (length(trim(display_name)) >= 1),
  role text NOT NULL CHECK (role IN ('partner', 'member', 'viewer')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  invited_by uuid NOT NULL REFERENCES auth.users(id),
  accepted_by uuid REFERENCES auth.users(id),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS household_invitations_household_idx
  ON public.household_invitations (household_id, status);

REVOKE ALL ON public.household_invitations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.household_invitations TO authenticated;

ALTER TABLE public.household_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_invitations FORCE ROW LEVEL SECURITY;

CREATE POLICY household_invitations_select ON public.household_invitations
  FOR SELECT TO authenticated
  USING (vita_private.can_manage_household(household_id));

CREATE POLICY household_invitations_insert ON public.household_invitations
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_manage_household(household_id)
    AND invited_by = (SELECT auth.uid())
  );

CREATE POLICY household_invitations_update ON public.household_invitations
  FOR UPDATE TO authenticated
  USING (vita_private.can_manage_household(household_id))
  WITH CHECK (vita_private.can_manage_household(household_id));

-- -----------------------------------------------------------------------------
-- 4. RPCs Transacionais de Bootstrap, Convite e Gestão de Papéis
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vita_bootstrap_user_household(
  p_display_name text DEFAULT 'Titular',
  p_household_name text DEFAULT 'Minha Família'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_household_id uuid;
  v_display text := COALESCE(NULLIF(trim(p_display_name), ''), 'Titular');
  v_hh_name text := COALESCE(NULLIF(trim(p_household_name), ''), 'Minha Família');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED: authenticated user is required';
  END IF;

  INSERT INTO public.profiles (id, full_name, ai_consent_enabled)
  VALUES (v_uid, v_display, false)
  ON CONFLICT (id) DO NOTHING;

  SELECT hm.household_id INTO v_household_id
  FROM public.household_members hm
  WHERE hm.user_id = v_uid AND hm.status = 'active'
  ORDER BY hm.created_at ASC
  LIMIT 1;

  IF v_household_id IS NULL THEN
    INSERT INTO public.households (name, currency, created_by, onboarding_stage)
    VALUES (v_hh_name, 'BRL', v_uid, 'started')
    RETURNING id INTO v_household_id;

    INSERT INTO public.household_members (household_id, user_id, display_name, role, status)
    VALUES (v_household_id, v_uid, v_display, 'owner', 'active');
  END IF;

  -- Contas nominais contábeis obrigatórias do ledger
  IF NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE household_id = v_household_id AND account_type = 'INCOME_NOMINAL') THEN
    INSERT INTO public.ledger_accounts (household_id, name, account_type, visibility, owner_user_id)
    VALUES (v_household_id, 'Receitas Nominais', 'INCOME_NOMINAL', 'shared', v_uid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE household_id = v_household_id AND account_type = 'EXPENSE_NOMINAL') THEN
    INSERT INTO public.ledger_accounts (household_id, name, account_type, visibility, owner_user_id)
    VALUES (v_household_id, 'Despesas Nominais', 'EXPENSE_NOMINAL', 'shared', v_uid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE household_id = v_household_id AND account_type = 'EQUITY_OPENING') THEN
    INSERT INTO public.ledger_accounts (household_id, name, account_type, visibility, owner_user_id)
    VALUES (v_household_id, 'Saldos Iniciais / PL', 'EQUITY_OPENING', 'shared', v_uid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE household_id = v_household_id AND account_type = 'CLEARING') THEN
    INSERT INTO public.ledger_accounts (household_id, name, account_type, visibility, owner_user_id)
    VALUES (v_household_id, 'Transferências e Compensação', 'CLEARING', 'shared', v_uid);
  END IF;

  -- Categorias padrão do domicílio (idempotente)
  INSERT INTO public.categories (household_id, name, kind, management_class, is_protected, is_system)
  VALUES
    (v_household_id, 'Moradia', 'expense', 'essential', true, true),
    (v_household_id, 'Alimentação / Supermercado', 'expense', 'essential', true, true),
    (v_household_id, 'Saúde', 'expense', 'essential', true, true),
    (v_household_id, 'Transporte', 'expense', 'essential', false, true),
    (v_household_id, 'Educação', 'expense', 'essential', true, true),
    (v_household_id, 'Utilidades e Contas', 'expense', 'essential', true, true),
    (v_household_id, 'Restaurantes e Delivery', 'expense', 'flexible', false, true),
    (v_household_id, 'Assinaturas e Serviços', 'expense', 'adjustable', false, true),
    (v_household_id, 'Lazer e Viagens', 'expense', 'flexible', false, true),
    (v_household_id, 'Compras e Vestuário', 'expense', 'flexible', false, true),
    (v_household_id, 'Manutenção e Casa', 'expense', 'adjustable', false, true),
    (v_household_id, 'Impostos e Taxas', 'expense', 'essential', false, true),
    (v_household_id, 'Salário', 'income', 'essential', true, true),
    (v_household_id, 'Renda Extra', 'income', 'flexible', false, true),
    (v_household_id, 'Reembolsos', 'income', 'extraordinary', false, true)
  ON CONFLICT DO NOTHING;

  -- Configuração padrão de cota de IA (consentimento familiar desligado por padrão)
  INSERT INTO public.ai_quota_configs (
    household_id, monthly_budget_usd_micros, monthly_call_limit, per_operation_max_tokens, is_enabled, family_consent_granted, owner_user_id
  )
  VALUES (v_household_id, 500000, 120, 4096, false, false, v_uid)
  ON CONFLICT (household_id) DO NOTHING;

  RETURN v_household_id;
END;
$$;

REVOKE ALL ON FUNCTION public.vita_bootstrap_user_household(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vita_bootstrap_user_household(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.vita_accept_household_invite(
  p_invite_code text,
  p_display_name text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_inv public.household_invitations%ROWTYPE;
  v_final_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED: authenticated user is required';
  END IF;

  SELECT * INTO v_inv
  FROM public.household_invitations
  WHERE invite_code = trim(p_invite_code)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND: convite inexistente';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'INVITE_INVALID_STATUS: convite já utilizado ou revogado';
  END IF;

  IF v_inv.expires_at <= now() THEN
    UPDATE public.household_invitations SET status = 'expired' WHERE id = v_inv.id;
    RAISE EXCEPTION 'INVITE_EXPIRED: convite expirado';
  END IF;

  v_final_name := COALESCE(NULLIF(trim(p_display_name), ''), v_inv.display_name);

  INSERT INTO public.profiles (id, full_name, ai_consent_enabled)
  VALUES (v_uid, v_final_name, false)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.household_members (
    household_id, user_id, display_name, role, status, invited_by
  )
  VALUES (
    v_inv.household_id, v_uid, v_final_name, v_inv.role, 'active', v_inv.invited_by
  )
  ON CONFLICT (household_id, user_id) DO UPDATE
    SET role = EXCLUDED.role,
        status = 'active',
        display_name = EXCLUDED.display_name,
        updated_at = now();

  UPDATE public.household_invitations
  SET status = 'accepted', accepted_by = v_uid, accepted_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.audit_logs (household_id, actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_inv.household_id,
    v_uid,
    'household.invite_accepted',
    'household_invitation',
    v_inv.id,
    jsonb_build_object('role', v_inv.role)
  );

  RETURN v_inv.household_id;
END;
$$;

REVOKE ALL ON FUNCTION public.vita_accept_household_invite(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vita_accept_household_invite(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.vita_update_member_role(
  p_household_id uuid,
  p_member_id uuid,
  p_role text,
  p_status text DEFAULT 'active'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_target public.household_members%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT vita_private.can_manage_household(p_household_id) THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: somente owner ou partner pode gerenciar integrantes';
  END IF;

  IF p_role NOT IN ('partner', 'member', 'viewer') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: papel inválido para alteração';
  END IF;

  IF p_status NOT IN ('active', 'revoked') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: status inválido';
  END IF;

  SELECT * INTO v_target
  FROM public.household_members
  WHERE id = p_member_id AND household_id = p_household_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND';
  END IF;

  IF v_target.role = 'owner' THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: não é permitido rebaixar ou revogar o titular';
  END IF;

  IF v_target.user_id = v_uid AND p_status = 'revoked' THEN
    RAISE EXCEPTION 'AUTH_FORBIDDEN: não é permitido revogar o próprio acesso';
  END IF;

  UPDATE public.household_members
  SET role = p_role,
      status = p_status,
      updated_at = now()
  WHERE id = p_member_id;

  INSERT INTO public.audit_logs (household_id, actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (
    p_household_id,
    v_uid,
    'household.member_updated',
    'household_member',
    p_member_id,
    jsonb_build_object('role', p_role, 'status', p_status)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.vita_update_member_role(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vita_update_member_role(uuid, uuid, text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Storage Privado para Comprovantes / Anexos (Condicional se schema storage existir)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'vita-receipts',
      'vita-receipts',
      false,
      2097152,
      ARRAY['text/csv', 'application/x-ofx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/json', 'application/pdf']
    )
    ON CONFLICT (id) DO NOTHING;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'vita_receipts_select'
    ) THEN
      CREATE POLICY vita_receipts_select ON storage.objects
        FOR SELECT TO authenticated
        USING (
          bucket_id = 'vita-receipts'
          AND (storage.foldername(name))[1] IS NOT NULL
          AND vita_private.is_household_member(((storage.foldername(name))[1])::uuid)
        );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'vita_receipts_insert'
    ) THEN
      CREATE POLICY vita_receipts_insert ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (
          bucket_id = 'vita-receipts'
          AND (storage.foldername(name))[1] IS NOT NULL
          AND vita_private.can_write_household(((storage.foldername(name))[1])::uuid)
        );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'vita_receipts_delete'
    ) THEN
      CREATE POLICY vita_receipts_delete ON storage.objects
        FOR DELETE TO authenticated
        USING (
          bucket_id = 'vita-receipts'
          AND (storage.foldername(name))[1] IS NOT NULL
          AND vita_private.can_write_household(((storage.foldername(name))[1])::uuid)
        );
    END IF;
  END IF;
END $$;
