# MASTER SPEC — VITA Finance

- **Produto**: VITA Finance — *Controle. Estabilidade. Prosperidade.*
- **Idioma**: Português brasileiro (`pt-BR`).
- **Moeda**: Real brasileiro (`BRL`), armazenado em centavos inteiros (`BIGINT` / `bigint`).
- **Plataforma**: Web App responsivo e instalável como PWA.
- **Público inicial**: Casais e famílias.
- **Arquitetura**: Domain-Driven Modular Monolith com núcleo contábil determinístico de partidas dobradas e inteligência progressiva em 5 ciclos (`A` a `E`).

## Os 14 Motores Financeiros

1. **M01 — Financial Core Engine (FCE)**: Contas, receitas, despesas, transferências, cartões, faturas, parcelamentos, estornos, conciliação e 3 Visões (`V1`, `V2`, `V3`). *(Ativo — Ciclo A)*
2. **M02 — Budget Intelligence Engine (BIE)**: Orçamentos mensais/trimestrais/anuais por envelopes, provisões sazonais, burn rate e rebalanceamento. *(Ativo — Ciclo B)*
3. **M03 — Financial Intelligence Engine (FIE)**: Normalização de estabelecimentos, reconhecimento comportamental com evidência, recorrências com confirmação manual, categorização adaptativa, anomalias (mediana + MAD), cost creep e inflação de estilo de vida. *(Ativo — Ciclo C)*
4. **M04 — Savings Intelligence Engine (SIE)**: Oportunidades concretas sem dupla contagem de sobreposição (`overlapGroupId`), proteção de categorias essenciais/prioritárias, cálculo anual não ingênuo e *Savings Verification*. *(Ativo — Ciclo C)*
5. **M05 — Goal Planning Engine (GPE)**: Metas, reservas e alocação protegida contra concorrência. *(Ativo — Ciclo B)*
6. **M06 — Cash Flow Forecast Engine (CFFE)**: Projeções diárias (7, 30, 60, 90, 180 e 365 dias) + SafeToSpend V2 + avaliação temporal walk-forward fora da amostra. *(Ativo — Ciclos B e C)*
7. **M07 — Debt Management Engine (DME)**: Dívidas, amortização negativa, Avalanche e Bola de Neve. *(Ativo — Ciclo B)*
8. **M08 — Financial Health Engine (FHE)**: `FHS-v1.0` (`fhe-v1.0.0`, 0–100) com distinção `known/unknown/not_applicable`, gates de completude (`<50%`, `50–84%`, `>=85%`), travas de risco (`59` e `55`), histórico versionado e Jornada de Estabilização em 5 estágios. *(Ativo — Ciclo C)*
9. **M09 — Recommendation Engine (RE)**: Priorização estrita (`critical > intermediate > strategic`), deduplicação por `dedupKey`, respeito a rejeições e simulação sequencial de impacto em metas sem dupla alocação. *(Ativo — Ciclo C)*
10. **M10 — Financial AI Copilot (FAIC)**: Copiloto conversacional sobre contratos estruturados, sanitizados e com consentimento explícito. *(Contratos preparados no Ciclo C; ativação no Ciclo D)*
11. **M11 — Cost of Living Engine (CLE)**: Custo mínimo, equilibrado e padrão atual. *(Ativo — Ciclo B)*
12. **M12 — Reverse Financial Planning Engine (RFPE)**: Planejamento reverso a partir de metas futuras. *(Ativo — Ciclo B)*
13. **M13 — Wealth Evolution Engine (WEE)**: Ativos, passivos e evolução patrimonial líquida. *(Ativo — Ciclo B)*
14. **M14 — Financial Action Engine (FAE)**: Missões financeiras executáveis (máximo 3 ativas simultaneamente por contexto; 1 prioritária no Dashboard) ligadas à Verificação de Economia. *(Ativo — Ciclo C)*

Camadas transversais ativas: Financial Data Quality Layer (`dq-v1.0.0`), Memória Financeira Persistente segregada por escopo (`shared` vs `private`), Backtesting Walk-Forward (`bt-v1.0.0`), Educação Contextual Determinística (`edu-v1.0.0`), Simulador "E se?", Avaliação "Podemos Comprar?", Importador CSV e Fechamento Mensal.
