-- =============================================================================
-- VITA Finance — Ciclo A (VITA CORE) Schema, Double-Entry Ledger & RLS
-- =============================================================================
-- Regras aplicadas:
-- - Valores monetários exclusivamente em centavos inteiros (BIGINT).
-- - Taxas e proporções em NUMERIC.
-- - Foreign keys compostas (household_id, id) impedindo referências cross-tenant.
-- - Ledger de partidas dobradas balanceado (soma = 0, >= 2 postings) garantido
--   por constraint triggers DEFERRABLE INITIALLY DEFERRED no commit.
-- - Imutabilidade de lançamentos efetivados (reversão gera novo lançamento).
-- - Schema vita_private não exposto via Data API, funções SECURITY DEFINER
--   com SET search_path = '' e verificação explícita de auth.uid().
-- - RLS habilitado e forçado (FORCE ROW LEVEL SECURITY) em todas as tabelas.
-- =============================================================================

-- Nota: gen_random_uuid() é nativo no PostgreSQL 13+ (não requer extensão pgcrypto).

-- -----------------------------------------------------------------------------
-- 1. Schema privado para helpers privilegiados
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS vita_private;

REVOKE ALL ON SCHEMA vita_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA vita_private TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Identidade e Workspace Familiar
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (length(trim(full_name)) >= 1),
  ai_consent_enabled boolean NOT NULL DEFAULT false,
  ai_consent_updated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.households (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  currency char(3) NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  onboarding_stage text NOT NULL DEFAULT 'started'
    CHECK (onboarding_stage IN ('started', 'income', 'accounts', 'expenses', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.household_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (length(trim(display_name)) >= 1),
  role text NOT NULL CHECK (role IN ('owner', 'partner', 'member', 'viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'revoked')),
  invited_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, user_id),
  UNIQUE (household_id, id)
);

CREATE INDEX IF NOT EXISTS household_members_user_idx
  ON public.household_members (user_id, status);

CREATE INDEX IF NOT EXISTS household_members_household_idx
  ON public.household_members (household_id, status);

-- -----------------------------------------------------------------------------
-- 3. Helpers de autorização no schema privado
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION vita_private.is_household_member(p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.household_members hm
    WHERE hm.household_id = p_household_id
      AND hm.user_id = (SELECT auth.uid())
      AND hm.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION vita_private.household_role(p_household_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT hm.role
  FROM public.household_members hm
  WHERE hm.household_id = p_household_id
    AND hm.user_id = (SELECT auth.uid())
    AND hm.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION vita_private.can_write_household(p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.household_members hm
    WHERE hm.household_id = p_household_id
      AND hm.user_id = (SELECT auth.uid())
      AND hm.status = 'active'
      AND hm.role IN ('owner', 'partner', 'member')
  );
$$;

CREATE OR REPLACE FUNCTION vita_private.can_manage_household(p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.household_members hm
    WHERE hm.household_id = p_household_id
      AND hm.user_id = (SELECT auth.uid())
      AND hm.status = 'active'
      AND hm.role IN ('owner', 'partner')
  );
$$;

CREATE OR REPLACE FUNCTION vita_private.can_read_scoped_row(
  p_household_id uuid,
  p_visibility text,
  p_owner_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT vita_private.is_household_member(p_household_id)
    AND (
      p_visibility = 'shared'
      OR (p_visibility = 'private' AND p_owner_user_id = (SELECT auth.uid()))
    );
$$;

REVOKE ALL ON FUNCTION vita_private.is_household_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vita_private.household_role(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vita_private.can_write_household(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vita_private.can_manage_household(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION vita_private.can_read_scoped_row(uuid, text, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION vita_private.is_household_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vita_private.household_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vita_private.can_write_household(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vita_private.can_manage_household(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION vita_private.can_read_scoped_row(uuid, text, uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Categorias
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  parent_id uuid,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  kind text NOT NULL CHECK (kind IN ('income', 'expense')),
  management_class text NOT NULL DEFAULT 'flexible'
    CHECK (management_class IN ('essential', 'adjustable', 'flexible', 'extraordinary')),
  is_protected boolean NOT NULL DEFAULT false,
  is_system boolean NOT NULL DEFAULT false,
  icon text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, parent_id) REFERENCES public.categories(household_id, id) ON DELETE RESTRICT
);

-- Unicidade válida por expressão para categorias raiz e subcategorias
CREATE UNIQUE INDEX IF NOT EXISTS categories_unique_name_idx
  ON public.categories (
    household_id,
    COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    kind,
    lower(trim(name))
  );

-- -----------------------------------------------------------------------------
-- 5. Ledger Contábil de Partidas Dobradas
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  account_type text NOT NULL CHECK (
    account_type IN (
      'ASSET_LIQUID',
      'ASSET_RESERVE',
      'ASSET_OTHER',
      'LIABILITY_CARD',
      'LIABILITY_DEBT',
      'INCOME_NOMINAL',
      'EXPENSE_NOMINAL',
      'EQUITY_OPENING',
      'CLEARING'
    )
  ),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id)
);

CREATE INDEX IF NOT EXISTS ledger_accounts_household_idx
  ON public.ledger_accounts (household_id, account_type);

CREATE TABLE IF NOT EXISTS public.ledger_journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  entry_date date NOT NULL,
  description text NOT NULL CHECK (length(trim(description)) >= 1),
  event_type text NOT NULL,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  reverses_entry_id uuid,
  reversal_reason text,
  idempotency_key text,
  posted_by uuid NOT NULL REFERENCES auth.users(id),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  UNIQUE (household_id, idempotency_key),
  FOREIGN KEY (household_id, reverses_entry_id)
    REFERENCES public.ledger_journal_entries(household_id, id)
);

CREATE INDEX IF NOT EXISTS ledger_entries_household_date_idx
  ON public.ledger_journal_entries (household_id, entry_date DESC);

CREATE TABLE IF NOT EXISTS public.ledger_postings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  entry_id uuid NOT NULL,
  ledger_account_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (household_id, entry_id)
    REFERENCES public.ledger_journal_entries(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, ledger_account_id)
    REFERENCES public.ledger_accounts(household_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ledger_postings_entry_idx
  ON public.ledger_postings (entry_id);

CREATE INDEX IF NOT EXISTS ledger_postings_account_idx
  ON public.ledger_postings (ledger_account_id);

-- Constraint triggers deferíveis para garantir no COMMIT:
-- 1) Todo cabeçalho tem >= 2 postings
-- 2) Soma dos postings de cada evento = 0 centavos
-- Protege contra cabeçalhos órfãos e contra lançamentos desbalanceados.
CREATE OR REPLACE FUNCTION vita_private.check_journal_entry_balanced()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entry_id uuid;
  v_count bigint;
  v_sum bigint;
BEGIN
  IF TG_TABLE_NAME = 'ledger_journal_entries' THEN
    v_entry_id := COALESCE(NEW.id, OLD.id);
  ELSE
    v_entry_id := COALESCE(NEW.entry_id, OLD.entry_id);
  END IF;

  -- Se o cabeçalho não existe mais (ex: cascade delete de household), não há o que validar.
  IF NOT EXISTS (SELECT 1 FROM public.ledger_journal_entries WHERE id = v_entry_id) THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*), COALESCE(SUM(amount_cents), 0)
  INTO v_count, v_sum
  FROM public.ledger_postings
  WHERE entry_id = v_entry_id;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'LEDGER_INTEGRITY_ERROR: journal entry % must have at least 2 postings (got %)', v_entry_id, v_count;
  END IF;

  IF v_sum <> 0 THEN
    RAISE EXCEPTION 'LEDGER_INTEGRITY_ERROR: journal entry % is unbalanced (sum = % cents)', v_entry_id, v_sum;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_ledger_entry_balanced_on_header
  AFTER INSERT OR UPDATE ON public.ledger_journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION vita_private.check_journal_entry_balanced();

CREATE CONSTRAINT TRIGGER trg_ledger_entry_balanced_on_posting
  AFTER INSERT OR UPDATE OR DELETE ON public.ledger_postings
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION vita_private.check_journal_entry_balanced();

-- Imutabilidade de postings e proteção contra edição destrutiva de cabeçalhos
CREATE OR REPLACE FUNCTION vita_private.prevent_ledger_posting_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'LEDGER_IMMUTABILITY_ERROR: ledger_postings are immutable; create a reversal entry instead';
END;
$$;

CREATE TRIGGER trg_ledger_postings_immutable
  BEFORE UPDATE OR DELETE ON public.ledger_postings
  FOR EACH ROW
  EXECUTE FUNCTION vita_private.prevent_ledger_posting_mutation();

CREATE OR REPLACE FUNCTION vita_private.guard_journal_entry_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABILITY_ERROR: ledger_journal_entries cannot be deleted';
  END IF;

  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABILITY_ERROR: reversed journal entry % cannot be modified', OLD.id;
  END IF;

  -- Somente transição posted -> reversed preservando demais campos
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

CREATE TRIGGER trg_ledger_journal_entries_immutable
  BEFORE UPDATE OR DELETE ON public.ledger_journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION vita_private.guard_journal_entry_mutation();

-- -----------------------------------------------------------------------------
-- 6. Contas, Fontes de Renda, Cartões, Faturas e Movimentações
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  account_kind text NOT NULL CHECK (account_kind IN ('checking', 'digital', 'wallet', 'cash', 'reserve', 'other')),
  ledger_account_id uuid NOT NULL,
  reconciled_balance_cents bigint NOT NULL DEFAULT 0,
  reconciled_at timestamptz,
  overdraft_limit_cents bigint NOT NULL DEFAULT 0 CHECK (overdraft_limit_cents >= 0),
  is_protected boolean NOT NULL DEFAULT false,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, ledger_account_id)
    REFERENCES public.ledger_accounts(household_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS accounts_household_idx
  ON public.accounts (household_id, is_archived);

CREATE TABLE IF NOT EXISTS public.income_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  classification text NOT NULL CHECK (classification IN ('fixed', 'variable', 'extraordinary')),
  predictability text NOT NULL DEFAULT 'high' CHECK (predictability IN ('high', 'medium', 'low')),
  expected_day smallint CHECK (expected_day BETWEEN 1 AND 31),
  default_amount_cents bigint CHECK (default_amount_cents IS NULL OR default_amount_cents >= 0),
  account_id uuid,
  data_status text NOT NULL DEFAULT 'confirmed'
    CHECK (data_status IN ('confirmed', 'estimated', 'unknown', 'not_applicable')),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.credit_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  last4 char(4),
  limit_cents bigint NOT NULL CHECK (limit_cents >= 0),
  closing_day smallint NOT NULL CHECK (closing_day BETWEEN 1 AND 31),
  due_day smallint NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  liability_ledger_account_id uuid NOT NULL,
  default_payment_account_id uuid,
  recognition_policy text NOT NULL DEFAULT 'full_on_purchase'
    CHECK (recognition_policy IN ('full_on_purchase', 'partial_on_statement')),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, liability_ledger_account_id)
    REFERENCES public.ledger_accounts(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, default_payment_account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.credit_card_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  credit_card_id uuid NOT NULL,
  cycle_year smallint NOT NULL CHECK (cycle_year BETWEEN 2000 AND 2100),
  cycle_month smallint NOT NULL CHECK (cycle_month BETWEEN 1 AND 12),
  closing_date date NOT NULL,
  due_date date NOT NULL,
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  paid_cents bigint NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  credit_surplus_cents bigint NOT NULL DEFAULT 0 CHECK (credit_surplus_cents >= 0),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closed', 'partial', 'paid', 'overdue', 'renegotiated')),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (credit_card_id, cycle_year, cycle_month),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, credit_card_id)
    REFERENCES public.credit_cards(household_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.credit_card_cycle_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  credit_card_id uuid NOT NULL,
  cycle_year smallint NOT NULL,
  cycle_month smallint NOT NULL CHECK (cycle_month BETWEEN 1 AND 12),
  closing_date date,
  due_date date,
  reason text NOT NULL CHECK (length(trim(reason)) >= 1),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (credit_card_id, cycle_year, cycle_month),
  FOREIGN KEY (household_id, credit_card_id)
    REFERENCES public.credit_cards(household_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.recurring_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('income', 'expense')),
  description text NOT NULL CHECK (length(trim(description)) >= 1),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  frequency text NOT NULL CHECK (frequency IN ('weekly', 'biweekly', 'monthly', 'yearly')),
  day_of_month smallint CHECK (day_of_month IS NULL OR (day_of_month BETWEEN 1 AND 31)),
  next_due_date date NOT NULL,
  category_id uuid,
  account_id uuid,
  credit_card_id uuid,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE SET NULL,
  FOREIGN KEY (household_id, account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE SET NULL,
  FOREIGN KEY (household_id, credit_card_id)
    REFERENCES public.credit_cards(household_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  idempotency_key text,
  kind text NOT NULL CHECK (
    kind IN (
      'opening_balance',
      'income',
      'expense',
      'transfer',
      'card_purchase',
      'card_payment',
      'refund',
      'chargeback',
      'cancellation',
      'fee_or_interest',
      'reserve_contribution',
      'reserve_withdrawal',
      'debt_principal',
      'adjustment'
    )
  ),
  status text NOT NULL DEFAULT 'posted'
    CHECK (status IN ('draft', 'planned', 'posted', 'reversed', 'cancelled')),
  description text NOT NULL CHECK (length(trim(description)) >= 1),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  purchase_date date NOT NULL,
  due_date date,
  settled_date date,
  payment_method text NOT NULL DEFAULT 'other'
    CHECK (payment_method IN ('pix', 'debit', 'credit_card', 'cash', 'boleto', 'transfer', 'other')),
  account_id uuid,
  destination_account_id uuid,
  credit_card_id uuid,
  category_id uuid,
  income_source_id uuid,
  recurring_id uuid,
  parent_transaction_id uuid,
  reversed_transaction_id uuid,
  journal_entry_id uuid,
  installment_count smallint NOT NULL DEFAULT 1 CHECK (installment_count BETWEEN 1 AND 120),
  notes text,
  data_status text NOT NULL DEFAULT 'confirmed'
    CHECK (data_status IN ('confirmed', 'estimated', 'unknown', 'not_applicable')),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  UNIQUE (household_id, idempotency_key),
  FOREIGN KEY (household_id, account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, destination_account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, credit_card_id)
    REFERENCES public.credit_cards(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, category_id)
    REFERENCES public.categories(household_id, id) ON DELETE SET NULL,
  FOREIGN KEY (household_id, income_source_id)
    REFERENCES public.income_sources(household_id, id) ON DELETE SET NULL,
  FOREIGN KEY (household_id, recurring_id)
    REFERENCES public.recurring_transactions(household_id, id) ON DELETE SET NULL,
  FOREIGN KEY (household_id, parent_transaction_id)
    REFERENCES public.transactions(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, reversed_transaction_id)
    REFERENCES public.transactions(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, journal_entry_id)
    REFERENCES public.ledger_journal_entries(household_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS transactions_household_dates_idx
  ON public.transactions (household_id, purchase_date DESC, status);

CREATE INDEX IF NOT EXISTS transactions_account_idx
  ON public.transactions (account_id, settled_date);

CREATE INDEX IF NOT EXISTS transactions_card_idx
  ON public.transactions (credit_card_id, purchase_date);

CREATE TABLE IF NOT EXISTS public.credit_card_statement_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  statement_id uuid NOT NULL,
  credit_card_id uuid NOT NULL,
  account_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  payment_date date NOT NULL,
  payment_kind text NOT NULL CHECK (payment_kind IN ('full', 'partial', 'advance')),
  journal_entry_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (household_id, statement_id)
    REFERENCES public.credit_card_statements(household_id, id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, credit_card_id)
    REFERENCES public.credit_cards(household_id, id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (household_id, journal_entry_id)
    REFERENCES public.ledger_journal_entries(household_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL,
  credit_card_id uuid NOT NULL,
  statement_id uuid,
  installment_number smallint NOT NULL CHECK (installment_number >= 1),
  total_installments smallint NOT NULL CHECK (total_installments >= 1),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'billed', 'paid', 'reversed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (transaction_id, installment_number),
  CHECK (installment_number <= total_installments),
  FOREIGN KEY (household_id, transaction_id)
    REFERENCES public.transactions(household_id, id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, credit_card_id)
    REFERENCES public.credit_cards(household_id, id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, statement_id)
    REFERENCES public.credit_card_statements(household_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS installments_card_due_idx
  ON public.installments (credit_card_id, due_date, status);

-- -----------------------------------------------------------------------------
-- 7. Reservas, Metas e Proteção contra Alocação Concorrente (Caso F)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_reserves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  account_id uuid,
  balance_cents bigint NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  is_protected boolean NOT NULL DEFAULT true,
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id),
  FOREIGN KEY (household_id, account_id)
    REFERENCES public.accounts(household_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.financial_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) >= 1),
  target_cents bigint NOT NULL CHECK (target_cents > 0),
  deadline_date date,
  priority smallint NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'completed', 'cancelled')),
  visibility text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'private')),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, id)
);

CREATE TABLE IF NOT EXISTS public.goal_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  goal_id uuid NOT NULL,
  reserve_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  allocated_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (household_id, goal_id)
    REFERENCES public.financial_goals(household_id, id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, reserve_id)
    REFERENCES public.financial_reserves(household_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS goal_allocations_reserve_idx
  ON public.goal_allocations (reserve_id);

-- -----------------------------------------------------------------------------
-- 8. Auditoria
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_logs_household_created_idx
  ON public.audit_logs (household_id, created_at DESC);

CREATE OR REPLACE FUNCTION vita_private.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_LOG_IMMUTABLE: audit_logs cannot be updated or deleted';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION vita_private.prevent_audit_log_mutation();

-- Proteção contra alteração indevida de household_id, owner_user_id ou conversão de shared de outro usuário em private
CREATE OR REPLACE FUNCTION vita_private.guard_ownership_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.household_id <> OLD.household_id THEN
    RAISE EXCEPTION 'SECURITY_ERROR: household_id cannot be changed';
  END IF;

  IF NEW.owner_user_id <> OLD.owner_user_id THEN
    RAISE EXCEPTION 'SECURITY_ERROR: owner_user_id cannot be changed';
  END IF;

  IF NEW.visibility = 'private' AND OLD.visibility = 'shared' AND OLD.owner_user_id <> (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'SECURITY_ERROR: cannot convert another member shared record into private';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_ledger_accounts_ownership
  BEFORE UPDATE ON public.ledger_accounts
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_accounts_ownership
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_income_sources_ownership
  BEFORE UPDATE ON public.income_sources
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_credit_cards_ownership
  BEFORE UPDATE ON public.credit_cards
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_cc_statements_ownership
  BEFORE UPDATE ON public.credit_card_statements
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_recurring_ownership
  BEFORE UPDATE ON public.recurring_transactions
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_transactions_ownership
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_reserves_ownership
  BEFORE UPDATE ON public.financial_reserves
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

CREATE TRIGGER trg_goals_ownership
  BEFORE UPDATE ON public.financial_goals
  FOR EACH ROW EXECUTE FUNCTION vita_private.guard_ownership_columns();

-- -----------------------------------------------------------------------------
-- 9. Views Analíticas com security_invoker = true
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_account_balances
WITH (security_invoker = true) AS
SELECT
  a.id AS account_id,
  a.household_id,
  a.name,
  a.account_kind,
  a.visibility,
  a.owner_user_id,
  a.reconciled_balance_cents,
  a.reconciled_at,
  COALESCE(SUM(lp.amount_cents), 0)::bigint AS calculated_balance_cents,
  (COALESCE(SUM(lp.amount_cents), 0) - a.reconciled_balance_cents)::bigint AS reconciliation_diff_cents
FROM public.accounts a
LEFT JOIN public.ledger_postings lp
  ON lp.ledger_account_id = a.ledger_account_id
  AND lp.household_id = a.household_id
GROUP BY
  a.id, a.household_id, a.name, a.account_kind, a.visibility,
  a.owner_user_id, a.reconciled_balance_cents, a.reconciled_at;

-- -----------------------------------------------------------------------------
-- 10. RPCs Transacionais Autorizadas (Ledger & Alocação Concorrente Segura)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vita_post_journal_entry(
  p_household_id uuid,
  p_entry_date date,
  p_description text,
  p_event_type text,
  p_postings jsonb,
  p_idempotency_key text DEFAULT NULL,
  p_visibility text DEFAULT 'shared'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_entry_id uuid;
  v_existing_id uuid;
  v_item jsonb;
  v_account_id uuid;
  v_amount bigint;
  v_count int := 0;
  v_sum bigint := 0;
  v_acct_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT vita_private.can_write_household(p_household_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_HOUSEHOLD_WRITE';
  END IF;

  IF p_visibility NOT IN ('shared', 'private') THEN
    RAISE EXCEPTION 'INVALID_VISIBILITY';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.ledger_journal_entries
    WHERE household_id = p_household_id AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  IF jsonb_typeof(p_postings) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_POSTINGS_PAYLOAD';
  END IF;

  -- Validar payload e coletar contas para lock ordenado (evita deadlocks)
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_postings)
  LOOP
    v_account_id := (v_item->>'ledger_account_id')::uuid;
    v_amount := (v_item->>'amount_cents')::bigint;
    IF v_amount = 0 THEN
      RAISE EXCEPTION 'ZERO_AMOUNT_POSTING_NOT_ALLOWED';
    END IF;
    v_count := v_count + 1;
    v_sum := v_sum + v_amount;
    v_acct_ids := array_append(v_acct_ids, v_account_id);
  END LOOP;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'LEDGER_INTEGRITY_ERROR: minimum 2 postings required';
  END IF;

  IF v_sum <> 0 THEN
    RAISE EXCEPTION 'LEDGER_INTEGRITY_ERROR: postings sum must equal zero (got %)', v_sum;
  END IF;

  -- Lock em ordem determinística de UUID
  PERFORM 1
  FROM public.ledger_accounts la
  WHERE la.household_id = p_household_id
    AND la.id = ANY(v_acct_ids)
  ORDER BY la.id
  FOR UPDATE;

  -- Garante que todas as contas existem no mesmo household
  IF (
    SELECT COUNT(DISTINCT id) FROM public.ledger_accounts
    WHERE household_id = p_household_id AND id = ANY(v_acct_ids)
  ) <> (SELECT COUNT(DISTINCT x) FROM unnest(v_acct_ids) AS x) THEN
    RAISE EXCEPTION 'CROSS_TENANT_OR_MISSING_LEDGER_ACCOUNT';
  END IF;

  INSERT INTO public.ledger_journal_entries (
    household_id, entry_date, description, event_type,
    status, idempotency_key, posted_by, visibility, owner_user_id
  ) VALUES (
    p_household_id, p_entry_date, p_description, p_event_type,
    'posted', p_idempotency_key, v_user_id, p_visibility, v_user_id
  ) RETURNING id INTO v_entry_id;

  INSERT INTO public.ledger_postings (household_id, entry_id, ledger_account_id, amount_cents)
  SELECT
    p_household_id,
    v_entry_id,
    (elem->>'ledger_account_id')::uuid,
    (elem->>'amount_cents')::bigint
  FROM jsonb_array_elements(p_postings) AS elem;

  INSERT INTO public.audit_logs (household_id, actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (
    p_household_id, v_user_id, 'ledger.post', 'ledger_journal_entry', v_entry_id,
    jsonb_build_object('event_type', p_event_type)
  );

  RETURN v_entry_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.vita_reverse_journal_entry(
  p_household_id uuid,
  p_entry_id uuid,
  p_reversal_date date,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_orig public.ledger_journal_entries%ROWTYPE;
  v_reversal_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT vita_private.can_write_household(p_household_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_HOUSEHOLD_WRITE';
  END IF;

  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'REVERSAL_REASON_REQUIRED';
  END IF;

  SELECT * INTO v_orig
  FROM public.ledger_journal_entries
  WHERE id = p_entry_id AND household_id = p_household_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ENTRY_NOT_FOUND';
  END IF;

  IF v_orig.status = 'reversed' THEN
    RAISE EXCEPTION 'ENTRY_ALREADY_REVERSED';
  END IF;

  IF v_orig.visibility = 'private' AND v_orig.owner_user_id <> v_user_id THEN
    RAISE EXCEPTION 'FORBIDDEN_PRIVATE_ENTRY_REVERSAL';
  END IF;

  UPDATE public.ledger_journal_entries
  SET status = 'reversed',
      reversal_reason = p_reason
  WHERE id = v_orig.id;

  INSERT INTO public.ledger_journal_entries (
    household_id, entry_date, description, event_type, status,
    reverses_entry_id, reversal_reason, posted_by, visibility, owner_user_id
  ) VALUES (
    p_household_id,
    p_reversal_date,
    'Estorno: ' || v_orig.description,
    'reversal',
    'posted',
    v_orig.id,
    p_reason,
    v_user_id,
    v_orig.visibility,
    v_orig.owner_user_id
  ) RETURNING id INTO v_reversal_id;

  INSERT INTO public.ledger_postings (household_id, entry_id, ledger_account_id, amount_cents)
  SELECT p_household_id, v_reversal_id, lp.ledger_account_id, -lp.amount_cents
  FROM public.ledger_postings lp
  WHERE lp.entry_id = v_orig.id;

  INSERT INTO public.audit_logs (household_id, actor_user_id, action, entity_type, entity_id, reason, metadata)
  VALUES (
    p_household_id, v_user_id, 'ledger.reverse', 'ledger_journal_entry', v_reversal_id,
    p_reason, jsonb_build_object('reversed_entry_id', v_orig.id)
  );

  RETURN v_reversal_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.vita_allocate_reserve_to_goal(
  p_household_id uuid,
  p_reserve_id uuid,
  p_goal_id uuid,
  p_amount_cents bigint
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_reserve_balance bigint;
  v_allocated bigint;
  v_allocation_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT vita_private.can_write_household(p_household_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_HOUSEHOLD_WRITE';
  END IF;

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'INVALID_ALLOCATION_AMOUNT';
  END IF;

  -- Lock exclusivo na reserva impede alocação concorrente dupla (Caso F)
  SELECT fr.balance_cents INTO v_reserve_balance
  FROM public.financial_reserves fr
  WHERE fr.id = p_reserve_id AND fr.household_id = p_household_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESERVE_NOT_FOUND';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.financial_goals fg
    WHERE fg.id = p_goal_id AND fg.household_id = p_household_id
  ) THEN
    RAISE EXCEPTION 'GOAL_NOT_FOUND';
  END IF;

  SELECT COALESCE(SUM(ga.amount_cents), 0)::bigint INTO v_allocated
  FROM public.goal_allocations ga
  WHERE ga.reserve_id = p_reserve_id AND ga.household_id = p_household_id;

  IF (v_reserve_balance - v_allocated) < p_amount_cents THEN
    RAISE EXCEPTION 'RESERVE_INSUFFICIENT_UNALLOCATED_FUNDS: available % cents, requested % cents',
      (v_reserve_balance - v_allocated), p_amount_cents;
  END IF;

  INSERT INTO public.goal_allocations (household_id, goal_id, reserve_id, amount_cents, allocated_by)
  VALUES (p_household_id, p_goal_id, p_reserve_id, p_amount_cents, v_user_id)
  RETURNING id INTO v_allocation_id;

  INSERT INTO public.audit_logs (household_id, actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (
    p_household_id, v_user_id, 'reserve.allocate_goal', 'goal_allocation', v_allocation_id,
    jsonb_build_object('reserve_id', p_reserve_id, 'goal_id', p_goal_id, 'amount_cents', p_amount_cents)
  );

  RETURN v_allocation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.vita_post_journal_entry(uuid, date, text, text, jsonb, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vita_reverse_journal_entry(uuid, uuid, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vita_allocate_reserve_to_goal(uuid, uuid, uuid, bigint) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.vita_post_journal_entry(uuid, date, text, text, jsonb, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vita_reverse_journal_entry(uuid, uuid, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vita_allocate_reserve_to_goal(uuid, uuid, uuid, bigint) TO authenticated;

-- -----------------------------------------------------------------------------
-- 11. Grants e Revogações (Least Privilege — proíbe gravação direta no ledger)
-- -----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.households TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.household_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ledger_accounts TO authenticated;
GRANT SELECT ON public.ledger_journal_entries TO authenticated;
GRANT SELECT ON public.ledger_postings TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.accounts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.income_sources TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.credit_cards TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.credit_card_statements TO authenticated;
GRANT SELECT, INSERT ON public.credit_card_statement_payments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.credit_card_cycle_overrides TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recurring_transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.installments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.financial_reserves TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.financial_goals TO authenticated;
GRANT SELECT ON public.goal_allocations TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT SELECT ON public.v_account_balances TO authenticated;

-- -----------------------------------------------------------------------------
-- 12. Row Level Security (RLS) Explícita por Entidade
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.households FORCE ROW LEVEL SECURITY;

ALTER TABLE public.household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_members FORCE ROW LEVEL SECURITY;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;

ALTER TABLE public.ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_accounts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.ledger_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_journal_entries FORCE ROW LEVEL SECURITY;

ALTER TABLE public.ledger_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_postings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.income_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.income_sources FORCE ROW LEVEL SECURITY;

ALTER TABLE public.credit_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_cards FORCE ROW LEVEL SECURITY;

ALTER TABLE public.credit_card_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_card_statements FORCE ROW LEVEL SECURITY;

ALTER TABLE public.credit_card_statement_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_card_statement_payments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.credit_card_cycle_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_card_cycle_overrides FORCE ROW LEVEL SECURITY;

ALTER TABLE public.recurring_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_transactions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.financial_reserves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_reserves FORCE ROW LEVEL SECURITY;

ALTER TABLE public.financial_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_goals FORCE ROW LEVEL SECURITY;

ALTER TABLE public.goal_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_allocations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

-- Profiles
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()));

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- Households
CREATE POLICY households_select_member ON public.households
  FOR SELECT TO authenticated
  USING (
    vita_private.is_household_member(id)
    OR created_by = (SELECT auth.uid())
  );

CREATE POLICY households_insert_creator ON public.households
  FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()));

CREATE POLICY households_update_manager ON public.households
  FOR UPDATE TO authenticated
  USING (vita_private.can_manage_household(id))
  WITH CHECK (vita_private.can_manage_household(id));

-- Household Members
CREATE POLICY household_members_select_member ON public.household_members
  FOR SELECT TO authenticated
  USING (vita_private.is_household_member(household_id));

CREATE POLICY household_members_insert_owner_or_bootstrap ON public.household_members
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.household_role(household_id) = 'owner'
    OR (
      user_id = (SELECT auth.uid())
      AND role = 'owner'
      AND status = 'active'
      AND EXISTS (
        SELECT 1 FROM public.households h
        WHERE h.id = household_id AND h.created_by = (SELECT auth.uid())
      )
    )
  );

CREATE POLICY household_members_update_owner ON public.household_members
  FOR UPDATE TO authenticated
  USING (vita_private.household_role(household_id) = 'owner')
  WITH CHECK (vita_private.household_role(household_id) = 'owner');

CREATE POLICY household_members_delete_owner ON public.household_members
  FOR DELETE TO authenticated
  USING (vita_private.household_role(household_id) = 'owner');

-- Categories
CREATE POLICY categories_select_member ON public.categories
  FOR SELECT TO authenticated
  USING (vita_private.is_household_member(household_id));

CREATE POLICY categories_insert_writer ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id));

CREATE POLICY categories_update_writer ON public.categories
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id))
  WITH CHECK (vita_private.can_write_household(household_id));

CREATE POLICY categories_delete_manager ON public.categories
  FOR DELETE TO authenticated
  USING (vita_private.can_manage_household(household_id) AND is_system = false);

-- Ledger Accounts
CREATE POLICY ledger_accounts_select ON public.ledger_accounts
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY ledger_accounts_insert ON public.ledger_accounts
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
  );

CREATE POLICY ledger_accounts_update ON public.ledger_accounts
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (
      (visibility = 'shared')
      OR (visibility = 'private' AND owner_user_id = (SELECT auth.uid()))
    )
  );

-- Ledger Journal Entries (read-only via table; writes only via SECURITY DEFINER RPC)
CREATE POLICY ledger_entries_select ON public.ledger_journal_entries
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

-- Ledger Postings (inherits visibility from parent journal entry)
CREATE POLICY ledger_postings_select ON public.ledger_postings
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.ledger_journal_entries je
      WHERE je.id = entry_id
        AND je.household_id = ledger_postings.household_id
        AND vita_private.can_read_scoped_row(je.household_id, je.visibility, je.owner_user_id)
    )
  );

-- Accounts
CREATE POLICY accounts_select ON public.accounts
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY accounts_insert ON public.accounts
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
  );

CREATE POLICY accounts_update ON public.accounts
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (
      (visibility = 'shared')
      OR (visibility = 'private' AND owner_user_id = (SELECT auth.uid()))
    )
  );

-- Income Sources
CREATE POLICY income_sources_select ON public.income_sources
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY income_sources_insert ON public.income_sources
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
  );

CREATE POLICY income_sources_update ON public.income_sources
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

CREATE POLICY income_sources_delete ON public.income_sources
  FOR DELETE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

-- Credit Cards
CREATE POLICY credit_cards_select ON public.credit_cards
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY credit_cards_insert ON public.credit_cards
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
  );

