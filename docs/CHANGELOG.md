# Changelog — VITA Finance

## [0.3.0] — Ciclo C (VITA INTELLIGENCE) — 2026-12-07

### Adicionado
- Tag de baseline `v0.2.0-planning-local` preservada no commit `9b70c18` e desenvolvimento em `feature/cycle-c-intelligence`.
- Auditoria complementar & endurecimento de autenticação local (`isLocalDevAuthAllowed` / `assertLocalDevAuthAllowed`) impedindo troca simulada de integrantes em produção/Vercel, além de métodos tipados em `SupabaseFinancialRepository` e Matriz de Paridade Local/Remota em `docs/DATABASE.md`.
- Migração incremental `20261207000003_vita_intelligence_schema.sql` (evoluindo `financial_preferences` e `financial_snapshots` + 10 novas entidades analíticas e de ação com RLS estrita) + suíte SQL `supabase/tests/cycle_c_intelligence.test.ts`.
- Camada de Qualidade de Dados (`dq-v1.0.0`) e Maturidade Analítica (Níveis 1–4 por capacidade; sazonalidade anual estatística bloqueada abaixo de 24 meses completos).
- 5 novos motores determinísticos (zero IA generativa):
  - **M03 — FIE (`fie-v1.0.0`)**: normalização de estabelecimentos, categorização adaptativa, recorrências com confirmação manual, anomalias por mediana + MAD (com tratamento de MAD=0 e amostra < 6), cost creep e inflação de estilo de vida.
  - **M04 — SIE (`sie-v1.0.0`)**: oportunidades com consolidação anti-dupla contagem (`overlapGroupId`), proteção de categorias essenciais/prioritárias, anualização não ingênua e *Savings Verification*.
  - **M08 — FHE (`fhe-v1.0.0`)**: `FHS-v1.0` (0–100, pesos 25/20/20/15/10/10, completude `<50%`/`50-84%`/`>=85%`, travas de risco `59` e `55`, histórico versionado e Jornada de Estabilização em 5 estágios).
  - **M09 — RE (`re-v1.0.0`)**: central unificada com priorização estrita, respeito a rejeições e impacto sequencial em metas sem dupla alocação.
  - **M14 — FAE (`fae-v1.0.0`)**: missões práticas (máx. 3 ativas) ligadas à Verificação de Economia.
- Backtesting Walk-Forward (`bt-v1.0.0`), Educação Contextual Determinística (`edu-v1.0.0`) e contratos estruturados Ciclo D (`copilot-prep-v1.0.0`).
- Interface completa `/inteligencia` (`InteligenciaClient`) em 6 abas + `Pulso VITA Intelligence` no Dashboard `/` + API `/api/intelligence`.
- Testes cobrindo os 20 casos mínimos `C01`–`C20` + E2E desktop/mobile com `axe-core`.

## [0.2.0] — Ciclo B (VITA PLANNING) + Auditoria Gate A — 2026-12-07

### Adicionado
- Tag de baseline `v0.1.0-core-local` preservada no commit `5e8af26` e desenvolvimento em `feature/cycle-b-planning`.
- Auditoria Ciclo A: `runtime-mode.ts` (proíbe fallback silencioso para `LocalStore` em produção), `session.ts` + `/api/auth` + `LoginClient` (login/logout HTTP-only e bloqueio 401/403).
- Migração `20261207000002_vita_planning_schema.sql`, motores `bie`, `sts-v2.0.0`, `cffe`, `dme`, `gpe`, `cle`, `rfpe`, `wee`, `simulator`, `purchase`, `csv-import`, `closure` e UIs de planejamento.

## [0.1.0] — Ciclo A (VITA CORE) — 2026-12-07

### Adicionado
- Fundação Next.js 16 + React 19 + TypeScript strict + Tailwind CSS v4 + PWA manifest, Migração `20261207000001_vita_core_schema.sql`, FCE (`fce-v1.0.0`), SafeToSpend inicial (`sts-v1.0.0`) e UI inicial do Ciclo A.
