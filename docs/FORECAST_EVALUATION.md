# Avaliação de Previsões e Backtesting Walk-Forward — VITA Finance

## 1. Metodologia (`bt-v1.0.0`)

Localização: [`src/engines/backtesting/forecast-eval.ts`](../src/engines/backtesting/forecast-eval.ts).

O avaliador temporal `runWalkForwardBacktest()` opera exclusivamente sobre meses completos (`isCompleteMonth === true && observationCount > 0`), descartando meses parciais em andamento e lacunas sem registro (`C02`).

Para cada passo temporal `t >= minTrainSize` (padrão `3`):
- A janela de treino contém **estritamente** `[0 .. t - 1]`, garantindo ausência absoluta de vazamento de informações futuras (`C15`).
- O valor realizado `actualCents` do período `t` é comparado contra 5 métodos em aritmética inteira `bigint`:
  1. `last_valid`: último mês completo anterior.
  2. `mean`: média histórica acumulada até `t - 1`.
  3. `median`: mediana histórica até `t - 1`.
  4. `moving_average`: média móvel dos últimos 3 meses até `t - 1`.
  5. `ewma`: suavização exponencial inteira com `α = 0,35` (`3500 / 10000` bps).

## 2. Métricas e Proteção de Denominador Zero

- **MAE (`maeCents`)**: Erro Médio Absoluto em centavos inteiros — métrica principal imune a divisão por zero.
- **Viés (`biasCents`)**: Erro médio com sinal (`previsto - realizado`), indicando tendência de superestimativa ou subestimativa.
- **WAPE (`wapePercent`)**: Razão `sum(|erro|) / sum(|realizado|)` exibida apenas quando `sum(|realizado|) >= 100` centavos; quando o denominador é zero ou próximo de zero, retorna `null` de forma segura, sem depender exclusivamente de MAPE.

## 3. Regra de Complexidade e Limite Epistêmico

- Métodos sofisticados não substituem referências simples sem apresentar menor `MAE` fora da amostra.
- **Limite explícito**: testes sintéticos e backtests sobre histórico curto validam a correção algorítmica da implementação, mas **não comprovam acurácia preditiva em finanças familiares reais** sem validação longitudinal com dados reais de produção.