CREATE POLICY credit_cards_update ON public.credit_cards
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

-- Credit Card Statements
CREATE POLICY cc_statements_select ON public.credit_card_statements
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY cc_statements_insert ON public.credit_card_statements
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
  );

CREATE POLICY cc_statements_update ON public.credit_card_statements
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

-- Credit Card Statement Payments
CREATE POLICY cc_payments_select ON public.credit_card_statement_payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.credit_card_statements s
      WHERE s.id = statement_id
        AND s.household_id = credit_card_statement_payments.household_id
        AND vita_private.can_read_scoped_row(s.household_id, s.visibility, s.owner_user_id)
    )
  );

CREATE POLICY cc_payments_insert ON public.credit_card_statement_payments
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND created_by = (SELECT auth.uid())
  );

-- Credit Card Cycle Overrides
CREATE POLICY cc_overrides_select ON public.credit_card_cycle_overrides
  FOR SELECT TO authenticated
  USING (vita_private.is_household_member(household_id));

CREATE POLICY cc_overrides_write ON public.credit_card_cycle_overrides
  FOR ALL TO authenticated
  USING (vita_private.can_write_household(household_id))
  WITH CHECK (vita_private.can_write_household(household_id));

-- Recurring Transactions
CREATE POLICY recurring_select ON public.recurring_transactions
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY recurring_insert ON public.recurring_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
  );

