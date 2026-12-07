-- =============================================================================
-- VITA Finance — Ciclo D (VITA COPILOT + GATE C+ PARITY) Incremental Schema
-- =============================================================================
-- Depende de: 000001, 000002 e 000003 (NÃO modificadas).
-- Entidades e RPCs:
--   - ai_quota_configs & ai_usage_ledger (controle de custos/concorrência)
--   - copilot_conversations & copilot_draft_actions (memória conversacional e propostas DraftAction)
--   - notifications & notification_preferences (central de notificações com privacidade)
--   - receipt_items (itens detalhados opcionais com normalização de unidades)
--   - RPC transacional vita_record_installment_purchase (compra parcelada atômica)
--   - RPC transacional vita_consume_ai_quota (cota de IA sob bloqueio FOR UPDATE)
--   - RPC transacional vita_apply_draft_action (aplicação idempotente e verificação de contexto)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Controle de Custos e Cotas de IA (ai_quota_configs, ai_usage_ledger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_quota_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL UNIQUE REFERENCES public.households(id) ON DELETE CASCADE,
  monthly_budget_usd_micros bigint NOT NULL DEFAULT 5000000 CHECK (monthly_budget_usd_micros >= 0),
  monthly_call_limit integer NOT NULL DEFAULT 250 CHECK (monthly_call_limit >= 0),
  per_operation_max_tokens integer NOT NULL DEFAULT 4096 CHECK (per_operation_max_tokens >= 256),
  is_enabled boolean NOT NULL DEFAULT false,
  family_consent_granted boolean NOT NULL DEFAULT false,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_usage_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id),
  model text NOT NULL CHECK (length(trim(model)) >= 1),
  provider text NOT NULL CHECK (length(trim(provider)) >= 1),
  feature text NOT NULL CHECK (length(trim(feature)) >= 1),
  calls_count integer NOT NULL DEFAULT 1 CHECK (calls_count >= 1),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_usd_micros bigint NOT NULL DEFAULT 0 CHECK (estimated_cost_usd_micros >= 0),
  billed_cost_usd_micros bigint CHECK (billed_cost_usd_micros IS NULL OR billed_cost_usd_micros >= 0),
  usage_month text NOT NULL CHECK (usage_month ~ '^\d{4}-\d{2}$'),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_usage_ledger_household_month_idx
  ON public.ai_usage_ledger (household_id, usage_month, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Conversas do Copiloto & Propostas Assistidas (DraftActions)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.copilot_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('shared', 'personal')),
  title text NOT NULL CHECK (length(trim(title)) >= 1),
  memory_enabled boolean NOT NULL DEFAULT true,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id)
);

CREATE TABLE IF NOT EXISTS public.copilot_draft_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  conversation_id uuid,
  action_type text NOT NULL CHECK (
    action_type IN (
      'budget_proposal',
      'category_rebalance',
      'expense_reduction_plan',
      'debt_payoff_plan',
      'reserve_plan',
      'goal_contribution_plan',
      'mission_activation'
    )
  ),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'applied', 'rejected', 'expired', 'stale')),
  title text NOT NULL CHECK (length(trim(title)) >= 1),
  current_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  proposed_change jsonb NOT NULL DEFAULT '{}'::jsonb,
  justification text NOT NULL,
  estimated_impact_cents bigint NOT NULL DEFAULT 0,
  risks jsonb NOT NULL DEFAULT '[]'::jsonb,
  assumptions jsonb NOT NULL DEFAULT '[]'::jsonb,
  consequences jsonb NOT NULL DEFAULT '[]'::jsonb,
  alternatives jsonb NOT NULL DEFAULT '[]'::jsonb,
  context_fingerprint text NOT NULL CHECK (length(trim(context_fingerprint)) >= 1),
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) >= 1),
  expires_at timestamptz NOT NULL,
  applied_by uuid REFERENCES auth.users(id),
  applied_at timestamptz,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, visibility, owner_user_id, idempotency_key),
  FOREIGN KEY (household_id, conversation_id)
    REFERENCES public.copilot_conversations(household_id, id) ON DELETE SET NULL
);

