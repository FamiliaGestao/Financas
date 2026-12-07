-- =============================================================================
-- VITA Finance — Ciclo B (VITA PLANNING) Incremental Schema
-- =============================================================================
-- Depende de: 20261207000001_vita_core_schema.sql (NÃO modificada).
-- Entidades:
-- - Orçamentos & Envelopes (budgets, budget_categories, seasonal_events)
-- - Dívidas & Pagamentos (debts, debt_payments)
-- - Evolução Patrimonial (assets, asset_valuations)
-- - Simulador & Podemos Comprar (simulation_scenarios, purchase_evaluations)
-- - Importação CSV idempotente (import_batches)
-- - Fechamento Mensal versionado (monthly_closures)
-- - Preparação Ciclo C (financial_snapshots, financial_preferences)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Orçamentos, Envelopes e Eventos Sazonais
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  period_type text NOT NULL CHECK (period_type IN ('monthly', 'quarterly', 'annual')),
  period_year smallint NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month smallint CHECK (period_month IS NULL OR (period_month BETWEEN 1 AND 12)),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'superseded')),
  planned_income_cents bigint NOT NULL DEFAULT 0 CHECK (planned_income_cents >= 0),
  safety_margin_cents bigint NOT NULL DEFAULT 0 CHECK (safety_margin_cents >= 0),
  notes text,
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamptz,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  UNIQUE (household_id, period_type, period_year, period_month, version, owner_user_id, visibility)
);

CREATE INDEX IF NOT EXISTS budgets_household_period_idx
  ON public.budgets (household_id, period_year, period_month, status);

