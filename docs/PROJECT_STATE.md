# Estado Atual do Projeto — VITA Finance

- **Ciclo atual**:
  - **Frente A (VITA CORE)**: Homologada localmente (tag `v0.1.0-core-local` no commit `5e8af263d1e7f3715a05026a544d448287024b70`), auditoria de persistência/sessão/cadeia contábil concluída; **homologação remota pendente exclusivamente de autenticação em contas pessoais independentes**.
  - **Frente B (Ciclo B — VITA PLANNING)**: Implementada e homologada localmente no branch `feature/cycle-b-planning`.
- **Workspace local**: `C:\Dev\VitaFinance`
- **Hashes SHA-256 das Migrações**:
  - `20261207000001_vita_core_schema.sql`: `45BFA107C7B3FDB5B21BA73292ADA66126C98F029289FC16FCD3189783A47C96` *(inalterada)*
  - `20261207000002_vita_planning_schema.sql`: `B823C66D5211ED841877CF5554D59918DF8362251959EBB07E9205B8FF0F349F`
- **Isolamento de Infraestrutura & Bloqueio Externo (Seção 01)**:
  - Sessões MCP atuais do Supabase (`G10 - Operações`) e Vercel (`escalacontrato.g10@gmail.com`) pertencem à infraestrutura corporativa **G10** e **não foram tocadas** conforme diretriz expressa.
  - Nenhum repositório GitHub remoto, projeto Supabase remoto ou projeto Vercel foi criado ainda.
  - **Procedimento para destravar a Homologação Remota (Frente A)**:
    1. Autenticar Git/GitHub CLI na conta pessoal e criar repositório privado `vita-finance`.
    2. Autenticar Supabase MCP/CLI em organização pessoal (Free) e criar projeto exclusivo `vita-finance`.
    3. Aplicar `000001` e `000002` via `supabase db push` ou SQL Editor, validar RLS/RPCs diretamente no Postgres remoto e preencher `.env.local` (sem commitar).
    4. Autenticar Vercel MCP/CLI na conta pessoal Hobby, criar projeto exclusivo `vita-finance` com proteção de preview e executar suíte E2E contra o preview remoto.
- **Resultados Reais da Suíte de Regressão Local**:
  - `npm run typecheck`: aprovado (0 erros).
  - `npm run lint`: aprovado (0 erros, 0 warnings).
  - `npm run test:coverage`: 12 arquivos, 43/43 testes aprovados — `95,67%` statements, `97,59%` functions, `97,53%` lines em `src/domain` e `src/engines`.
  - `npm run test:sql` (`@electric-sql/pglite` PostgreSQL 17): 2 arquivos, 7/7 testes aprovados (Ciclo A + Ciclo B).
  - `npm run build`: Next.js 16.5.1 (Turbopack) compilado (30 rotas).
  - `npm run test:e2e`: 4/4 fluxos E2E aprovados (`vita-core.spec.ts` e `vita-planning.spec.ts` em `desktop-1440x900` e `mobile-390x844`), zero overflow horizontal, zero erros de console e zero violações críticas/sérias no `@axe-core/playwright`.
