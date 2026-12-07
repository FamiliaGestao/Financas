# Changelog — VITA Finance

## [0.1.0] — Ciclo A (VITA CORE) — 2026-12-07

### Adicionado
- Fundação Next.js 16 + React 19 + TypeScript strict + Tailwind CSS v4 + PWA manifest.
- Migração PostgreSQL/Supabase (`20261207000001_vita_core_schema.sql`) com ledger de partidas dobradas, triggers deferíveis de balanço, imutabilidade, FKs compostas cross-tenant, `vita_allocate_reserve_to_goal` e matriz RLS explícita.
- Domínio monetário em centavos `bigint` (`src/domain/money.ts`) e invariantes (`src/domain/invariants.ts`).
- Motor FCE (`fce-v1.0.0`) e motor SafeToSpend inicial (`sts-v1.0.0`).
- Interface mobile-first + desktop com 5 destinos principais, QuickEntrySheet, Contas, Cartões, Calendário, Onboarding progressivo, Família e Privacidade/LGPD.
- Suíte de testes unitários, propriedade (`fast-check`), SQL/RLS (`PGlite`) e E2E (`Playwright` + `axe-core`).
