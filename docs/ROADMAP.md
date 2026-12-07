# Roadmap de Implementação — VITA Finance

- **Ciclo A — VITA CORE (Homologado localmente · `v0.1.0-core-local`)**: Workspace, Git, Design System, PWA, Banco + RLS + Ledger, FCE (`fce-v1.0.0`), SafeToSpend inicial, Auditoria de persistência/sessão (`runtime-mode.ts`, `session.ts`, `/api/auth`), Onboarding progressivo, Dashboard, Movimentações + 3 Visões, Contas, Cartões/Faturas/Parcelamentos, Calendário, Família/Privacidade e Suíte de Testes.
- **Ciclo B — VITA PLANNING (Homologado localmente · `v0.2.0-planning-local`)**: Budget Intelligence Engine (`bie-v1.0.0`), SafeToSpend V2 definitivo (`sts-v2.0.0`), Cash Flow Forecast Engine 7–365d (`cffe-v1.0.0`), Debt Management Engine (`dme-v1.0.0`), Goal Planning Engine (`gpe-v1.0.0`), Cost of Living Engine (`cle-v1.0.0`), Reverse Financial Planning Engine (`rfpe-v1.0.0`), Wealth Evolution Engine (`wee-v1.0.0`), Simulador "E se?", Avaliação "Podemos Comprar?", Importação CSV idempotente, Fechamento Mensal e preparação Ciclo C.
- **Ciclo C — VITA INTELLIGENCE (Implementado e homologado localmente · `v0.3.0-intelligence-local`)**:
  - Zero IA generativa e zero custo de tokens.
  - Financial Data Quality Layer (`dq-v1.0.0`) + Sistema de Maturidade Analítica (Níveis 1–4 por capacidade; sazonalidade anual exigindo 24 meses completos).
  - FIE (`fie-v1.0.0`), SIE (`sie-v1.0.0` + consolidação de sobreposição + Savings Verification), FHE (`fhe-v1.0.0` + FHS + Jornada de 5 Estágios), RE (`re-v1.0.0`), FAE (`fae-v1.0.0`, máx. 3 missões).
  - Memória financeira persistente auditável, Backtesting walk-forward (`bt-v1.0.0`), Educação Contextual Determinística (`edu-v1.0.0`), Central `/inteligencia`, Dashboard evoluído e Contratos Ciclo D (`copilot-prep-v1.0.0`).
- **Ciclo D — VITA COPILOT (Preparado estruturalmente · Aguarda homologação remota e autorização)**: Financial AI Copilot (`M10`) consumindo exclusivamente fatos, estimativas e contratos sanitizados dos motores com `aiConsentEnabled = true` e `ai_usage_ledger`.
- **Ciclo E — VITA FUTURE**: Calibração preditiva com histórico longitudinal real, otimização multiobjetivo, sazonalidade anual validada (2+ ciclos) e Open Finance desacoplado.
