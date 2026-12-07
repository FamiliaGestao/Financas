-- =============================================================================
-- VITA Finance — Ciclo C (VITA INTELLIGENCE) Incremental Schema
-- =============================================================================
-- Depende de:
--   - 20261207000001_vita_core_schema.sql (NÃO modificada)
--   - 20261207000002_vita_planning_schema.sql (NÃO modificada)
-- Entidades:
--   - Evolução de financial_preferences e financial_snapshots
--   - financial_patterns (padrões comportamentais, cost creep, anomalias, recorrências)
--   - merchant_category_mappings (categorização adaptativa aprendida)
--   - data_quality_assessments (qualidade dos dados e maturidade analítica)
--   - financial_forecasts (previsões registradas e avaliação walk-forward)
--   - financial_health_scores (FHS versionado e estágio de estabilização)
--   - savings_opportunities (oportunidades com overlap_group_id e idempotência)
--   - recommendations & recommendation_feedback (ciclo de vida e memória)
--   - financial_missions (FAE até 3 ativas e vínculo com metas)
--   - savings_results (Savings Verification: potencial vs observado vs validado)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Evolução das entidades existentes (Ciclo B -> Ciclo C)
-- -----------------------------------------------------------------------------
ALTER TABLE public.financial_preferences
  ADD COLUMN IF NOT EXISTS scope_type text NOT NULL DEFAULT 'household'
    CHECK (scope_type IN ('household', 'user')),
  ADD COLUMN IF NOT EXISTS confidence_status text NOT NULL DEFAULT 'explicit'
    CHECK (confidence_status IN ('explicit', 'inferred', 'hypothesis', 'proven')),
  ADD COLUMN IF NOT EXISTS is_inferred boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_protected_override boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS corrected_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS evidence jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.financial_snapshots
  ADD COLUMN IF NOT EXISTS data_quality_summary jsonb,
  ADD COLUMN IF NOT EXISTS maturity_levels jsonb,
  ADD COLUMN IF NOT EXISTS fhs_version text,
  ADD COLUMN IF NOT EXISTS source_reference jsonb NOT NULL DEFAULT '{}'::jsonb;

-- -----------------------------------------------------------------------------
-- 2. Padrões Financeiros & Categorização Adaptativa (FIE)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_patterns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  pattern_type text NOT NULL CHECK (
    pattern_type IN (
      'recurring_expense',
      'recurring_income',
      'frequent_merchant',
      'weekend_bias',
      'post_salary_surge',
      'category_concentration',
      'credit_dependency',
      'cost_creep',
      'lifestyle_inflation',
      'anomaly'
    )
  ),
  normalized_merchant text,
  category_id uuid,
  frequency text CHECK (frequency IS NULL OR frequency IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'annual')),
  average_cents bigint NOT NULL DEFAULT 0,
  confirmation_status text NOT NULL DEFAULT 'detected'
    CHECK (confirmation_status IN ('detected', 'confirmed', 'rejected')),
  engine_version text NOT NULL DEFAULT 'fie-v1.0.0',
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) >= 1),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  UNIQUE (household_id, visibility, owner_user_id, idempotency_key),
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS financial_patterns_household_type_idx
  ON public.financial_patterns (household_id, pattern_type, confirmation_status);

CREATE TABLE IF NOT EXISTS public.merchant_category_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  normalized_merchant text NOT NULL CHECK (length(trim(normalized_merchant)) >= 1),
  category_id uuid NOT NULL,
  source text NOT NULL DEFAULT 'history'
    CHECK (source IN ('explicit', 'history', 'correction')),
  confidence_score numeric(5, 4) NOT NULL DEFAULT 0.7000
    CHECK (confidence_score >= 0 AND confidence_score <= 1),
  correction_count integer NOT NULL DEFAULT 0 CHECK (correction_count >= 0),
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, visibility, owner_user_id, normalized_merchant),
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE CASCADE
);

