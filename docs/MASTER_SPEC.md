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
3. **M03 — Financial Intelligence Engine (FIE)**: Padrões, anomalias (MAD) e memória comportamental. *(Ciclo C; preparação estrutural ativa)*
4. **M04 — Savings Intelligence Engine (SIE)**: Oportunidades de economia sem dupla contagem de sobreposições. *(Ciclo C)*
5. **M05 — Goal Planning Engine (GPE)**: Metas, reservas e alocação protegida contra concorrência. *(Ativo — Ciclo B)*
6. **M06 — Cash Flow Forecast Engine (CFFE)**: Projeções diárias (7, 30, 60, 90, 180 e 365 dias) e cenários + SafeToSpend V2 definitivo. *(Ativo — Ciclo B)*
7. **M07 — Debt Management Engine (DME)**: Dívidas, amortização negativa, Avalanche e Bola de Neve. *(Ativo — Ciclo B)*
8. **M08 — Financial Health Engine (FHE)**: FHS-v1.0 (0–100) com completude e travas de risco. *(Ciclo C)*
9. **M09 — Recommendation Engine (RE)**: Priorização, deduplicação e feedback. *(Ciclo C)*
10. **M10 — Financial AI Copilot (FAIC)**: Copiloto conversacional sobre dados determinísticos com consentimento explícito. *(Ciclo D)*
11. **M11 — Cost of Living Engine (CLE)**: Custo mínimo, equilibrado e padrão atual. *(Ativo — Ciclo B)*
12. **M12 — Reverse Financial Planning Engine (RFPE)**: Planejamento reverso a partir de metas futuras. *(Ativo — Ciclo B)*
13. **M13 — Wealth Evolution Engine (WEE)**: Ativos, passivos e evolução patrimonial líquida. *(Ativo — Ciclo B)*
14. **M14 — Financial Action Engine (FAE)**: Missões financeiras práticas (máximo 3 ativas). *(Ciclo C)*

Módulos transversais ativos no Ciclo B: Simulador "E se?", Avaliação Determinística "Podemos Comprar?", Importador CSV Idempotente e Fechamento Mensal Guiado.