CREATE POLICY recurring_update ON public.recurring_transactions
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

CREATE POLICY recurring_delete ON public.recurring_transactions
  FOR DELETE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

-- Transactions
CREATE POLICY transactions_select ON public.transactions
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY transactions_insert ON public.transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
    AND created_by = (SELECT auth.uid())
  );

CREATE POLICY transactions_update ON public.transactions
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

-- Installments
CREATE POLICY installments_select ON public.installments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = transaction_id
        AND t.household_id = installments.household_id
        AND vita_private.can_read_scoped_row(t.household_id, t.visibility, t.owner_user_id)
    )
  );

CREATE POLICY installments_insert ON public.installments
  FOR INSERT TO authenticated
  WITH CHECK (vita_private.can_write_household(household_id));

CREATE POLICY installments_update ON public.installments
  FOR UPDATE TO authenticated
  USING (vita_private.can_write_household(household_id))
  WITH CHECK (vita_private.can_write_household(household_id));

-- Financial Reserves
CREATE POLICY reserves_select ON public.financial_reserves
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY reserves_insert ON public.financial_reserves
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
  );

CREATE POLICY reserves_update ON public.financial_reserves
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

-- Financial Goals
CREATE POLICY goals_select ON public.financial_goals
  FOR SELECT TO authenticated
  USING (vita_private.can_read_scoped_row(household_id, visibility, owner_user_id));

CREATE POLICY goals_insert ON public.financial_goals
  FOR INSERT TO authenticated
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND owner_user_id = (SELECT auth.uid())
  );

CREATE POLICY goals_update ON public.financial_goals
  FOR UPDATE TO authenticated
  USING (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    vita_private.can_write_household(household_id)
    AND (visibility = 'shared' OR owner_user_id = (SELECT auth.uid()))
  );

-- Goal Allocations (insert via RPC vita_allocate_reserve_to_goal)
CREATE POLICY goal_allocations_select ON public.goal_allocations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.financial_goals g
      WHERE g.id = goal_id
        AND g.household_id = goal_allocations.household_id
        AND vita_private.can_read_scoped_row(g.household_id, g.visibility, g.owner_user_id)
    )
  );

-- Audit Logs (read-only for household members)
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (vita_private.is_household_member(household_id));
