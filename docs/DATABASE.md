# Banco de Dados — VITA Finance

## Migrações Versionadas & Hashes SHA-256

1. **Ciclo A (Preservada integralmente)**:
   - Arquivo: [`supabase/migrations/20261207000001_vita_core_schema.sql`](../supabase/migrations/20261207000001_vita_core_schema.sql)
   - SHA-256: `45BFA107C7B3FDB5B21BA73292ADA66126C98F029289FC16FCD3189783A47C96`
2. **Ciclo B (Incremental)**:
   - Arquivo: [`supabase/migrations/20261207000002_vita_planning_schema.sql`](../supabase/migrations/20261207000002_vita_planning_schema.sql)
   - SHA-256: `B823C66D5211ED841877CF5554D59918DF8362251959EBB07E9205B8FF0F349F`

## Entidades Adicionadas no Ciclo B

- **Orçamentos**: `budgets` (versionada com `status` `draft | approved | superseded`), `budget_categories`, `seasonal_events`.
- **Dívidas**: `debts`, `debt_payments`.
- **Patrimônio**: `assets`, `asset_valuations`.
- **Simulações e Compras**: `simulation_scenarios`, `purchase_evaluations`.
- **Importação & Fechamento**: `import_batches` (`UNIQUE (household_id, file_hash)`), `monthly_closures` (`CHECK (NOT is_reconciled OR reconciliation_diff_cents = 0)` e `UNIQUE (household_id, cycle_year, cycle_month, version)`).
- **Preparação Ciclo C**: `financial_snapshots`, `financial_preferences`.

Todas as tabelas aplicam FKs compostas `(household_id, id)` anti cross-tenant, `ENABLE + FORCE ROW LEVEL SECURITY`, triggers `vita_private.guard_ownership_columns()` e políticas explícitas `TO authenticated`.