-- -----------------------------------------------------------------------------
-- 3. Central de Notificações Inteligentes & Preferências
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (
    event_type IN (
      'upcoming_due',
      'overdue_obligation',
      'cash_risk',
      'budget_near_limit',
      'card_statement',
      'goal_milestone',
      'mission_due',
      'savings_opportunity',
      'expense_creep',
      'monthly_closure'
    )
  ),
  priority text NOT NULL CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  title text NOT NULL CHECK (length(trim(title)) >= 1),
  body_safe_preview text NOT NULL,
  body_detail text NOT NULL,
  dedup_key text NOT NULL CHECK (length(trim(dedup_key)) >= 1),
  is_read boolean NOT NULL DEFAULT false,
  is_muted boolean NOT NULL DEFAULT false,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, visibility, owner_user_id, dedup_key)
);

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  quiet_hours_start smallint NOT NULL DEFAULT 22 CHECK (quiet_hours_start BETWEEN 0 AND 23),
  quiet_hours_end smallint NOT NULL DEFAULT 7 CHECK (quiet_hours_end BETWEEN 0 AND 23),
  frequency text NOT NULL DEFAULT 'immediate' CHECK (frequency IN ('immediate', 'daily_digest', 'weekly_digest')),
  min_priority text NOT NULL DEFAULT 'medium' CHECK (min_priority IN ('critical', 'high', 'medium', 'low')),
  hide_amounts_on_lock_screen boolean NOT NULL DEFAULT true,
  muted_event_types jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, user_id)
);

-- -----------------------------------------------------------------------------
-- 4. Itens de Cupom / Consumo Detalhado (Opcional — Seção 19)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.receipt_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  transaction_id uuid,
  merchant_normalized text NOT NULL CHECK (length(trim(merchant_normalized)) >= 1),
  product_name text NOT NULL CHECK (length(trim(product_name)) >= 1),
  quantity numeric(12, 4) NOT NULL CHECK (quantity > 0),
  raw_unit text NOT NULL,
  normalized_unit text NOT NULL CHECK (normalized_unit IN ('g', 'ml', 'un')),
  normalized_quantity numeric(12, 4) NOT NULL CHECK (normalized_quantity > 0),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  total_price_cents bigint NOT NULL CHECK (total_price_cents >= 0),
  discount_cents bigint NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  purchase_date date NOT NULL,
  category_id uuid,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (household_id, transaction_id)
    REFERENCES public.transactions(household_id, id) ON DELETE SET NULL,
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE SET NULL
);

-- -----------------------------------------------------------------------------
-- 5. Triggers de Proteção de Ownership
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_ai_quota_configs_ownership
  BEFORE UPDATE ON public.ai_quota_configs
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_copilot_conversations_ownership
  BEFORE UPDATE ON public.copilot_conversations
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_copilot_draft_actions_ownership
  BEFORE UPDATE ON public.copilot_draft_actions
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_notifications_ownership
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

-- -----------------------------------------------------------------------------
-- 6. Grants Mínimos & RLS (ENABLE + FORCE)
-- -----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE ON public.ai_quota_configs TO authenticated;
GRANT SELECT ON public.ai_usage_ledger TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.copilot_conversations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.copilot_draft_actions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notification_preferences TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.receipt_items TO authenticated;

ALTER TABLE public.ai_quota_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_quota_configs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_ledger FORCE ROW LEVEL SECURITY;
ALTER TABLE public.copilot_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.copilot_conversations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.copilot_draft_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.copilot_draft_actions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences FORCE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_items FORCE ROW LEVEL SECURITY;

CREATE POLICY ai_quota_configs_select ON public.ai_quota_configs
  FOR SELECT TO authenticated
  USING (vita_private.is_household_member(household_id));

