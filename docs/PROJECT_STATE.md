# Estado Atual do Projeto — VITA Finance

- **Ciclos Homologados Localmente**:
  - **Ciclo A (VITA CORE)**: `v0.1.0-core-local` (`5e8af26`, `main`).
  - **Ciclo B (VITA PLANNING)**: `v0.2.0-planning-local` (`9b70c18`, `feature/cycle-b-planning`).
  - **Ciclo C (VITA INTELLIGENCE)**: Implementado, testado e homologado localmente no branch `feature/cycle-c-intelligence` (tag `v0.3.0-intelligence-local`).
- **Homologação Remota**: **Bloqueada exclusivamente** por ausência de credenciais pessoais independentes no GitHub, Supabase e Vercel (contas corporativas **G10 - Operações** proibidas pela Seção 01/23 e intocadas).
- **Workspace local**: `C:\Dev\VitaFinance`
- **Hashes SHA-256 das Migrações**:
  - `20261207000001_vita_core_schema.sql`: `45BFA107C7B3FDB5B21BA73292ADA66126C98F029289FC16FCD3189783A47C96` *(inalterada)*
  - `20261207000002_vita_planning_schema.sql`: `B823C66D5211ED841877CF5554D59918DF8362251959EBB07E9205B8FF0F349F` *(inalterada)*
  - `20261207000003_vita_intelligence_schema.sql`: `0EAA9719D4A832DBC3F75A955678B408AD1C10709C0037F1A92B54FB78FF393A` *(nova migração incremental)*

## Resultados Reais dos Gates Locais (Ciclo C)

- `npm run typecheck`: aprovado (0 erros).
- `npm run lint`: aprovado (0 erros, 0 warnings).
- `npm run test:coverage`: 17 arquivos, 61/61 testes aprovados — `95,92%` statements, `85,44%` branches, `97,32%` functions, `98,02%` lines em `src/domain` e `src/engines`.
- `npm run test:sql` (`@electric-sql/pglite` — PostgreSQL 17): 3 arquivos, 9/9 testes aprovados (Ciclos A + B + C).
- `npm run build`: Next.js 16.5.1 (Turbopack) compilado — 31 rotas.
- `npm run test:e2e`: 6/6 fluxos E2E aprovados (`vita-core.spec.ts`, `vita-planning.spec.ts`, `vita-intelligence.spec.ts` em `desktop-1440x900` e `mobile-390x844`), zero overflow horizontal, zero erros de console e zero violações críticas/sérias no `@axe-core/playwright`.

## Limitações Explícitas & Pendências

1. **Inteligência Preditiva Real**: Os testes sintéticos e de backtesting comprovam a ausência de vazamento futuro (`C15`) e a exatidão matemática das fórmulas, **mas não substituem validação longitudinal em histórico familiar real em produção**.
2. **Paridade Local vs Remota**: Ver tabela completa em [`docs/DATABASE.md`](DATABASE.md) — `LocalStore` cobre 100% do CRUD operacional/analítico offline; `SupabaseFinancialRepository` cobre RPCs contábeis/reservas e persistência tipada de preferências, FHS e feedback, enquanto os demais domínios aguardam provisionamento do projeto pessoal Supabase para ligação direta de ponta a ponta.
