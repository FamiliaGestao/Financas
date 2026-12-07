# Financial Health Score (FHS) e Jornada de Estabilização — VITA Finance

## 1. Definição e Pesos do `FHS-v1.0` (`fhe-v1.0.0`)

Localização: [`src/engines/fhe/health.ts`](../src/engines/fhe/health.ts).

Aviso obrigatório em tela e API: *"O FHS é um indicador educacional interno, experimental, e não constitui score de crédito ou certificação financeira."*

Pesos fixos sobre escala 0–100:
1. **Equilíbrio financeiro**: `25%` (relação receitas vs despesas líquidas do período de referência, penalizado se houver déficit projetado).
2. **Comprometimento com dívidas**: `20%` (parcela mensal / renda de referência; ausência confirmada via `hasConfirmedNoDebts` = `known` 100 pts, ausência não confirmada = `unknown`).
3. **Reserva financeira**: `20%` (meses essenciais cobertos por reservas, interpolado linearmente de 0 a 6 meses).
4. **Controle orçamentário**: `15%` (aderência dos envelopes do orçamento mensal ativo; ausência = `unknown`).
5. **Capacidade de economia**: `10%` (poupança líquida real com exclusão estrita de transferências internas, aportes/resgates de reserva, pagamentos de fatura e saldos iniciais — `C10`).
6. **Evolução dos objetivos**: `10%` (progresso médio das metas ativas; ausência de metas ativas recebe `not_applicable` e é excluída do denominador elegível sem punição).

## 2. Gates de Completude (`C08`)

`effectiveCoverage = min(knownWeight / applicableWeight, dataQuality.coverageRatio)`:
- `< 50%`: `status = "unavailable"`, `score = null`.
- `50% <= cobertura < 85%`: `status = "preliminary"`.
- `>= 85%`: `status = "regular"`.

## 3. Travas de Risco (`C09`)

O menor teto aplicável limita o score final para impedir que reservas elevadas ocultem risco imediato:
- **Teto `59`**: obrigação essencial vencida (`overdueObligationsCents > 0`) ou risco iminente de caixa negativo (`cashDeficitRiskCents > 0`).
- **Teto `55`**: comprometimento com dívidas `>= 40%`, rotativo de cartão (`card_revolving`), cheque especial (`overdraft`) ou conta corrente negativa.

## 4. Versionamento Histórico (`C18`)

Cada execução persiste `engine_version` na tabela `financial_health_scores` (`UNIQUE (household_id, visibility, owner_user_id, period_year, period_month, engine_version)`). `compareHistoricalFhs()` explicita quando a comparação envolve versões metodológicas distintas, nunca alterando resultados passados silenciosamente.

## 5. Jornada de Estabilização em 5 Estágios

Estágios baseados estritamente em condições reais observadas (não apenas na nota do FHS):
1. `conhecimento` — Visibilidade inicial de contas/renda/movimentações.
2. `equilibrio` — Fluxo positivo, zero atrasos essenciais/déficit, sem dívida cara.
3. `seguranca` — Reserva `>= 3` meses essenciais e dívida `< 30%`.
4. `crescimento` — Capacidade recorrente `>= 10%` com metas ativas viáveis.
5. `prosperidade_sustentavel` — Reserva `>= 6` meses, poupança `>= 20%` e dívida `< 15%`.

Permite regressão não punitiva (`regressedFromPrevious = true`) caso surjam déficits, dívidas caras ou redução da reserva.
