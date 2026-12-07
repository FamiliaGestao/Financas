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
   - **Gate C+, VITA Copilot & RC 1.0 (Ciclo D — Casos `D01`–`D20`)**:
     - `src/tests/engines/copilot-faic.test.ts` (`D01`–`D09`, `D17`, `D18` + todas as 20 ferramentas `COPILOT_TOOL_REGISTRY`).
     - `src/tests/engines/advanced-import-notifications-reports.test.ts` (`D10`, `D11`, `D15`, `D16`, `receipt_items`, relatórios semanal/mensal, contratos Ciclo E).
     - `src/tests/integration/persistence-contract.test.ts` (`D12`, `D13`, `D14`, `D15`, `D19`, `D20`, paridade `LocalPersistenceRepository` e fail-closed `SupabaseFinancialRepository`).
   - **Cobertura Alcançada**: 20 arquivos, 78/78 testes — `96,43%` statements, `86,43%` branches, `97,31%` functions, `98,05%` lines (meta mínima de 95% superada).
2. **Testes SQL Reais e Matriz RLS (`@electric-sql/pglite` — PostgreSQL 17)**:
   - 4 suítes (`rls_and_ledger.test.ts`, `cycle_b_planning.test.ts`, `cycle_c_intelligence.test.ts`, `cycle_d_copilot_and_parity.test.ts`): 12/12 testes validando migrações `000001`–`000004`, `vita_record_installment_purchase`, `vita_consume_ai_quota`, `vita_apply_draft_action` (`D06`/`D07`/`D08`/`D19`) e isolamento `D14`/`D15`.
3. **Testes E2E, Responsividade e Acessibilidade (`Playwright` + `@axe-core/playwright`)**:
   - 4 suítes (`vita-core.spec.ts`, `vita-planning.spec.ts`, `vita-intelligence.spec.ts`, `vita-copilot-rc.spec.ts`) em `1440×900` (desktop) e `390×844` (mobile) usando `.vita-test-e2e-data` isolado: 8/8 fluxos aprovados, PWA `/manifest.webmanifest` HTTP 200, zero overflow horizontal, zero erros de console e zero violações críticas/sérias WCAG AA.