-- -----------------------------------------------------------------------------
-- 3. Qualidade dos Dados & Previsões / Backtesting
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.data_quality_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  engine_version text NOT NULL DEFAULT 'dq-v1.0.0',
  completeness_ratio numeric(5, 4) NOT NULL CHECK (completeness_ratio >= 0 AND completeness_ratio <= 1),
  coverage_ratio numeric(5, 4) NOT NULL CHECK (coverage_ratio >= 0 AND coverage_ratio <= 1),
  grade text NOT NULL CHECK (grade IN ('high', 'medium', 'low', 'insufficient')),
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  limitations jsonb NOT NULL DEFAULT '[]'::jsonb,
  maturity_levels jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);

CREATE TABLE IF NOT EXISTS public.financial_forecasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  generated_at timestamptz NOT NULL DEFAULT now(),
  target_date date NOT NULL,
  horizon_days integer NOT NULL CHECK (horizon_days > 0),
  method text NOT NULL CHECK (method IN ('last_valid', 'mean', 'median', 'moving_average', 'ewma', 'cffe_v2')),
  engine_version text NOT NULL DEFAULT 'bt-v1.0.0',
  category_id uuid,
  income_source_id uuid,
  predicted_cents bigint NOT NULL,
  scenarios jsonb NOT NULL DEFAULT '{}'::jsonb,
  actual_cents bigint,
  error_cents bigint,
  assumptions jsonb NOT NULL DEFAULT '[]'::jsonb,
  data_quality_grade text NOT NULL DEFAULT 'insufficient',
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE SET NULL,
  FOREIGN KEY (household_id, income_source_id)
    REFERENCES public.income_sources(household_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS financial_forecasts_household_target_idx
  ON public.financial_forecasts (household_id, target_date DESC, method);

-- -----------------------------------------------------------------------------
-- 4. Financial Health Score (FHE) Versionado
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_health_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  period_year smallint NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month smallint NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  engine_version text NOT NULL DEFAULT 'fhe-v1.0.0',
  score smallint CHECK (score IS NULL OR (score BETWEEN 0 AND 100)),
  status text NOT NULL CHECK (status IN ('unavailable', 'preliminary', 'regular')),
  coverage_ratio numeric(5, 4) NOT NULL CHECK (coverage_ratio >= 0 AND coverage_ratio <= 1),
  risk_cap_applied smallint CHECK (risk_cap_applied IS NULL OR risk_cap_applied BETWEEN 0 AND 100),
  stabilization_stage text NOT NULL CHECK (
    stabilization_stage IN ('conhecimento', 'equilibrio', 'seguranca', 'crescimento', 'prosperidade_sustentavel')
  ),
  dimensions jsonb NOT NULL DEFAULT '[]'::jsonb,
  risk_factors jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, visibility, owner_user_id, period_year, period_month, engine_version),
  CHECK (status <> 'unavailable' OR score IS NULL)
);

CREATE INDEX IF NOT EXISTS fhs_household_period_idx
  ON public.financial_health_scores (household_id, period_year DESC, period_month DESC);

-- -----------------------------------------------------------------------------
-- 5. Savings Opportunities (SIE)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.savings_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  rule_id text NOT NULL CHECK (length(trim(rule_id)) >= 1),
  engine_version text NOT NULL DEFAULT 'sie-v1.0.0',
  category_id uuid,
  overlap_group_id text NOT NULL,
  title text NOT NULL CHECK (length(trim(title)) >= 1),
  period_start date NOT NULL,
  period_end date NOT NULL,
  historical_cents bigint NOT NULL DEFAULT 0 CHECK (historical_cents >= 0),
  reference_cents bigint NOT NULL DEFAULT 0 CHECK (reference_cents >= 0),
  monthly_potential_cents bigint NOT NULL DEFAULT 0 CHECK (monthly_potential_cents >= 0),
  annual_potential_cents bigint NOT NULL DEFAULT 0 CHECK (annual_potential_cents >= 0),
  is_recurring boolean NOT NULL DEFAULT false,
  confidence text NOT NULL CHECK (confidence IN ('high', 'medium', 'low', 'insufficient')),
  difficulty text NOT NULL CHECK (difficulty IN ('low', 'medium', 'high')),
  qol_impact text NOT NULL CHECK (qol_impact IN ('minimal', 'moderate', 'noticeable')),
  suggested_action text NOT NULL,
  assumptions jsonb NOT NULL DEFAULT '[]'::jsonb,
  risks jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  valid_until date NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'accepted', 'rejected', 'snoozed', 'verified', 'expired')),
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) >= 1),
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  UNIQUE (household_id, visibility, owner_user_id, idempotency_key),
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE SET NULL
);

