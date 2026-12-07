# Contratos dos Motores Financeiros — VITA Finance

Todos os motores retornam `EngineResult<T>` com `meta` (`engineId`, `version`, `computedAt`, `dataNature`, `coverageRatio`, `assumptions[]`, `limitations[]`, `traceId`).

## Ciclo A
- **M01 — FCE (`fce-v1.0.0`)**: `buildDoubleEntry`, `buildReversalEntry`, `computeLedgerBalances`, `generateCardInstallments`, `computeCardLimitSummary`, `applyStatementPayment`, `computeThreeFinancialViews`, `expandRecurrencesInWindow`.

## Ciclo B
- **M02 — BIE (`bie-v1.0.0`)**: `evaluateBudget`, `generateAdaptiveBudgetProposal`.
- **SafeToSpend V2 (`sts-v2.0.0`)**: `computeSafeToSpend` integrado a `approvedBudgetSlackCents` do BIE e parcelas ativas de `debts`.
- **M06 — CFFE (`cffe-v1.0.0`)**: `computeCashFlowForecast` para horizontes `7 | 30 | 60 | 90 | 180 | 365` dias e cenários `conservative | realistic | optimistic | custom`.
- **M07 — DME (`dme-v1.0.0`)**: `evaluateDebts` (diagnóstico, detecção de amortização negativa e contratos incompletos, comparativo `avalanche` vs `snowball`).
- **M05 — GPE (`gpe-v1.0.0`)**: `evaluateGoals` (conflito de capacidade, viabilidade sem presumir rendimentos futuros).
- **M11 — CLE (`cle-v1.0.0`)**: `computeCostOfLiving` (mínimo, equilibrado, padrão atual e manutenção de bens/veículos).
- **M12 — RFPE (`rfpe-v1.0.0`)**: `computeReverseFinancialPlan` (opções ranqueadas por viabilidade e impacto na qualidade de vida).
- **M13 — WEE (`wee-v1.0.0`)**: `computeWealthEvolution` (patrimônio líquido sem dupla contagem e separação de bens ilíquidos estimados).
- **Simulador (`sim-v1.0.0`)**: `runWhatIfSimulation` (10 tipos de cenário isolados).
- **Podemos Comprar (`pe-v1.0.0`)**: `evaluatePurchaseDecision` (5 classificações determinísticas).
- **Importador CSV (`csv-v1.0.0`)**: `previewCsvImport` (sanitização contra fórmulas, datas BR/ISO, SHA-256, duplicidades e ambiguidades).
- **Fechamento (`closure-v1.0.0`)**: `buildMonthlyClosureSnapshot`, `reopenMonthlyClosure`.
