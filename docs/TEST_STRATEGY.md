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
   - **Cobertura Alcançada**: 17 arquivos, 61/61 testes — `95,92%` statements, `85,44%` branches, `97,32%` functions, `98,02%` lines (meta mínima de 95% superada).
2. **Testes SQL Reais e Matriz RLS (`@electric-sql/pglite` — PostgreSQL 17)**:
   - 3 suítes (`rls_and_ledger.test.ts`, `cycle_b_planning.test.ts`, `cycle_c_intelligence.test.ts`): 9/9 testes validando migrações `000001` + `000002` + `000003`, idempotência, versionamento FHS (`C18`) e isolamento estrito de privacidade (`C12`, `C20`).
3. **Testes E2E, Responsividade e Acessibilidade (`Playwright` + `@axe-core/playwright`)**:
   - 3 suítes (`vita-core.spec.ts`, `vita-planning.spec.ts`, `vita-intelligence.spec.ts`) em `1440×900` (desktop) e `390×844` (mobile): 6/6 fluxos aprovados, zero overflow horizontal, zero erros de console e zero violações críticas/sérias WCAG AA.
