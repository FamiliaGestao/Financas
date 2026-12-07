# Metodologia de Economia e Savings Verification — VITA Finance

## 1. Regras do Savings Intelligence Engine (`sie-v1.0.0`)

Localização: [`src/engines/sie/savings.ts`](../src/engines/sie/savings.ts).

Oportunidades identificadas de forma determinística:
1. `SIE_FEES_AND_INTEREST`: tarifas bancárias, multas e juros (`kind = 'fee_or_interest'`).
2. `SIE_POSSIBLE_DUPLICATE`: lançamentos idênticos no mesmo dia, valor e estabelecimento normalizado (classificada como **pontual**, nunca multiplicada por 12).
3. `SIE_RECURRING_REVIEW`: assinaturas/recorrências detectadas não protegidas (`C03`: jamais afirma inutilização nem esquecimento sem confirmação).
4. `SIE_COST_CREEP`: aumento gradual observado em recorrência não protegida (`C04`).
5. `SIE_BUDGET_OVERRUN`: envelopes flexíveis/ajustáveis acima do planejado em mês completo validado (`C02`).
6. `SIE_FLEXIBLE_FREQUENCY`: alta frequência em categorias flexíveis não protegidas (sugestão moderada de -20%).

## 2. Proteção de Prioridades Familiares (`C07`)

Categorias com `isProtected = true`, `managementClass = 'essential'` (saúde, educação, moradia, alimentação essencial) ou marcadas via preferência `protected_category:<id>` ficam protegidas contra recomendações de corte em categorias flexíveis ou revisões arbitrárias.

## 3. Consolidação sem Dupla Contagem (`C05`)

- Toda oportunidade carrega `overlapGroupId` e `coveredTransactionIds[]`.
- `consolidateOverlappingOpportunities()` ordena as oportunidades do grupo pela maior economia mensal e soma nas demais apenas a fração proporcional às transações **ainda não cobertas** no grupo.
- Exemplo validado (`sie-verification.test.ts`): Delivery (R$ 150 sobre `[t1, t2]`) + Restaurantes (R$ 200 sobre `[t1, t2, t3]`) resulta em potencial consolidado máximo de R$ 200 (não R$ 350).

## 4. Cálculo Anual Não Ingênuo

`computeAnnualPotentialCents()`:
- Se `isRecurring === false`: `max(0, monthlyPotentialCents - executionCostCents)` (não multiplica por 12).
- Se `isRecurring === true`: `max(0, monthlyPotentialCents * min(12, durationMonths) - executionCostCents)`.

## 5. Savings Verification (`C06` e `C14`)

`verifySavingsResult()` mede o resultado pós-ação em períodos comparáveis:
- Classificações: `potential` | `accepted` | `planned` | `observed` | `validated_recurring` | `unproven`.
- Se o período avaliado for incompleto (`evaluationPeriodComplete === false`), a cobertura `< 0.50`, ou não houver queda observada nos gastos (`rawReductionCents <= 0`), a classificação permanece **`unproven`**.
- **Detecção de compensação cruzada**: verifica se as demais categorias cresceram no mesmo intervalo em `>= 50%` da redução observada. Caso a compensação iguale ou supere a redução bruta, a economia também é classificada como **`unproven`**.
- `validated_recurring` requer `>= 2` períodos completos comprovados consecutivos sem compensação relevante.
