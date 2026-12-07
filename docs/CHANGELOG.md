# Changelog — VITA Finance

## [0.2.0] — Ciclo B (VITA PLANNING) + Auditoria Gate A — 2026-12-07

### Adicionado
- Tag de baseline `v0.1.0-core-local` preservada no commit `5e8af26` e desenvolvimento em `feature/cycle-b-planning`.
- Auditoria Ciclo A: `runtime-mode.ts` (proíbe fallback silencioso para `LocalStore` em produção), `session.ts` + `/api/auth` + `LoginClient` (login/logout HTTP-only e bloqueio 401/403), endurecimento de `SupabaseFinancialRepository`.
- Migração incremental `20261207000002_vita_planning_schema.sql` (orçamentos, eventos sazonais, dívidas, patrimônio, simulações, avaliações de compra, importação CSV, fechamentos mensais e preparação Ciclo C) + testes SQL/RLS em `supabase/tests/cycle_b_planning.test.ts`.
- Motores determinísticos: `bie` (`bie-v1.0.0`), `sts-v2.0.0`, `cffe` (`cffe-v1.0.0`), `dme` (`dme-v1.0.0`), `gpe` (`gpe-v1.0.0`), `cle` (`cle-v1.0.0`), `rfpe` (`rfpe-v1.0.0`), `wee` (`wee-v1.0.0`), `simulator` (`sim-v1.0.0`), `purchase` (`pe-v1.0.0`), `importer/csv-import` (`csv-v1.0.0`) e `closure/monthly-closure` (`closure-v1.0.0`).
- Interfaces completas: `/planejamento` (6 abas estratégicas com gráfico Recharts), `/objetivos` (GPE, reservas, RFPE e patrimônio WEE), `/importacao` (CSV) e `/login` interativo.

## [0.1.0] — Ciclo A (VITA CORE) — 2026-12-07

### Adicionado
- Fundação Next.js 16 + React 19 + TypeScript strict + Tailwind CSS v4 + PWA manifest.
- Migração `20261207000001_vita_core_schema.sql`, FCE (`fce-v1.0.0`), SafeToSpend inicial (`sts-v1.0.0`) e UI inicial do Ciclo A.
