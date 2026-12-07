# Contratos dos Motores Financeiros — VITA Finance

Todos os motores retornam `EngineResult<T>` com metadados versionados (`engineId`, `version`, `computedAt`, `dataNature`, `coverageRatio`, `assumptions[]`, `limitations[]`, `traceId`).

## M01 — Financial Core Engine (`fce-v1.0.0`)

- `resolveEventAccountPair(kind, accounts)` & `buildDoubleEntry(input)`: gera lançamentos balanceados (`>= 2` postings, soma = `0n`).
- `buildReversalEntry(params)`: gera lançamento compensatório imutável e marca original como `reversed`.
- `computeLedgerBalances(accounts, entries)`: apura saldos por conta e prova fechamento global (`netLedgerCheckCents = 0n`).
- `generateCardInstallments(input)`: divide valores com centavos residuais na 1ª parcela.
- `computeCardLimitSummary(params)`: calcula limite utilizado/disponível respeitando `full_on_purchase` sem dupla contagem.
- `applyStatementPayment(params)`: aplica pagamentos integrais, parciais ou antecipados sem inventar juros.
- `computeThreeFinancialViews(input)`: apura `V1 Consumo`, `V2 Compromissos` e `V3 Caixa Realizado` com ponte de reconciliação.

## SafeToSpend V2 Inicial (`sts-v1.0.0`)

- `computeSafeToSpend(input)`:
  - Dois horizontes: `untilNextIncome` (até véspera do próximo recebimento confirmado ou janela conservadora mínima de 15 dias) e `untilEndOfMonth`.
  - Liquidez operacional sem zerar contas negativas.
  - Deduz reservas protegidas e metas sem dupla subtração.
  - Ordenação conservadora no mesmo dia (saídas antes de entradas).
  - Expõe `cashDeficitRiskCents` e `firstRiskDate` explicitamente quando há risco intramês.
  - Memória de cálculo auditável (`breakdown[]`).
