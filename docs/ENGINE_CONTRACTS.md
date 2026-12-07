# Contratos dos Motores Financeiros — VITA Finance

Todos os motores retornam `EngineResult<T>` com `meta` (`engineId`, `version`, `computedAt`, `dataNature`, `coverageRatio`, `assumptions[]`, `limitations[]`, `traceId`) e operam exclusivamente com centavos inteiros `bigint`.

## Ciclo A
- **M01 — FCE (`fce-v1.0.0`)**: `buildDoubleEntry`, `buildReversalEntry`, `computeLedgerBalances`, `generateCardInstallments`, `computeCardLimitSummary`, `applyStatementPayment`, `computeThreeFinancialViews`, `expandRecurrencesInWindow`.

## Ciclo B
- **M02 — BIE (`bie-v1.0.0`)**: `evaluateBudget`, `generateAdaptiveBudgetProposal`.
- **SafeToSpend V2 (`sts-v2.0.0`)**: `computeSafeToSpend` integrado a `approvedBudgetSlackCents` do BIE e parcelas ativas de `debts`.
- **M06 — CFFE (`cffe-v1.0.0`)**: `computeCashFlowForecast` para horizontes `7 | 30 | 60 | 90 | 180 | 365` dias.
- **M07 — DME (`dme-v1.0.0`)**: `evaluateDebts` (diagnóstico, amortização negativa, `avalanche` vs `snowball`).
- **M05 — GPE (`gpe-v1.0.0`)**: `evaluateGoals`.
- **M11 — CLE (`cle-v1.0.0`)**: `computeCostOfLiving`.
- **M12 — RFPE (`rfpe-v1.0.0`)**: `computeReverseFinancialPlan`.
- **M13 — WEE (`wee-v1.0.0`)**: `computeWealthEvolution`.
- **Simulador (`sim-v1.0.0`)**, **Podemos Comprar (`pe-v1.0.0`)**, **CSV (`csv-v1.0.0`)**, **Fechamento (`closure-v1.0.0`)**.

## Ciclo C
- **Data Quality Layer (`dq-v1.0.0`)**: `evaluateDataQuality` — retorna completude, cobertura, lacunas críticas, meses completos vs parciais vs sem registro e `maturityByCapability` (níveis 1–4).
- **M03 — FIE (`fie-v1.0.0`)**: `normalizeMerchantName`, `suggestAdaptiveCategory`, `runFinancialIntelligenceEngine` — perfil comportamental com evidência, recorrências com confirmação manual, anomalias (mediana + MAD >= 6 obs / fallback MAD=0 / regra simples < 6), cost creep e inflação de estilo de vida.
- **M04 — SIE (`sie-v1.0.0`)**: `runSavingsIntelligenceEngine`, `consolidateOverlappingOpportunities`, `computeAnnualPotentialCents`, `verifySavingsResult`.
- **M08 — FHE (`fhe-v1.0.0`)**: `computeFinancialHealthScore`, `compareHistoricalFhs`, `evaluateStabilizationStage`.
- **M09 — RE (`re-v1.0.0`)**: `runRecommendationEngine`, `simulateGoalImpactsWithoutDoubleCounting`.
- **M14 — FAE (`fae-v1.0.0`)**: `canActivateMission` (máx. 3 ativas), `createMissionFromRecommendation`, `selectDashboardPriorityMission`, `completeMissionRecord`.
- **Backtesting (`bt-v1.0.0`)**: `runWalkForwardBacktest` (comparativo estrito fora da amostra entre `last_valid`, `mean`, `median`, `moving_average`, `ewma`).
- **Educação Contextual (`edu-v1.0.0`)**: `buildContextualEducationCards`.
- **Preparação Ciclo D (`copilot-prep-v1.0.0`)**: `VITA_COPILOT_TOOL_CONTRACTS`, `buildStructuredCopilotPayload`.
