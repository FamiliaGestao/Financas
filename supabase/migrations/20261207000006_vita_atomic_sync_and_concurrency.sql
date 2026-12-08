-- =============================================================================
-- VITA Finance - Migration 000006: Atomic Financial Unit Commit & Concurrency
-- =============================================================================
-- Garante atomicidade transacional (ACID) para unidades financeiras relacionadas
-- (ledger + transações + faturas + parcelas + pagamentos + dívidas) e controle
-- de concorrência (deltas acumulativos FOR UPDATE + Optimistic Concurrency Control)
-- quando múltiplos integrantes da mesma família operam simultaneamente.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.vita_commit_financial_unit(
  p_household_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item jsonb;
  v_je_map jsonb := '{}'::jsonb;
  v_stmt_map jsonb := '{}'::jsonb;
  v_created_je uuid;
  v_orig_je uuid;
  v_actual_stmt uuid;
  v_resolved_je uuid;
  v_resolved_stmt uuid;
  v_acc public.accounts%ROWTYPE;
  v_card public.credit_cards%ROWTYPE;
  v_stmt public.credit_card_statements%ROWTYPE;
  v_tx public.transactions%ROWTYPE;
  v_debt public.debts%ROWTYPE;
  v_new_total bigint;
  v_new_paid bigint;
  v_new_surplus bigint;
  v_new_balance bigint;
  v_new_rem_inst smallint;
  v_expected_bal bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT vita_private.can_write_household(p_household_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_HOUSEHOLD_WRITE';
  END IF;

  -- 1. Ledger Accounts
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'ledgerAccountsAdded', '[]'::jsonb))
  LOOP
    INSERT INTO public.ledger_accounts (
      id, household_id, name, account_type, visibility, owner_user_id, is_active
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      v_item->>'name',
      v_item->>'accountType',
      COALESCE(v_item->>'visibility', 'shared'),
      v_uid,
      true
    );
  END LOOP;

  -- 2. Contas financeiras (Inserção e Atualização com OCC)
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'accountsAdded', '[]'::jsonb))
  LOOP
    INSERT INTO public.accounts (
      id, household_id, name, account_kind, ledger_account_id,
      reconciled_balance_cents, reconciled_at, overdraft_limit_cents,
      is_protected, visibility, owner_user_id, is_archived
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      v_item->>'name',
      v_item->>'accountKind',
      (v_item->>'ledgerAccountId')::uuid,
      COALESCE((v_item->>'reconciledBalanceCents')::bigint, 0),
      NULLIF(v_item->>'reconciledAt', '')::timestamptz,
      COALESCE((v_item->>'overdraftLimitCents')::bigint, 0),
      COALESCE((v_item->>'isProtected')::boolean, false),
      COALESCE(v_item->>'visibility', 'shared'),
      v_uid,
      COALESCE((v_item->>'isArchived')::boolean, false)
    );
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'accountsUpdated', '[]'::jsonb))
  LOOP
    SELECT * INTO v_acc
    FROM public.accounts
    WHERE id = (v_item->>'id')::uuid AND household_id = p_household_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: %', v_item->>'id';
    END IF;
    IF v_acc.visibility = 'private' AND v_acc.owner_user_id <> v_uid THEN
      RAISE EXCEPTION 'FORBIDDEN_PRIVATE_RECORD';
    END IF;

    IF v_item ? 'expectedReconciledBalanceCents' THEN
      v_expected_bal := (v_item->>'expectedReconciledBalanceCents')::bigint;
      IF v_acc.reconciled_balance_cents <> v_expected_bal THEN
        RAISE EXCEPTION 'CONCURRENT_MODIFICATION_CONFLICT: account % modified concurrently', v_acc.id;
      END IF;
    END IF;

    UPDATE public.accounts
    SET name = COALESCE(v_item->>'name', v_acc.name),
        reconciled_balance_cents = COALESCE((v_item->>'reconciledBalanceCents')::bigint, v_acc.reconciled_balance_cents),
        reconciled_at = CASE WHEN v_item ? 'reconciledAt' THEN NULLIF(v_item->>'reconciledAt', '')::timestamptz ELSE v_acc.reconciled_at END,
        overdraft_limit_cents = COALESCE((v_item->>'overdraftLimitCents')::bigint, v_acc.overdraft_limit_cents),
        is_protected = COALESCE((v_item->>'isProtected')::boolean, v_acc.is_protected),
        is_archived = COALESCE((v_item->>'isArchived')::boolean, v_acc.is_archived),
        updated_at = now()
    WHERE id = v_acc.id;
  END LOOP;

  -- 3. Cartões de Crédito
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'creditCardsAdded', '[]'::jsonb))
  LOOP
    INSERT INTO public.credit_cards (
      id, household_id, name, last4, limit_cents, closing_day, due_day,
      liability_ledger_account_id, default_payment_account_id,
      recognition_policy, visibility, owner_user_id, is_archived
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      v_item->>'name',
      NULLIF(v_item->>'last4', ''),
      (v_item->>'limitCents')::bigint,
      (v_item->>'closingDay')::smallint,
      (v_item->>'dueDay')::smallint,
      (v_item->>'liabilityLedgerAccountId')::uuid,
      NULLIF(v_item->>'defaultPaymentAccountId', '')::uuid,
      COALESCE(v_item->>'recognitionPolicy', 'full_on_purchase'),
      COALESCE(v_item->>'visibility', 'shared'),
      v_uid,
      COALESCE((v_item->>'isArchived')::boolean, false)
    );
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'creditCardsUpdated', '[]'::jsonb))
  LOOP
    SELECT * INTO v_card
    FROM public.credit_cards
    WHERE id = (v_item->>'id')::uuid AND household_id = p_household_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'CARD_NOT_FOUND';
    END IF;
    IF v_card.visibility = 'private' AND v_card.owner_user_id <> v_uid THEN
      RAISE EXCEPTION 'FORBIDDEN_PRIVATE_RECORD';
    END IF;

    UPDATE public.credit_cards
    SET name = COALESCE(v_item->>'name', v_card.name),
        limit_cents = COALESCE((v_item->>'limitCents')::bigint, v_card.limit_cents),
        closing_day = COALESCE((v_item->>'closingDay')::smallint, v_card.closing_day),
        due_day = COALESCE((v_item->>'dueDay')::smallint, v_card.due_day),
        default_payment_account_id = NULLIF(v_item->>'defaultPaymentAccountId', '')::uuid,
        is_archived = COALESCE((v_item->>'isArchived')::boolean, v_card.is_archived),
        updated_at = now()
    WHERE id = v_card.id;
  END LOOP;

  -- 4. Faturas de Cartão (Upsert + Acumulação atômica de deltas para evitar perda em compras simultâneas)
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'statementsAdded', '[]'::jsonb))
  LOOP
    INSERT INTO public.credit_card_statements (
      id, household_id, credit_card_id, cycle_year, cycle_month,
      closing_date, due_date, total_cents, paid_cents, credit_surplus_cents,
      status, visibility, owner_user_id
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      (v_item->>'creditCardId')::uuid,
      (v_item->>'cycleYear')::smallint,
      (v_item->>'cycleMonth')::smallint,
      (v_item->>'closingDate')::date,
      (v_item->>'dueDate')::date,
      COALESCE((v_item->>'totalCents')::bigint, 0),
      COALESCE((v_item->>'paidCents')::bigint, 0),
      COALESCE((v_item->>'creditSurplusCents')::bigint, 0),
      COALESCE(v_item->>'status', 'open'),
      COALESCE(v_item->>'visibility', 'shared'),
      v_uid
    )
    ON CONFLICT (credit_card_id, cycle_year, cycle_month)
    DO UPDATE SET
      total_cents = public.credit_card_statements.total_cents + EXCLUDED.total_cents,
      paid_cents = public.credit_card_statements.paid_cents + EXCLUDED.paid_cents,
      credit_surplus_cents = public.credit_card_statements.credit_surplus_cents + EXCLUDED.credit_surplus_cents,
      status = CASE
        WHEN public.credit_card_statements.total_cents + EXCLUDED.total_cents > 0
          AND public.credit_card_statements.paid_cents + EXCLUDED.paid_cents >= public.credit_card_statements.total_cents + EXCLUDED.total_cents
        THEN 'paid'
        WHEN public.credit_card_statements.paid_cents + EXCLUDED.paid_cents > 0
        THEN 'partial'
        ELSE 'open'
      END,
      updated_at = now()
    RETURNING id INTO v_actual_stmt;

    v_stmt_map := jsonb_set(v_stmt_map, ARRAY[v_item->>'id'], to_jsonb(v_actual_stmt::text));
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'statementsUpdated', '[]'::jsonb))
  LOOP
    SELECT * INTO v_stmt
    FROM public.credit_card_statements
    WHERE id = (v_item->>'id')::uuid AND household_id = p_household_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'STATEMENT_NOT_FOUND';
    END IF;
    IF v_stmt.visibility = 'private' AND v_stmt.owner_user_id <> v_uid THEN
      RAISE EXCEPTION 'FORBIDDEN_PRIVATE_RECORD';
    END IF;

    v_new_total := GREATEST(0, v_stmt.total_cents + COALESCE((v_item->>'deltaTotalCents')::bigint, 0));
    v_new_paid := GREATEST(0, v_stmt.paid_cents + COALESCE((v_item->>'deltaPaidCents')::bigint, 0));
    v_new_surplus := GREATEST(0, v_stmt.credit_surplus_cents + COALESCE((v_item->>'deltaSurplusCents')::bigint, 0));

    UPDATE public.credit_card_statements
    SET total_cents = v_new_total,
        paid_cents = v_new_paid,
        credit_surplus_cents = v_new_surplus,
        status = CASE
          WHEN v_new_total > 0 AND v_new_paid >= v_new_total THEN 'paid'
          WHEN v_new_paid > 0 AND v_new_paid < v_new_total THEN 'partial'
          ELSE COALESCE(v_item->>'status', v_stmt.status)
        END,
        updated_at = now()
    WHERE id = v_stmt.id;
  END LOOP;

  -- 5. Ledger Journal Entries & Reversals (via RPCs canônicas)
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'journalEntriesAdded', '[]'::jsonb))
  LOOP
    v_created_je := public.vita_post_journal_entry(
      p_household_id,
      (v_item->>'entryDate')::date,
      v_item->>'description',
      v_item->>'eventType',
      v_item->'postings',
      NULLIF(v_item->>'idempotencyKey', ''),
      COALESCE(v_item->>'visibility', 'shared')
    );
    v_je_map := jsonb_set(v_je_map, ARRAY[v_item->>'logicalId'], to_jsonb(v_created_je::text));
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'journalReversalsAdded', '[]'::jsonb))
  LOOP
    v_orig_je := COALESCE(
      NULLIF(v_je_map->>(v_item->>'reversesEntryId'), '')::uuid,
      (v_item->>'reversesEntryId')::uuid
    );
    v_created_je := public.vita_reverse_journal_entry(
      p_household_id,
      v_orig_je,
      (v_item->>'reversalDate')::date,
      COALESCE(NULLIF(v_item->>'reason', ''), 'Estorno solicitado')
    );
    v_je_map := jsonb_set(v_je_map, ARRAY[v_item->>'logicalId'], to_jsonb(v_created_je::text));
  END LOOP;

  -- 6. Transações
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'transactionsAdded', '[]'::jsonb))
  LOOP
    v_resolved_je := CASE
      WHEN NULLIF(v_item->>'journalEntryId', '') IS NULL THEN NULL
      ELSE COALESCE(
        NULLIF(v_je_map->>(v_item->>'journalEntryId'), '')::uuid,
        (v_item->>'journalEntryId')::uuid
      )
    END;

    INSERT INTO public.transactions (
      id, household_id, idempotency_key, kind, status, description, amount_cents,
      purchase_date, due_date, settled_date, payment_method, account_id,
      destination_account_id, credit_card_id, category_id, income_source_id,
      recurring_id, parent_transaction_id, reversed_transaction_id, journal_entry_id,
      installment_count, notes, data_status, visibility, owner_user_id, created_by
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      NULLIF(v_item->>'idempotencyKey', ''),
      v_item->>'kind',
      v_item->>'status',
      v_item->>'description',
      (v_item->>'amountCents')::bigint,
      (v_item->>'purchaseDate')::date,
      NULLIF(v_item->>'dueDate', '')::date,
      NULLIF(v_item->>'settledDate', '')::date,
      v_item->>'paymentMethod',
      NULLIF(v_item->>'accountId', '')::uuid,
      NULLIF(v_item->>'destinationAccountId', '')::uuid,
      NULLIF(v_item->>'creditCardId', '')::uuid,
      NULLIF(v_item->>'categoryId', '')::uuid,
      NULLIF(v_item->>'incomeSourceId', '')::uuid,
      NULLIF(v_item->>'recurringId', '')::uuid,
      NULLIF(v_item->>'parentTransactionId', '')::uuid,
      NULLIF(v_item->>'reversedTransactionId', '')::uuid,
      v_resolved_je,
      COALESCE((v_item->>'installmentCount')::smallint, 1),
      NULLIF(v_item->>'notes', ''),
      COALESCE(v_item->>'dataStatus', 'confirmed'),
      COALESCE(v_item->>'visibility', 'shared'),
      v_uid,
      v_uid
    );
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'transactionsUpdated', '[]'::jsonb))
  LOOP
    SELECT * INTO v_tx
    FROM public.transactions
    WHERE id = (v_item->>'id')::uuid AND household_id = p_household_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'TRANSACTION_NOT_FOUND';
    END IF;
    IF v_tx.visibility = 'private' AND v_tx.owner_user_id <> v_uid THEN
      RAISE EXCEPTION 'FORBIDDEN_PRIVATE_RECORD';
    END IF;

    UPDATE public.transactions
    SET status = COALESCE(v_item->>'status', v_tx.status),
        description = COALESCE(v_item->>'description', v_tx.description),
        category_id = CASE WHEN v_item ? 'categoryId' THEN NULLIF(v_item->>'categoryId', '')::uuid ELSE v_tx.category_id END,
        settled_date = CASE WHEN v_item ? 'settledDate' THEN NULLIF(v_item->>'settledDate', '')::date ELSE v_tx.settled_date END,
        notes = CASE WHEN v_item ? 'notes' THEN NULLIF(v_item->>'notes', '') ELSE v_tx.notes END,
        data_status = COALESCE(v_item->>'dataStatus', v_tx.data_status),
        updated_at = now()
    WHERE id = v_tx.id;
  END LOOP;

  -- 7. Parcelas & Pagamentos de Fatura
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'installmentsAdded', '[]'::jsonb))
  LOOP
    v_resolved_stmt := CASE
      WHEN NULLIF(v_item->>'statementId', '') IS NULL THEN NULL
      ELSE COALESCE(
        NULLIF(v_stmt_map->>(v_item->>'statementId'), '')::uuid,
        (v_item->>'statementId')::uuid
      )
    END;

    INSERT INTO public.installments (
      id, household_id, transaction_id, credit_card_id, statement_id,
      installment_number, total_installments, amount_cents, due_date, status
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      (v_item->>'transactionId')::uuid,
      (v_item->>'creditCardId')::uuid,
      v_resolved_stmt,
      (v_item->>'installmentNumber')::smallint,
      (v_item->>'totalInstallments')::smallint,
      (v_item->>'amountCents')::bigint,
      (v_item->>'dueDate')::date,
      COALESCE(v_item->>'status', 'scheduled')
    );
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'installmentsUpdated', '[]'::jsonb))
  LOOP
    UPDATE public.installments
    SET statement_id = COALESCE(NULLIF(v_item->>'statementId', '')::uuid, statement_id),
        status = COALESCE(v_item->>'status', status)
    WHERE id = (v_item->>'id')::uuid AND household_id = p_household_id;
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'statementPaymentsAdded', '[]'::jsonb))
  LOOP
    v_resolved_stmt := COALESCE(
      NULLIF(v_stmt_map->>(v_item->>'statementId'), '')::uuid,
      (v_item->>'statementId')::uuid
    );
    v_resolved_je := COALESCE(
      NULLIF(v_je_map->>(v_item->>'journalEntryId'), '')::uuid,
      (v_item->>'journalEntryId')::uuid
    );

    INSERT INTO public.credit_card_statement_payments (
      id, household_id, statement_id, credit_card_id, account_id,
      amount_cents, payment_date, payment_kind, journal_entry_id, created_by
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      v_resolved_stmt,
      (v_item->>'creditCardId')::uuid,
      (v_item->>'accountId')::uuid,
      (v_item->>'amountCents')::bigint,
      (v_item->>'paymentDate')::date,
      v_item->>'paymentKind',
      v_resolved_je,
      v_uid
    );
  END LOOP;

  -- 8. Dívidas & Pagamentos de Dívidas (Subtração atômica de principal FOR UPDATE)
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'debtsAdded', '[]'::jsonb))
  LOOP
    INSERT INTO public.debts (
      id, household_id, creditor, debt_type, original_amount_cents,
      current_balance_cents, monthly_interest_rate_bps, annual_cet_bps,
      total_installments, remaining_installments, installment_amount_cents,
      due_day, informed_payoff_cents, contract_terms, status, data_status,
      visibility, owner_user_id
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      v_item->>'creditor',
      v_item->>'debtType',
      NULLIF(v_item->>'originalAmountCents', '')::bigint,
      (v_item->>'currentBalanceCents')::bigint,
      NULLIF(v_item->>'monthlyInterestRateBps', '')::integer,
      NULLIF(v_item->>'annualCetBps', '')::integer,
      NULLIF(v_item->>'totalInstallments', '')::smallint,
      NULLIF(v_item->>'remainingInstallments', '')::smallint,
      NULLIF(v_item->>'installmentAmountCents', '')::bigint,
      NULLIF(v_item->>'dueDay', '')::smallint,
      NULLIF(v_item->>'informedPayoffCents', '')::bigint,
      NULLIF(v_item->>'contractTerms', ''),
      COALESCE(v_item->>'status', 'active'),
      COALESCE(v_item->>'dataStatus', 'confirmed'),
      COALESCE(v_item->>'visibility', 'shared'),
      v_uid
    );
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'debtsUpdated', '[]'::jsonb))
  LOOP
    SELECT * INTO v_debt
    FROM public.debts
    WHERE id = (v_item->>'id')::uuid AND household_id = p_household_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'DEBT_NOT_FOUND';
    END IF;
    IF v_debt.visibility = 'private' AND v_debt.owner_user_id <> v_uid THEN
      RAISE EXCEPTION 'FORBIDDEN_PRIVATE_RECORD';
    END IF;

    v_new_balance := v_debt.current_balance_cents - COALESCE((v_item->>'deltaPrincipalCents')::bigint, 0);
    IF v_new_balance < 0 THEN
      RAISE EXCEPTION 'CONCURRENT_MODIFICATION_CONFLICT: debt % balance below zero', v_debt.id;
    END IF;

    v_new_rem_inst := CASE
      WHEN v_debt.remaining_installments IS NULL THEN NULL
      ELSE GREATEST(0, v_debt.remaining_installments - COALESCE((v_item->>'deltaRemainingInstallments')::smallint, 0))::smallint
    END;

    UPDATE public.debts
    SET current_balance_cents = v_new_balance,
        remaining_installments = v_new_rem_inst,
        status = CASE WHEN v_new_balance = 0 THEN 'paid_off' ELSE COALESCE(v_item->>'status', v_debt.status) END,
        data_status = COALESCE(v_item->>'dataStatus', v_debt.data_status),
        updated_at = now()
    WHERE id = v_debt.id;
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'debtPaymentsAdded', '[]'::jsonb))
  LOOP
    v_resolved_je := CASE
      WHEN NULLIF(v_item->>'journalEntryId', '') IS NULL THEN NULL
      ELSE COALESCE(
        NULLIF(v_je_map->>(v_item->>'journalEntryId'), '')::uuid,
        (v_item->>'journalEntryId')::uuid
      )
    END;

    INSERT INTO public.debt_payments (
      id, household_id, debt_id, account_id, payment_date,
      principal_cents, interest_and_fees_cents, journal_entry_id, created_by
    ) VALUES (
      (v_item->>'id')::uuid,
      p_household_id,
      (v_item->>'debtId')::uuid,
      (v_item->>'accountId')::uuid,
      (v_item->>'paymentDate')::date,
      (v_item->>'principalCents')::bigint,
      (v_item->>'interestAndFeesCents')::bigint,
      v_resolved_je,
      v_uid
    );
  END LOOP;

  RETURN jsonb_build_object(
    'committed', true,
    'journalEntryMap', v_je_map,
    'statementMap', v_stmt_map
  );
END;
$$;

REVOKE ALL ON FUNCTION public.vita_commit_financial_unit(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vita_commit_financial_unit(uuid, jsonb) TO authenticated;