CREATE TABLE IF NOT EXISTS public.budget_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  budget_id uuid NOT NULL,
  category_id uuid NOT NULL,
  envelope_name text NOT NULL CHECK (length(trim(envelope_name)) >= 1),
  planned_cents bigint NOT NULL DEFAULT 0 CHECK (planned_cents >= 0),
  is_seasonal_provision boolean NOT NULL DEFAULT false,
  is_continuous boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (budget_id, category_id),
  FOREIGN KEY (household_id, budget_id)
    REFERENCES public.budgets(household_id, id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS budget_categories_budget_idx
  ON public.budget_categories (budget_id);

CREATE TABLE IF NOT EXISTS public.seasonal_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  category_id uuid,
  expected_month smallint NOT NULL CHECK (expected_month BETWEEN 1 AND 12),
  expected_amount_cents bigint NOT NULL CHECK (expected_amount_cents > 0),
  monthly_provision_cents bigint NOT NULL CHECK (monthly_provision_cents >= 0),
  recurrence_kind text NOT NULL DEFAULT 'annual' CHECK (recurrence_kind IN ('annual', 'one_time')),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS seasonal_events_household_idx
  ON public.seasonal_events (household_id, expected_month);

-- -----------------------------------------------------------------------------
-- 2. Gestão de Dívidas e Financiamentos
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.debts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  creditor text NOT NULL CHECK (length(trim(creditor)) >= 1),
  debt_type text NOT NULL CHECK (
    debt_type IN ('loan', 'financing', 'card_revolving', 'installment_renegotiation', 'overdraft', 'other')
  ),
  original_amount_cents bigint CHECK (original_amount_cents IS NULL OR original_amount_cents >= 0),
  current_balance_cents bigint NOT NULL CHECK (current_balance_cents >= 0),
  monthly_interest_rate_bps integer CHECK (monthly_interest_rate_bps IS NULL OR monthly_interest_rate_bps >= 0),
  annual_cet_bps integer CHECK (annual_cet_bps IS NULL OR annual_cet_bps >= 0),
  total_installments smallint CHECK (total_installments IS NULL OR total_installments >= 1),
  remaining_installments smallint CHECK (remaining_installments IS NULL OR remaining_installments >= 0),
  installment_amount_cents bigint CHECK (installment_amount_cents IS NULL OR installment_amount_cents >= 0),
  due_day smallint CHECK (due_day IS NULL OR (due_day BETWEEN 1 AND 31)),
  informed_payoff_cents bigint CHECK (informed_payoff_cents IS NULL OR informed_payoff_cents >= 0),
  contract_terms text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'renegotiated', 'paid_off', 'paused')),
  data_status text NOT NULL DEFAULT 'confirmed' CHECK (data_status IN ('confirmed', 'estimated', 'unknown', 'not_applicable')),
  liability_ledger_account_id uuid,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, liability_ledger_account_id)
    REFERENCES public.ledger_accounts(household_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS debts_household_status_idx
  ON public.debts (household_id, status);

CREATE TABLE IF NOT EXISTS public.debt_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  debt_id uuid NOT NULL,
  account_id uuid NOT NULL,
  payment_date date NOT NULL,
  principal_cents bigint NOT NULL DEFAULT 0 CHECK (principal_cents >= 0),
  interest_and_fees_cents bigint NOT NULL DEFAULT 0 CHECK (interest_and_fees_cents >= 0),
  journal_entry_id uuid,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (principal_cents + interest_and_fees_cents > 0),
  FOREIGN KEY (household_id, debt_id)
    REFERENCES public.debts(household_id, id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, journal_entry_id)
    REFERENCES public.ledger_journal_entries(household_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS debt_payments_debt_idx
  ON public.debt_payments (debt_id, payment_date DESC);

-- -----------------------------------------------------------------------------
-- 3. Evolução Patrimonial (Ativos e Avaliações)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  asset_type text NOT NULL CHECK (asset_type IN ('real_estate', 'vehicle', 'financial_investment', 'equipment', 'other')),
  current_valuation_cents bigint NOT NULL CHECK (current_valuation_cents >= 0),
  valuation_date date NOT NULL,
  valuation_source text NOT NULL CHECK (length(trim(valuation_source)) >= 1),
  valuation_method text NOT NULL DEFAULT 'manual_informed'
    CHECK (valuation_method IN ('market_reference', 'fipe', 'appraisal', 'purchase_cost', 'manual_informed')),
  is_estimated boolean NOT NULL DEFAULT true,
  monthly_maintenance_cents bigint NOT NULL DEFAULT 0 CHECK (monthly_maintenance_cents >= 0),
  linked_debt_id uuid,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, linked_debt_id)
    REFERENCES public.debts(household_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS assets_household_idx
  ON public.assets (household_id, asset_type);

CREATE TABLE IF NOT EXISTS public.asset_valuations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL,
  valuation_cents bigint NOT NULL CHECK (valuation_cents >= 0),
  valuation_date date NOT NULL,
  source text NOT NULL,
  method text NOT NULL,
  is_estimated boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (household_id, asset_id)
    REFERENCES public.assets(household_id, id) ON DELETE CASCADE
);

-- -----------------------------------------------------------------------------
-- 4. Simulador "E se?" e Avaliações "Podemos comprar?"
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.simulation_scenarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  scenario_type text NOT NULL CHECK (
    scenario_type IN (
      'installment_purchase',
      'cash_purchase',
      'income_loss',
      'income_increase',
      'debt_payoff',
      'expense_reduction',
      'travel',
      'emergency',
      'new_financing',
      'goal_contribution_increase'
    )
  ),
  parameters jsonb NOT NULL,
  result_snapshot jsonb NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  item_name text NOT NULL CHECK (length(trim(item_name)) >= 1),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('pix', 'debit', 'credit_card', 'cash', 'boleto', 'transfer', 'other')),
  installment_count smallint NOT NULL DEFAULT 1 CHECK (installment_count BETWEEN 1 AND 120),
  urgency text NOT NULL CHECK (urgency IN ('immediate', 'soon', 'flexible')),
  necessity text NOT NULL CHECK (necessity IN ('essential', 'important', 'desire')),
  classification text NOT NULL CHECK (
    classification IN ('compatible', 'compatible_with_adjustments', 'postpone_suggested', 'relevant_financial_risk', 'insufficient_data')
  ),
  reasons jsonb NOT NULL,
  evaluated_by uuid NOT NULL REFERENCES auth.users(id),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 5. Importação CSV Idempotente e Fechamento Mensal Versionado
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  file_name text NOT NULL,
  file_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('preview', 'partial', 'completed', 'cancelled')),
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  imported_rows integer NOT NULL DEFAULT 0 CHECK (imported_rows >= 0),
  skipped_duplicates integer NOT NULL DEFAULT 0 CHECK (skipped_duplicates >= 0),
  ambiguous_rows integer NOT NULL DEFAULT 0 CHECK (ambiguous_rows >= 0),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, file_hash),
  FOREIGN KEY (household_id, account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.monthly_closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  cycle_year smallint NOT NULL CHECK (cycle_year BETWEEN 2000 AND 2100),
  cycle_month smallint NOT NULL CHECK (cycle_month BETWEEN 1 AND 12),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  status text NOT NULL DEFAULT 'closed' CHECK (status IN ('open', 'closed', 'reopened')),
  reconciliation_diff_cents bigint NOT NULL DEFAULT 0,
  is_reconciled boolean NOT NULL DEFAULT false,
  snapshot jsonb NOT NULL,
  closed_by uuid REFERENCES auth.users(id),
  closed_at timestamptz,
  reopened_by uuid REFERENCES auth.users(id),
  reopened_at timestamptz,
  reopen_reason text,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT is_reconciled OR reconciliation_diff_cents = 0),
  UNIQUE (household_id, cycle_year, cycle_month, version)
);

CREATE INDEX IF NOT EXISTS monthly_closures_household_idx
  ON public.monthly_closures (household_id, cycle_year DESC, cycle_month DESC, version DESC);

-- -----------------------------------------------------------------------------
-- 6. Preparação Estrutural para o Ciclo C (Seção 19)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  snapshot_date date NOT NULL,
  period_year smallint NOT NULL,
  period_month smallint NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  engine_version text NOT NULL,
  planned_vs_realized jsonb NOT NULL,
  forecast_accuracy jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.financial_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  preference_key text NOT NULL CHECK (length(trim(preference_key)) >= 1),
  preference_value jsonb NOT NULL,
  source text NOT NULL DEFAULT 'explicit' CHECK (source IN ('explicit', 'category_correction', 'feedback')),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, owner_user_id, visibility, preference_key)
);