-- -----------------------------------------------------------------------------
-- 6. Central de Recomendações (RE) & Feedback
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  engine_version text NOT NULL DEFAULT 're-v1.0.0',
  source_engine text NOT NULL,
  priority_tier text NOT NULL CHECK (priority_tier IN ('critical', 'intermediate', 'strategic')),
  priority_score integer NOT NULL DEFAULT 0,
  dedup_key text NOT NULL CHECK (length(trim(dedup_key)) >= 1),
  title text NOT NULL CHECK (length(trim(title)) >= 1),
  summary text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'accepted', 'rejected', 'snoozed', 'in_progress', 'completed', 'expired', 'verified')),
  valid_until date NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  goal_impact jsonb,
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  UNIQUE (household_id, visibility, owner_user_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS recommendations_priority_idx
  ON public.recommendations (household_id, priority_tier, status, priority_score DESC);

CREATE TABLE IF NOT EXISTS public.recommendation_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  recommendation_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('accepted', 'rejected', 'snoozed', 'not_applicable', 'review_requested')),
  reason text,
  data_fingerprint text NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (household_id, recommendation_id)
    REFERENCES public.recommendations(household_id, id) ON DELETE CASCADE
);

-- -----------------------------------------------------------------------------
-- 7. Missões Financeiras (FAE) & Verificação de Economia
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_missions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  recommendation_id uuid NOT NULL,
  goal_id uuid,
  title text NOT NULL CHECK (length(trim(title)) >= 1),
  description text NOT NULL,
  action_plan text NOT NULL,
  due_date date NOT NULL,
  priority smallint NOT NULL DEFAULT 1 CHECK (priority BETWEEN 1 AND 100),
  potential_impact_cents bigint NOT NULL DEFAULT 0 CHECK (potential_impact_cents >= 0),
  observed_impact_cents bigint,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'dismissed', 'expired')),
  assigned_to uuid REFERENCES auth.users(id),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, recommendation_id)
    REFERENCES public.recommendations(household_id, id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, goal_id)
    REFERENCES public.financial_goals(household_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS financial_missions_active_idx
  ON public.financial_missions (household_id, status, priority DESC);

CREATE TABLE IF NOT EXISTS public.savings_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  opportunity_id uuid,
  mission_id uuid,
  classification text NOT NULL CHECK (
    classification IN ('potential', 'accepted', 'planned', 'observed', 'validated_recurring', 'unproven')
  ),
  potential_cents bigint NOT NULL DEFAULT 0 CHECK (potential_cents >= 0),
  observed_cents bigint NOT NULL DEFAULT 0,
  difference_cents bigint NOT NULL DEFAULT 0,
  compensated_by_other_categories boolean NOT NULL DEFAULT false,
  period_start date NOT NULL,
  period_end date NOT NULL,
  coverage_ratio numeric(5, 4) NOT NULL DEFAULT 0 CHECK (coverage_ratio >= 0 AND coverage_ratio <= 1),
  external_factors jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_reference jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (household_id, opportunity_id)
    REFERENCES public.savings_opportunities(household_id, id) ON DELETE SET NULL,
  FOREIGN KEY (household_id, mission_id)
    REFERENCES public.financial_missions(household_id, id) ON DELETE SET NULL
);

