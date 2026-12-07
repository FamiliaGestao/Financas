# Arquitetura do VITA Copilot (M10 — `faic-v1.0.0`)

## Princípio Central
O **VITA Financial AI Copilot** nunca realiza cálculos financeiros por modelo de linguagem. Toda aritmética monetária em centavos inteiros (`bigint`), projeção, orçamento, saúde financeira e simulação é executada deterministicamente pelos 14 motores internos e exposta ao Copiloto apenas por um catálogo fechado de ferramentas de leitura.

## Pipeline de Execução (`src/engines/copilot/copilot.ts`)
1. **Detecção e Neutralização de Prompt Injection (`security.ts`)**: `detectPromptInjection()` identifica padrões adversariais (`ignore previous instructions`, comandos SQL, tentativas de escalação de privilégio, tags `<script>`), neutraliza caracteres de controle e registra aviso transparente nas limitações.
2. **Seleção e Execução de Ferramentas Read-Only (`tools.ts`)**:
   - `COPILOT_TOOL_REGISTRY` contém **20 ferramentas** validadas com `z.strictObject(...)`: `getFinancialOverview`, `getAccountBalances`, `getSafeToSpend`, `getMonthlyBudget`, `getExpenseBreakdown`, `getRecurringExpenses`, `getCashFlowForecast`, `getDebtAnalysis`, `getSavingsOpportunities`, `getFinancialHealth`, `getFinancialGoals`, `getCostOfLiving`, `getWealthEvolution`, `getFinancialPatterns`, `getFinancialMissions`, `getMonthlyClosure`, `compareFinancialPeriods`, `simulateFinancialDecision`, `evaluatePurchase`, `buildReverseFinancialPlan`.
   - Parâmetros extras não autorizados (`sql`, `householdId`, `userId`, `role`) são rejeitados (`TOOL_INPUT_REJECTED`).
   - O dataset recebido pelas ferramentas (`ScopedToolDataset`) já chega filtrado estritamente pelo escopo autorizado (`shared` vs `personal` — `D14`).
3. **Provedores Desacoplados e Fallback Determinístico (`D09`)**:
   - **`DeterministicLocalCopilotProvider`**: padrão ativo em desenvolvimento local, testes e modo offline (zero tokens externos, custo zero).
   - **`RemoteGatewayCopilotAdapter`**: bloqueado por padrão (`EXTERNAL_AI_DISABLED`) e condicionado a consentimento individual + familiar (`D03`), política zero-retention (`assertExternalProviderPolicy`), cota mensal (`evaluateAndReserveQuota`) e liberação explícita em produção (`VITA_ENABLE_EXTERNAL_AI="true"`).
   - Qualquer indisponibilidade, timeout ou erro de provedor externo aciona automaticamente fallback para o provedor determinístico local (`D09`).
4. **Validação Numérica e Semântica Pós-Geração (`validator.ts` — `D01` & `D02`)**:
   - `validateCopilotClaims()` compara cada afirmação do modelo contra os `CopilotFact[]` oficiais gerados pelos motores.
   - Rejeita valores inventados (`D01`) e valores existentes aplicados a categoria, período, unidade ou significado semântico incompatível (`D02`), revertendo para a resposta determinística verificada.
5. **Propostas Assistidas `DraftAction` (`draft-actions.ts` — `D06` & `D07`)**:
   - Planos de orçamento ou redução de despesas são gerados apenas como `CopilotDraftAction` com status `pending` (nunca autoaplicados).
   - Antes de aplicar (`applyDraftActionService`), `validateDraftActionForApplication()` valida papel de escrita (`owner`/`partner`), posse privada, expiração temporal, idempotência e igualdade estrita de `contextFingerprint` (mudanças subsequentes invalidam o rascunho como `stale` — `D07`).