-- -----------------------------------------------------------------------------
-- 7. Triggers de Proteção de Ownership e Visibilidade
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_budgets_ownership
  BEFORE UPDATE ON public.budgets
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_seasonal_events_ownership
  BEFORE UPDATE ON public.seasonal_events
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_debts_ownership
  BEFORE UPDATE ON public.debts
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_assets_ownership
  BEFORE UPDATE ON public.assets
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_monthly_closures_ownership
  BEFORE UPDATE ON public.monthly_closures
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_financial_preferences_ownership
  BEFORE UPDATE ON public.financial_preferences
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

-- -----------------------------------------------------------------------------
-- 8. Grants Mínimos & RLS (ENABLE + FORCE)
-- -----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE ON public.budgets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.budget_categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.seasonal_events TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.debts TO authenticated;
GRANT SELECT, INSERT ON public.debt_payments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.assets TO authenticated;
GRANT SELECT, INSERT ON public.asset_valuations TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.simulation_scenarios TO authenticated;
GRANT SELECT, INSERT ON public.purchase_evaluations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.import_batches TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.monthly_closures TO authenticated;
GRANT SELECT, INSERT ON public.financial_snapshots TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.financial_preferences TO authenticated;

ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets FORCE ROW LEVEL SECURITY;
ALTER TABLE public.budget_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_categories FORCE ROW LEVEL SECURITY;
ALTER TABLE public.seasonal_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seasonal_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.debt_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debt_payments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assets FORCE ROW LEVEL SECURITY;
ALTER TABLE public.asset_valuations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_valuations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.simulation_scenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulation_scenarios FORCE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_evaluations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_batches FORCE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_closures FORCE ROW LEVEL SECURITY;
ALTER TABLE public.financial_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE public.financial_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_preferences FORCE ROW LEVEL SECURITY;

-- Policies explícitas por tabela
CREATE POLICY budgets_select ON public.budgets
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY budgets_insert ON public.budgets
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
    AND created_by = (SELECT auth.uid())
  );

CREATE POLICY budgets_update ON public.budgets
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

CREATE POLICY budget_categories_select ON public.budget_categories
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.budgets b
      WHERE b.id = budget_id
        AND b.household_id = budget_categories.household_id
        AND vita_private.can_read_scoped_row(b.household_id, b.visibility, b.owner_user_id)
    )
  );

CREATE POLICY budget_categories_write ON public.budget_categories
  FOR ALL TO authenticated
  USING (vita_private.can_write_household(household_id))
  WITH CHECK (vita_private.can_write_household(household_id));

CREATE POLICY seasonal_events_select ON public.seasonal_events
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY seasonal_events_insert ON public.seasonal_events
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY seasonal_events_update ON public.seasonal_events
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY seasonal_events_delete ON public.seasonal_events
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY debts_select ON public.debts
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY debts_insert ON public.debts
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY debts_update ON public.debts
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY debt_payments_select ON public.debt_payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.debts d
      WHERE d.id = debt_id
        AND d.household_id = debt_payments.household_id
        AND vita_private.can_read_scoped_row(d.household_id, d.visibility, d.owner_user_id)
    )
  );

CREATE POLICY debt_payments_insert ON public.debt_payments
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND created_by = (SELECT auth.uid()));

CREATE POLICY assets_select ON public.assets
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY assets_insert ON public.assets
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY assets_update ON public.assets
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY asset_valuations_select ON public.asset_valuations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.assets a
      WHERE a.id = asset_id
        AND a.household_id = asset_valuations.household_id
        AND vita_private.can_read_scoped_row(a.household_id, a.visibility, a.owner_user_id)
    )
  );

CREATE POLICY asset_valuations_insert ON public.asset_valuations
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND created_by = (SELECT auth.uid()));

CREATE POLICY simulation_scenarios_select ON public.simulation_scenarios
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY simulation_scenarios_insert ON public.simulation_scenarios
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
    AND created_by = (SELECT auth.uid())
  );

CREATE POLICY simulation_scenarios_delete ON public.simulation_scenarios
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY purchase_evaluations_select ON public.purchase_evaluations
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY purchase_evaluations_insert ON public.purchase_evaluations
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
    AND evaluated_by = (SELECT auth.uid())
  );

CREATE POLICY import_batches_select ON public.import_batches
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY import_batches_insert ON public.import_batches
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
    AND created_by = (SELECT auth.uid())
  );

CREATE POLICY import_batches_update ON public.import_batches
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY monthly_closures_select ON public.monthly_closures
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY monthly_closures_insert ON public.monthly_closures
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY monthly_closures_update ON public.monthly_closures
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY financial_snapshots_select ON public.financial_snapshots
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY financial_snapshots_insert ON public.financial_snapshots
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY financial_preferences_select ON public.financial_preferences
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY financial_preferences_insert ON public.financial_preferences
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY financial_preferences_update ON public.financial_preferences
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY financial_preferences_delete ON public.financial_preferences
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));