-- -----------------------------------------------------------------------------
-- 8. Triggers de Proteção de Ownership e Visibilidade
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_financial_patterns_ownership
  BEFORE UPDATE ON public.financial_patterns
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_merchant_category_mappings_ownership
  BEFORE UPDATE ON public.merchant_category_mappings
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_savings_opportunities_ownership
  BEFORE UPDATE ON public.savings_opportunities
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_recommendations_ownership
  BEFORE UPDATE ON public.recommendations
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_financial_missions_ownership
  BEFORE UPDATE ON public.financial_missions
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

-- -----------------------------------------------------------------------------
-- 9. Grants Mínimos & RLS (ENABLE + FORCE)
-- -----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.financial_patterns TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.merchant_category_mappings TO authenticated;
GRANT SELECT, INSERT ON public.data_quality_assessments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.financial_forecasts TO authenticated;
GRANT SELECT, INSERT ON public.financial_health_scores TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.savings_opportunities TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.recommendations TO authenticated;
GRANT SELECT, INSERT ON public.recommendation_feedback TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.financial_missions TO authenticated;
GRANT SELECT, INSERT ON public.savings_results TO authenticated;

ALTER TABLE public.financial_patterns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_patterns FORCE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_category_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_category_mappings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.data_quality_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_quality_assessments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.financial_forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_forecasts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.financial_health_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_health_scores FORCE ROW LEVEL SECURITY;
ALTER TABLE public.savings_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_opportunities FORCE ROW LEVEL SECURITY;
ALTER TABLE public.recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recommendations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.recommendation_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recommendation_feedback FORCE ROW LEVEL SECURITY;
ALTER TABLE public.financial_missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_missions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.savings_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_results FORCE ROW LEVEL SECURITY;

-- Policies explícitas por tabela
CREATE POLICY financial_patterns_select ON public.financial_patterns
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY financial_patterns_insert ON public.financial_patterns
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY financial_patterns_update ON public.financial_patterns
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY financial_patterns_delete ON public.financial_patterns
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY merchant_mappings_select ON public.merchant_category_mappings
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY merchant_mappings_insert ON public.merchant_category_mappings
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY merchant_mappings_update ON public.merchant_category_mappings
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY merchant_mappings_delete ON public.merchant_category_mappings
  FOR DELETE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY data_quality_select ON public.data_quality_assessments
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY data_quality_insert ON public.data_quality_assessments
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY financial_forecasts_select ON public.financial_forecasts
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY financial_forecasts_insert ON public.financial_forecasts
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY financial_forecasts_update ON public.financial_forecasts
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY fhs_select ON public.financial_health_scores
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY fhs_insert ON public.financial_health_scores
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY savings_opportunities_select ON public.savings_opportunities
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY savings_opportunities_insert ON public.savings_opportunities
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY savings_opportunities_update ON public.savings_opportunities
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY recommendations_select ON public.recommendations
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY recommendations_insert ON public.recommendations
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY recommendations_update ON public.recommendations
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY recommendation_feedback_select ON public.recommendation_feedback
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.recommendations r
      WHERE r.id = recommendation_id
        AND r.household_id = recommendation_feedback.household_id
        AND vita_private.can_read_scoped_row(r.household_id, r.visibility, r.owner_user_id)
    )
  );

CREATE POLICY recommendation_feedback_insert ON public.recommendation_feedback
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND actor_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.recommendations r
      WHERE r.id = recommendation_id
        AND r.household_id = recommendation_feedback.household_id
        AND (r.visibility = 'shared' OR r.owner_user_id = (SELECT auth.uid()))
    )
  );

CREATE POLICY financial_missions_select ON public.financial_missions
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY financial_missions_insert ON public.financial_missions
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));

CREATE POLICY financial_missions_update ON public.financial_missions
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())))
  WITH CHECK (vita_private.can_write_household(household_id) AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid())));

CREATE POLICY savings_results_select ON public.savings_results
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY savings_results_insert ON public.savings_results
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id) AND owner_user_id = (SELECT auth.uid()));
