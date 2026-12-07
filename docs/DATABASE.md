# Banco de Dados — VITA Finance

Migração inicial: [`supabase/migrations/20261207000001_vita_core_schema.sql`](../supabase/migrations/20261207000001_vita_core_schema.sql)

## Padrões Aplicados

- **Chaves Primárias**: `UUID` gerado via `gen_random_uuid()` nativo do PostgreSQL 13+.
- **Valores Monetários**: `BIGINT` em centavos; taxas/proporções em `NUMERIC`.
- **Isolamento Cross-Tenant**: Foreign keys compostas `(household_id, id)` impedindo referências entre famílias distintas.
- **Integridade Contábil**:
  - Constraint triggers `DEFERRABLE INITIALLY DEFERRED` em `ledger_journal_entries` e `ledger_postings` exigindo `COUNT(postings) >= 2` e `SUM(amount_cents) = 0` no `COMMIT`.
  - Triggers de imutabilidade bloqueando `DELETE` e `UPDATE` indevido em `ledger_postings`, `ledger_journal_entries` e `audit_logs`.
  - Gravação direta no ledger revogada para `authenticated` e `anon`; alterações passam exclusivamente pelas RPCs `vita_post_journal_entry` e `vita_reverse_journal_entry`.
- **Concorrência**:
  - Lock determinístico ordenado (`ORDER BY id FOR UPDATE`) nas contas do ledger.
  - Lock exclusivo na reserva em `vita_allocate_reserve_to_goal` prevenindo sobre-alocação concorrente entre integrantes da família.
- **Views**: `v_account_balances` criada com `WITH (security_invoker = true)` para respeitar integralmente as políticas RLS do usuário chamador.
