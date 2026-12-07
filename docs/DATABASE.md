# Banco de Dados & Matriz de Paridade — VITA Finance

## Migrações Versionadas & Hashes SHA-256

1. **Ciclo A (Preservada integralmente)**:
   - Arquivo: [`supabase/migrations/20261207000001_vita_core_schema.sql`](../supabase/migrations/20261207000001_vita_core_schema.sql)
   - SHA-256: `45BFA107C7B3FDB5B21BA73292ADA66126C98F029289FC16FCD3189783A47C96`
2. **Ciclo B (Preservada integralmente)**:
   - Arquivo: [`supabase/migrations/20261207000002_vita_planning_schema.sql`](../supabase/migrations/20261207000002_vita_planning_schema.sql)
   - SHA-256: `B823C66D5211ED841877CF5554D59918DF8362251959EBB07E9205B8FF0F349F`
3. **Ciclo C (Incremental)**:
   - Arquivo: [`supabase/migrations/20261207000003_vita_intelligence_schema.sql`](../supabase/migrations/20261207000003_vita_intelligence_schema.sql)
   - SHA-256: `0EAA9719D4A832DBC3F75A955678B408AD1C10709C0037F1A92B54FB78FF393A`
4. **Ciclo D + Gate C+ (Incremental)**:
   - Arquivo: [`supabase/migrations/20261207000004_vita_copilot_and_parity_schema.sql`](../supabase/migrations/20261207000004_vita_copilot_and_parity_schema.sql)
   - SHA-256: `B9FD8B6A884930E2B2843841526512CC2795D9F120DAE48FB6D1812AB0DC0096`

## Entidades & RPCs Adicionadas no Ciclo D + Gate C+
- **7 Novas Tabelas (`FORCE ROW LEVEL SECURITY` + `guard_ownership_columns()`)**: `ai_quota_configs`, `ai_usage_ledger`, `copilot_conversations` (`messages` JSONB), `copilot_draft_actions`, `notifications`, `notification_preferences` e `receipt_items`.
- **3 RPCs Transacionais `SECURITY DEFINER`**: `vita_record_installment_purchase`, `vita_consume_ai_quota` (`FOR UPDATE`) e `vita_apply_draft_action` (revalidação de `context_fingerprint` e `status`).

Ver matriz completa de 12 colunas em [`docs/PERSISTENCE_PARITY.md`](PERSISTENCE_PARITY.md).

## Entidades Adicionadas / Evoluídas no Ciclo C

- **Evolução de tabelas existentes (sem duplicação)**: `financial_preferences` (`scope_type`, `confidence_status`, `is_inferred`, `is_protected_override`, `corrected_by`, `evidence`) e `financial_snapshots` (`data_quality_summary`, `maturity_levels`, `fhs_version`, `source_reference`).
- **Novas tabelas**: `financial_patterns` (com `UNIQUE (household_id, visibility, owner_user_id, idempotency_key)`), `merchant_category_mappings`, `data_quality_assessments`, `financial_forecasts`, `financial_health_scores` (`UNIQUE` por `engine_version`), `savings_opportunities` (com `overlap_group_id` e `idempotency_key`), `recommendations` (com `dedup_key`), `recommendation_feedback`, `financial_missions` e `savings_results`.

Todas as tabelas aplicam FKs compostas `(household_id, id)` anti cross-tenant, `ENABLE + FORCE ROW LEVEL SECURITY`, triggers `vita_private.guard_ownership_columns()`, `GRANT` mínimo `TO authenticated` e políticas explícitas usando `(SELECT auth.uid())`.

## Matriz de Paridade de Persistência Local vs Remota

| Domínio / Capacidade | `LocalStore` (`.vita-data`) | `SupabaseRepository` / Schema SQL | Estado Real |
|---|---|---|---|
| Resolução estrita de modo (`runtime-mode.ts`) | Permitido apenas em dev local | Bloqueia fallback silencioso em prod/Vercel | **Implementado e testado** |
| Ledger (`vita_post_journal_entry`, estorno, saldos `v_account_balances`) | CRUD + ledger em JSON BigInt | RPCs `SECURITY DEFINER` + View `security_invoker` | **SQL testado · Remoto pronto p/ uso** |
| Alocação concorrente Reserva → Meta | Atômico síncrono no dataset | `vita_allocate_reserve_to_goal` (`FOR UPDATE`) | **SQL testado · Remoto pronto p/ uso** |
| Contas, Cartões, Transações, Recorrências | 100% operacional via APIs | Schema `000001` + RLS completo; leitura via serviços usa `LocalStore` em modo local | **Schema completo · CRUD remoto pendente de ligação de serviços** |
| Planejamento Ciclo B (Orçamentos, Dívidas, Metas, Patrimônio, Simulador, CSV, Fechamento) | 100% operacional via `PlanningService` | Schema `000002` + RLS testado em PGlite; serviços aguardam projeto Supabase pessoal para ligação direta | **Schema completo · Local operacional** |
| Memória Financeira, FHS e Feedback (Ciclo C) | 100% operacional via `IntelligenceService` | Schema `000003` + métodos tipados (`fetchFinancialPreferences`, `upsertFinancialPreference`, `saveFinancialHealthScore`, `saveRecommendationFeedback`) | **Schema + repositório tipado prontos · Aguardando projeto Supabase pessoal** |
| Padrões, Oportunidades, Missões, Backtesting e Verificação (Ciclo C) | 100% operacional via `IntelligenceService` | Schema `000003` + RLS testado em PGlite; ligação direta dos demais repositórios planejada na homologação remota | **Schema completo · Local operacional** |