CREATE POLICY ai_quota_configs_write ON public.ai_quota_configs
  FOR ALL TO authenticated
  USING (vita_private.can_manage_household(household_id))
  WITH CHECK (vita_private.can_manage_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY ai_usage_ledger_select ON public.ai_usage_ledger
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY copilot_conversations_select ON public.copilot_conversations
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY copilot_conversations_insert ON public.copilot_conversations
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY copilot_conversations_update ON public.copilot_conversations
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY copilot_conversations_delete ON public.copilot_conversations
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY copilot_draft_actions_select ON public.copilot_draft_actions
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY copilot_draft_actions_insert ON public.copilot_draft_actions
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY copilot_draft_actions_update ON public.copilot_draft_actions
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY notifications_insert ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY notifications_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY notification_prefs_select ON public.notification_preferences
  FOR SELECT TO authenticated
  USING (vita_private.is_household_member(household_id) AND user_id = (SELECT auth.uid()));

CREATE POLICY notification_prefs_write ON public.notification_preferences
  FOR ALL TO authenticated
  USING (vita_private.is_household_member(household_id) AND user_id = (SELECT auth.uid()))
  WITH CHECK (vita_private.is_household_member(household_id) AND user_id = (SELECT auth.uid()));

CREATE POLICY receipt_items_select ON public.receipt_items
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY receipt_items_insert ON public.receipt_items
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY receipt_items_delete ON public.receipt_items
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

-- -----------------------------------------------------------------------------
-- 7. RPCs Transacionais (Seções 4.3, 13 e 17 + Casos D03, D07, D08, D19)
-- -----------------------------------------------------------------------------

-- 7.1 Compra parcelada atômica (Evento + Ledger + Parcelas + Faturas)
CREATE OR REPLACE FUNCTION public.vita_record_installment_purchase(
  p_household_id uuid,
  p_credit_card_id uuid,
  p_expense_ledger_account_id uuid,
  p_category_id uuid,
  p_description text,
  p_amount_cents bigint,
  p_purchase_date date,
  p_installment_count integer,
  p_idempotency_key text DEFAULT NULL,
  p_visibility text DEFAULT 'shared'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_card public.credit_cards%ROWTYPE;
  v_existing_tx uuid;
  v_entry_id uuid;
  v_tx_id uuid;
  v_base_cents bigint;
  v_rem_cents bigint;
  v_inst_cents bigint;
  v_idx integer;
  v_cycle_start date;
  v_cycle_year smallint;
  v_cycle_month smallint;
  v_closing_date date;
  v_due_date date;
  v_stmt_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT vita_private.can_write_household(p_household_id) THEN RAISE EXCEPTION 'FORBIDDEN_HOUSEHOLD_WRITE'; END IF;
  IF p_amount_cents <= 0 THEN RAISE EXCEPTION 'AMOUNT_MUST_BE_POSITIVE'; END IF;
  IF p_installment_count < 1 OR p_installment_count > 120 THEN RAISE EXCEPTION 'INVALID_INSTALLMENT_COUNT'; END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_tx
    FROM public.transactions
    WHERE household_id = p_household_id AND idempotency_key = p_idempotency_key;
    IF v_existing_tx IS NOT NULL THEN
      RETURN v_existing_tx;
    END IF;
  END IF;

  SELECT * INTO v_card
  FROM public.credit_cards
  WHERE id = p_credit_card_id AND household_id = p_household_id;

  IF v_card.id IS NULL THEN
    RAISE EXCEPTION 'CARD_NOT_FOUND';
  END IF;

  -- Contabilização integral na compra (Seção 18: full_on_purchase)
  v_entry_id := public.vita_post_journal_entry(
    p_household_id,
    p_purchase_date,
    p_description,
    'card_purchase',
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', p_expense_ledger_account_id, 'amount_cents', p_amount_cents),
      jsonb_build_object('ledger_account_id', v_card.liability_ledger_account_id, 'amount_cents', -p_amount_cents)
    ),
    CASE WHEN p_idempotency_key IS NOT NULL THEN 'je-' || p_idempotency_key ELSE NULL END,
    p_visibility
  );

  INSERT INTO public.transactions (
    household_id, idempotency_key, kind, status, description, amount_cents,
    purchase_date, payment_method, credit_card_id, category_id, journal_entry_id,
    installment_count, visibility, owner_user_id, created_by
  )
  VALUES (
    p_household_id, p_idempotency_key, 'card_purchase', 'posted', p_description, p_amount_cents,
    p_purchase_date, 'credit_card', p_credit_card_id, p_category_id, v_entry_id,
    p_installment_count::smallint, p_visibility, v_uid, v_uid
  )
  RETURNING id INTO v_tx_id;

  v_base_cents := p_amount_cents / p_installment_count;
  v_rem_cents := p_amount_cents % p_installment_count;

  -- Ciclo inicial: se comprou após o closing_day, vai para o próximo mês
  v_cycle_start := date_trunc('month', p_purchase_date)::date;
  IF EXTRACT(DAY FROM p_purchase_date)::integer > v_card.closing_day THEN
    v_cycle_start := (v_cycle_start + interval '1 month')::date;
  END IF;

  FOR v_idx IN 1..p_installment_count LOOP
    v_inst_cents := CASE WHEN v_idx = 1 THEN v_base_cents + v_rem_cents ELSE v_base_cents END;
    v_closing_date := (v_cycle_start + make_interval(months => v_idx - 1))::date;
    v_cycle_year := EXTRACT(YEAR FROM v_closing_date)::smallint;
    v_cycle_month := EXTRACT(MONTH FROM v_closing_date)::smallint;

    v_closing_date := make_date(
      v_cycle_year::integer,
      v_cycle_month::integer,
      LEAST(v_card.closing_day::integer, EXTRACT(DAY FROM (date_trunc('month', v_closing_date) + interval '1 month - 1 day'))::integer)
    );
    v_due_date := (date_trunc('month', v_closing_date) +
      CASE WHEN v_card.due_day <= v_card.closing_day THEN interval '1 month' ELSE interval '0 month' END)::date;
    v_due_date := make_date(
      EXTRACT(YEAR FROM v_due_date)::integer,
      EXTRACT(MONTH FROM v_due_date)::integer,
      LEAST(v_card.due_day::integer, EXTRACT(DAY FROM (date_trunc('month', v_due_date) + interval '1 month - 1 day'))::integer)
    );

    INSERT INTO public.credit_card_statements (
      household_id, credit_card_id, cycle_year, cycle_month,
      closing_date, due_date, total_cents, visibility, owner_user_id
    )
    VALUES (
      p_household_id, p_credit_card_id, v_cycle_year, v_cycle_month,
      v_closing_date, v_due_date, v_inst_cents, p_visibility, v_uid
    )
    ON CONFLICT (credit_card_id, cycle_year, cycle_month)
    DO UPDATE SET total_cents = public.credit_card_statements.total_cents + EXCLUDED.total_cents,
                  updated_at = now()
    RETURNING id INTO v_stmt_id;

    INSERT INTO public.installments (
      household_id, transaction_id, credit_card_id, statement_id,
      installment_number, total_installments, amount_cents, due_date, status
    )
    VALUES (
      p_household_id, v_tx_id, p_credit_card_id, v_stmt_id,
      v_idx::smallint, p_installment_count::smallint, v_inst_cents, v_due_date,
      CASE WHEN v_idx = 1 THEN 'billed' ELSE 'scheduled' END
    );
  END LOOP;

  RETURN v_tx_id;
END;
$$;

-- 7.2 Consumo atômico de cota de IA sob lock FOR UPDATE (D03, D08, D19)
CREATE OR REPLACE FUNCTION public.vita_consume_ai_quota(
  p_household_id uuid,
  p_model text,
  p_provider text,
  p_feature text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_estimated_cost_usd_micros bigint,
  p_usage_month text,
  p_visibility text DEFAULT 'shared'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_cfg public.ai_quota_configs%ROWTYPE;
  v_used_calls integer := 0;
  v_used_cost bigint := 0;
  v_usage_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT vita_private.can_write_household(p_household_id) THEN RAISE EXCEPTION 'FORBIDDEN_HOUSEHOLD_WRITE'; END IF;

  SELECT * INTO v_cfg
  FROM public.ai_quota_configs
  WHERE household_id = p_household_id
  FOR UPDATE;

  IF v_cfg.id IS NULL OR NOT v_cfg.is_enabled OR NOT v_cfg.family_consent_granted THEN
    RAISE EXCEPTION 'AI_CONSENT_REQUIRED: consentimento familiar/cota desabilitada.';
  END IF;

  IF (p_input_tokens + p_output_tokens) > v_cfg.per_operation_max_tokens THEN
    RAISE EXCEPTION 'AI_OPERATION_TOKEN_LIMIT_EXCEEDED';
  END IF;

  SELECT COALESCE(SUM(calls_count), 0), COALESCE(SUM(estimated_cost_usd_micros), 0)
  INTO v_used_calls, v_used_cost
  FROM public.ai_usage_ledger
  WHERE household_id = p_household_id AND usage_month = p_usage_month;

  IF (v_used_calls + 1) > v_cfg.monthly_call_limit THEN
    RAISE EXCEPTION 'AI_QUOTA_EXCEEDED: limite mensal de chamadas atingido.';
  END IF;

  IF (v_used_cost + p_estimated_cost_usd_micros) > v_cfg.monthly_budget_usd_micros THEN
    RAISE EXCEPTION 'AI_QUOTA_EXCEEDED: teto financeiro mensal de IA atingido.';
  END IF;

  INSERT INTO public.ai_usage_ledger (
    household_id, actor_user_id, model, provider, feature,
    calls_count, input_tokens, output_tokens, estimated_cost_usd_micros,
    usage_month, visibility, owner_user_id
  )
  VALUES (
    p_household_id, v_uid, p_model, p_provider, p_feature,
    1, p_input_tokens, p_output_tokens, p_estimated_cost_usd_micros,
    p_usage_month, p_visibility, v_uid
  )
  RETURNING id INTO v_usage_id;

  RETURN v_usage_id;
END;
$$;

-- 7.3 Aplicação idempotente e segura de DraftAction com checagem de contexto (D06, D07)
CREATE OR REPLACE FUNCTION public.vita_apply_draft_action(
  p_household_id uuid,
  p_draft_id uuid,
  p_current_fingerprint text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_draft public.copilot_draft_actions%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT vita_private.can_write_household(p_household_id) THEN RAISE EXCEPTION 'FORBIDDEN_HOUSEHOLD_WRITE'; END IF;

  SELECT * INTO v_draft
  FROM public.copilot_draft_actions
  WHERE id = p_draft_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_draft.id IS NULL THEN
    RAISE EXCEPTION 'DRAFT_NOT_FOUND';
  END IF;
  IF v_draft.visibility = 'private' AND v_draft.owner_user_id <> v_uid THEN
    RAISE EXCEPTION 'FORBIDDEN_PRIVATE_DRAFT';
  END IF;
  IF v_draft.status = 'applied' THEN
    RETURN 'already_applied';
  END IF;
  IF v_draft.status <> 'pending' THEN
    RAISE EXCEPTION 'DRAFT_NOT_PENDING';
  END IF;
  IF now() > v_draft.expires_at THEN
    UPDATE public.copilot_draft_actions SET status = 'expired' WHERE id = v_draft.id;
    RAISE EXCEPTION 'DRAFT_EXPIRED';
  END IF;
  IF v_draft.context_fingerprint <> p_current_fingerprint THEN
    UPDATE public.copilot_draft_actions SET status = 'stale' WHERE id = v_draft.id;
    RAISE EXCEPTION 'STALE_PROPOSAL: contexto financeiro mudou após geração da proposta.';
  END IF;

  UPDATE public.copilot_draft_actions
  SET status = 'applied',
      applied_by = v_uid,
      applied_at = now()
  WHERE id = v_draft.id;

  INSERT INTO public.audit_logs (
    household_id, actor_user_id, action, entity_type, entity_id, reason, metadata
  )
  VALUES (
    p_household_id, v_uid, 'copilot.draft_action_applied', 'copilot_draft_actions',
    v_draft.id, v_draft.title, jsonb_build_object('action_type', v_draft.action_type)
  );

  RETURN 'applied';
END;
$$;

REVOKE ALL ON FUNCTION public.vita_record_installment_purchase(uuid, uuid, uuid, uuid, text, bigint, date, integer, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vita_consume_ai_quota(uuid, text, text, text, integer, integer, bigint, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vita_apply_draft_action(uuid, uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.vita_record_installment_purchase(uuid, uuid, uuid, uuid, text, bigint, date, integer, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vita_consume_ai_quota(uuid, text, text, text, integer, integer, bigint, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vita_apply_draft_action(uuid, uuid, text) TO authenticated;
