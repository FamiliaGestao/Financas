# Estratégia de Testes — VITA Finance

## Camadas de Validação

1. **Testes Unitários e de Propriedade (`Vitest` + `fast-check`)**:
   - **Domínio e Núcleo (Ciclos A e B)**: `money.test.ts`, `invariants.test.ts`, `fce.test.ts`, `fce-edge.test.ts`, `safe-to-spend.test.ts`, `bie.test.ts`, `cffe.test.ts`, `dme.test.ts`, `goals-rfpe-cle-wee.test.ts`, `simulator-purchase-csv-closure.test.ts`, `privacy.test.ts`, `accounting-chain.test.ts`.
   - **Inteligência Financeira (Ciclo C — 20 Casos Mínimos `C01`–`C20`)**:
     - `src/tests/engines/data-quality-fie.test.ts` (`C01`, `C02`, `C03`, `C04`, `C16`, normalização, MAD>0, MAD=0, amostra <6, categorização adaptativa, inflação do estilo de vida).
     - `src/tests/engines/sie-verification.test.ts` (`C05`, `C06`, `C07`, consolidação anti-sobreposição, economia pontual vs recorrente, verificação com compensação cruzada).
     - `src/tests/engines/fhe-re-fae.test.ts` (`C08`, `C09`, `C10`, `C11`, `C13`, `C14`, `C18`, 5 estágios e regressão não punitiva, teto de 3 missões).
     - `src/tests/engines/backtesting-education.test.ts` (`C15` walk-forward sem vazamento futuro e denominador zero, educação contextual, contratos Ciclo D).
     - `src/tests/integration/intelligence-privacy.test.ts` (`C12`, `C17`, `C19`, `C20` + `assertLocalDevAuthAllowed`).
   - **Gate C+, VITA Copilot & Release V1.0.0 (`D01`–`D20` + V4.0)**:
     - `src/tests/engines/copilot-faic.test.ts` (`D01`–`D09`, `D17`, `D18` + todas as 20 ferramentas `COPILOT_TOOL_REGISTRY`).
     - `src/tests/engines/advanced-import-notifications-reports.test.ts` (`D10`, `D11`, `D15`, `D16`, `receipt_items`, relatórios semanal/mensal, contratos Ciclo E).
     - `src/tests/integration/persistence-contract.test.ts` (`D12`, `D13`, `D14`, `D15`, `D19`, `D20`, paridade `LocalPersistenceRepository` e fail-closed `SupabaseFinancialRepository`).
     - `src/tests/integration/release-v1-integrity.test.ts` (jornada completa de 16 passos, gestão/guarda de papéis, restauração descartável completa `executeDisposableBackupRestore` e orçamento de latência determinística).
   - **Cobertura Alcançada**: 21 arquivos, 80/80 testes — `96,95%` statements, `87,22%` branches, `97,75%` functions, `98,37%` lines (meta mínima de 95% superada).
2. **Testes SQL Reais, Concorrência, Restauração Descartável & Matriz RLS (`@electric-sql/pglite` — PostgreSQL 17 + Remoto `wckltbpgxcncpvqmpidy`)**:
   - 7 suítes PGlite (`rls_and_ledger.test.ts`, `cycle_b_planning.test.ts`, `cycle_c_intelligence.test.ts`, `cycle_d_copilot_and_parity.test.ts`, `cycle_release_v1_hardening.test.ts`, `cycle_release_v1_atomic_concurrency.test.ts`, `backup_disposable_db_restore.test.ts`): 17/17 testes validando migrações `000001`–`000006`, `vita_commit_financial_unit`, concorrência de 2 usuários sem perda de atualização, OCC + rollback integral e restauração efetiva de `BackupBundle` em banco PostgreSQL 17 descartável.
   - Homologação remota no PostgreSQL 17 hospedado (`wckltbpgxcncpvqmpidy`) em transação isolada com `ROLLBACK` confirmando isolamento multi-família, RLS, privacidade, atomicidade e concorrência sem dados residuais.
3. **Testes E2E, Responsividade e Acessibilidade (`Playwright` + `@axe-core/playwright`)**:
   - 4 suítes (`vita-core.spec.ts`, `vita-planning.spec.ts`, `vita-intelligence.spec.ts`, `vita-copilot-rc.spec.ts`) em `1440×900` (desktop) e `390×844` (mobile) usando `.vita-test-e2e-data` isolado: fluxos aprovados, PWA `/manifest.webmanifest` HTTP 200, zero overflow horizontal, zero erros de console e zero violações críticas/sérias WCAG AA.
