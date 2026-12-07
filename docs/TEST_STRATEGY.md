# Estratégia de Testes — VITA Finance

## Camadas de Validação

1. **Testes Unitários e de Propriedade (`Vitest` + `fast-check`)**:
   - Precisão monetária (`src/tests/domain/money.test.ts`), invariantes (`invariants.test.ts`), casos contábeis do FCE (`fce.test.ts`, `fce-edge.test.ts`), SafeToSpend + benchmark p95 (`safe-to-spend.test.ts`) e guardas de segurança/privacidade (`privacy.test.ts`).
   - Meta de cobertura >= 95% em `src/domain` e `src/engines`.
2. **Testes SQL Reais e Matriz RLS (`@electric-sql/pglite` — PostgreSQL 17)**:
   - `supabase/tests/rls_and_ledger.test.ts` executa a migração completa e valida triggers de balanço, imutabilidade, FKs compostas cross-tenant, alocação concorrente de reservas (Caso F) e matriz RLS (`owner`, `partner`, `member`, `viewer`, `revoked`, `other_household`, `anon`, e `v_account_balances`).
3. **Testes E2E, Responsividade e Acessibilidade (`Playwright` + `@axe-core/playwright`)**:
   - `src/tests/e2e/vita-core.spec.ts` executado contra o build de produção em `1440×900` (desktop) e `390×844` (mobile), verificando fluxos reais, zero overflow horizontal, zero erros de console e zero violações críticas/sérias de acessibilidade.
