# Financial Intelligence Engine, Recommendations & Action — VITA Finance

## 1. Financial Data Quality Layer (`dq-v1.0.0`)

Precedente obrigatório de qualquer análise em `src/engines/data-quality/quality.ts`:
- Avalia completude estrutural (contas, rendas, transações, conciliações), atualidade (`recencyScore`), taxa de categorização, duplicidades candidatas e proporção de dados estimados.
- Distingue explicitamente: `confirmed_zero_spend`, `missing_info`, `unrecorded_period`, `estimated` e `reconciled`.
- **Meses parciais**: o mês corrente antes dos 2 últimos dias (sem fechamento mensal fechado) é marcado como `isPartialMonth = true` e excluído de `validFullMonths` (`C02`).

## 2. Maturidade Analítica por Capacidade (Níveis 1–4)

Cada capacidade possui maturidade independente medida em `maturityByCapability`:
- **Nível 1**: Conhecimento inicial (regras e cadastros explícitos).
- **Nível 2**: Reconhecimento comportamental (recorrências, frequência, categorias).
- **Nível 3**: Inteligência preditiva (séries temporais avaliadas por walk-forward).
- **Nível 4**: Inteligência estratégica (histórico longitudinal >= 3 meses e patrimônio/metas).
- **Sazonalidade anual (`C16`)**: inferência estatística exige **24 meses completos** (`>= 2` ciclos anuais). Eventos sazonais manuais (`seasonal_events`) funcionam desde o 1º dia.

## 3. Financial Intelligence Engine — FIE (`fie-v1.0.0`)

- **Reconhecimento comportamental com evidência**: estabelecimentos principais (`normalizeMerchantName`), gastos dia útil vs fim de semana, concentração em 7 dias pós-salário, dependência de crédito e compromissos futuros de parcelas (zero inferência psicológica).
- **Recorrências inteligentes (`C03`)**: agrupa descrições normalizadas (`weekly`, `biweekly`, `monthly`, `quarterly`, `annual`), nasce sempre com `confirmationStatus = "detected"` (`autoConfirmed: false`) exigindo ação explícita do usuário.
- **Detecção de anomalias**:
  - `n >= 6` com `MAD > 0`: sinaliza se `valor > mediana + 3 * MAD` e diferença `>= R$ 25,00`.
  - `n >= 6` com `MAD === 0`: regra explícita `valor > 1,5 * mediana` e diferença `>= R$ 50,00`.
  - `3 <= n < 6`: `simple_low_sample_rule` (`valor >= 2 * mediana` e diferença `>= R$ 100,00`).
- **Cost creep (`C04`)**: compara metade anterior vs metade recente de lançamentos equivalentes e classifica `total_value_increase` ou `frequency_increase`, jamais afirmando aumento de preço unitário sem dados de quantidade.
- **Inflação do estilo de vida**: avalia expansão de despesas vs renda em `>= 3` meses completos, separando essenciais de flexíveis.

## 4. Recommendation Engine — RE (`re-v1.0.0`) & Financial Action Engine — FAE (`fae-v1.0.0`)

- **RE**: Consolida todos os motores em tiers estritos (`critical` > `intermediate` > `strategic`), deduplica por `dedupKey` (`C17`) e simula impacto sequencial nas metas ativas por prioridade sem alocar a mesma economia potencial em múltiplas metas (`C13`).
- **FAE**: Transforma recomendações em missões com teto de **3 missões ativas** simultâneas por contexto (`MAX_ACTIVE_MISSIONS = 3`) e destaque de no máximo **1 missão prioritária** no Dashboard. Concluir missão (`C14`) cria apenas registro `unproven` até a comprovação em período completo.

## 5. Preparação Estruturada para o Ciclo D (`copilot-prep-v1.0.0`)

`VITA_COPILOT_TOOL_CONTRACTS` define 4 ferramentas somente-leitura (`requiresAiConsent: true`) e `buildStructuredCopilotPayload()` separa `facts`, `estimates`, `forecasts`, `recommendations`, `evidence`, `assumptions`, `limitations`, `confidence`, `engineVersions` e `calculationBreakdown`, sanitizando padrões sensíveis e bloqueando payloads enquanto `aiConsentEnabled = false`.
