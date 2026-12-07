# Changelog — VITA Finance

## [0.4.0] — Gate C+ | VITA Copilot | Release Candidate 1.0 — 2026-12-07

### Adicionado
- Tag de baseline `v0.3.0-intelligence-local` preservada no commit `b2bf7eb` e desenvolvimento no branch `feature/cycle-d-copilot`.
- **Proteção Absoluta de `.vita-data/` (`D13`)**: `assertSafeLocalDataPath()` (`DATA_PROTECTION_ERROR`), isolamento completo de testes Vitest (`os.tmpdir()`) e Playwright (`.vita-test-e2e-data/`), e proteção explícita `confirmDestructiveReset` em `/api/onboarding`.
- **Gate C+ Paridade Local/Remota (`D12`)**: Contrato `FinancialPersistenceContract` completo implementado em `LocalPersistenceRepository` e `SupabaseFinancialRepository`, além da migração incremental `20261207000004_vita_copilot_and_parity_schema.sql` (`FORCE RLS`, `ai_quota_configs`, `ai_usage_ledger`, `copilot_conversations`, `copilot_draft_actions`, `notifications`, `notification_preferences`, `receipt_items` e 3 RPCs `SECURITY DEFINER`: `vita_record_installment_purchase`, `vita_consume_ai_quota`, `vita_apply_draft_action`).
- **M10 — VITA Financial AI Copilot (`faic-v1.0.0`, `D01`–`D09`, `D14`, `D17`–`D19`)**: 20 ferramentas read-only com `z.strictObject`, consentimento individual + familiar desligado por padrão, guarda contra prompt injection + minimização PII, validador pós-geração contra alucinações/troca de contexto, `DraftAction` com revalidação por `contextFingerprint`, cotas mensais e fallback determinístico offline (`DeterministicLocalCopilotProvider`; `RemoteGatewayCopilotAdapter` bloqueado localmente).
- **Importadores Seguros (`D10`, `D11`)**: OFX (`FITID`), XLSX ZIP/XML sem macros (rejeita `.xlsm`/`.exe`/`vbaProject.bin`/`<script>` e >2 MB), mais módulo opcional `receipt_items` (`kg->g`, `l->ml`).
- **Central de Notificações (`D15`), Relatórios & Backup (`D16`)**: Notificações por escopo com ocultação na tela bloqueada e horário silencioso, Resumo Semanal, Relatório Mensal Inteligente, backup portável SHA-256 JSON + CSV, validação isolada Dry-Run e contratos preparatórios do Ciclo E (`cycle-e-contracts.ts`).
- **UI & APIs RC 1.0**: Rotas `/api/copilot`, `/api/notifications`, `/api/reports`, extensão segura de `/api/import-csv` e `/api/privacy`, abas `VITA Copilot` e `Resumo & Notificações` em `/inteligencia`, `/importacao`, `/configuracoes` e `AppShell` offline-aware.
- **Testes**: 20 suítes Vitest (`78/78` aprovados), 4 suítes PGlite PostgreSQL 17 (`12/12` aprovados) e 4 suítes E2E Playwright desktop + mobile (`8/8` aprovados com `@axe-core/playwright`).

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
