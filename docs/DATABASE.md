# Banco de Dados & Matriz de Paridade — VITA Finance

## Migrações Versionadas & Hashes SHA-256

1. **Ciclo A (Preservada integralmente)**:
   - Arquivo: [`supabase/migrations/20261207000001_vita_core_schema.sql`](../supabase/migrations/20261207000001_vita_core_schema.sql)
   - SHA-256: `45BFA107C7B3FDB5B21BA73292ADA66126C98F029289FC16FCD3189783A47C96`
2. **Ciclo B (Preservada integralmente)**:
   - Arquivo: [`supabase/migrations/20261207000002_vita_planning_schema.sql`](../supabase/migrations/20261207000002_vita_planning_schema.sql)
   - SHA-256: `3928CE9066CA0EC70E616AFCD7907F5385E4DA4040F21BB5A2A32202B49602B9`
3. **Ciclo C (Preservada integralmente)**:
   - Arquivo: [`supabase/migrations/20261207000003_vita_intelligence_schema.sql`](../supabase/migrations/20261207000003_vita_intelligence_schema.sql)
   - SHA-256: `B05E71C4190FCE55755106D2D175E9E7BC445C797D442D0897573102C53EB754`
4. **Ciclo D + Gate C+ (Preservada integralmente)**:
   - Arquivo: [`supabase/migrations/20261207000004_vita_copilot_and_parity_schema.sql`](../supabase/migrations/20261207000004_vita_copilot_and_parity_schema.sql)
   - SHA-256: `D71F7CDF30D947D371AC29ECCBB27E90FA79CF047FE19CB7F6B5E6599B69EE60`
5. **Release V1.0.0 Hardening (Incremental V4.0 — Aplicada em `wckltbpgxcncpvqmpidy`)**:
   - Arquivo: [`supabase/migrations/20261207000005_vita_release_hardening.sql`](../supabase/migrations/20261207000005_vita_release_hardening.sql)
   - SHA-256: `279850A74F011C274D01D54E90264191330C0DD4811D5AD24C0F9548C4439573`
6. **Release V1.0.0 Atomic Sync & Concurrency (Incremental V4.1 — Aplicada em `wckltbpgxcncpvqmpidy`)**:
   - Arquivo: [`supabase/migrations/20261207000006_vita_atomic_sync_and_concurrency.sql`](../supabase/migrations/20261207000006_vita_atomic_sync_and_concurrency.sql)
   - SHA-256: `2D12E8A006763792001262CAF76484D201A0A9C9459CC25A41C6FC36D3A4EB95`

## Entidades, Atomicidade & Concorrência Adicionadas para V1.0.0 (`000005` + `000006`)

- **Hardening de Segurança & Advisors Supabase (`000005`)**:
  - `SET search_path = ''` garantido nas funções de trigger `vita_private.touch_updated_at()`, `vita_private.prevent_posted_ledger_mutation()` e `vita_private.guard_ownership_columns()`.
  - Desdobramento de políticas `FOR ALL` em políticas explícitas (`INSERT`, `UPDATE`, `DELETE`) em `credit_card_cycle_overrides`, `budget_categories`, `seasonal_events` e `financial_preferences` (eliminando avisos `multiple_permissive_policies`).
  - Advisors remotos executados com **0 erros** e **0 avisos** de `function_search_path_mutable` ou `multiple_permissive_policies`.
- **Onboarding, Convites e Gestão de Papéis (`000005`)**:
  - Colunas de onboarding adicionadas em `public.households` (`essential_monthly_estimate_cents`, `essential_data_status`, `desired_standard_monthly_cents`, `has_confirmed_no_debts`).
  - Nova tabela `public.household_invitations` com `ENABLE + FORCE ROW LEVEL SECURITY`.
  - 3 novas RPCs `SECURITY DEFINER`: `vita_bootstrap_user_household`, `vita_accept_household_invite` e `vita_update_member_role`.
  - Bucket privado `vita-receipts` provisionado condicionalmente no `storage` com políticas restritas ao membro do domicílio.
- **Commit Atômico & Controle de Concorrência (`000006`)**:
  - RPC `SECURITY DEFINER` `public.vita_commit_financial_unit(p_household_id uuid, p_payload jsonb)` consolidando contas contábeis, contas financeiras (OCC em `expected_reconciled_balance_cents`), cartões, faturas (acumulação atômica de deltas `FOR UPDATE`), lançamentos/estornos contábeis, transações, parcelas, pagamentos e amortizações de dívida em **uma única transação ACID**.
  - Entidades geradas nos serviços usam UUID RFC-4122 nativo (`crypto.randomUUID()`), alinhando IDs retornados pelas APIs aos IDs reais no PostgreSQL.

## Ligação Completa de Serviços ao Supabase (`request-dataset-context` + `supabase-dataset-adapter`)

- **Bridge Transacional por Requisição**: `runWithHouseholdDataset(userId, fn)` (`src/repositories/request-dataset-context.ts`) injeta o estado completo do domicílio via RLS (`supabase-dataset-adapter.ts`) no `AsyncLocalStorage`, delegando gravações contábeis e sensíveis exclusivamente às RPCs `SECURITY DEFINER` e mantendo 100% de compatibilidade com os 14 motores financeiros sem fallback silencioso para disco (`D12`).

Ver matriz completa de paridade em [`docs/PERSISTENCE_PARITY.md`](PERSISTENCE_PARITY.md).
