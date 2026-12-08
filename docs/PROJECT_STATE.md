# Estado Atual do Projeto — VITA Finance

- **Release Final**: VITA Finance `V1.0.0` (merge `release/v1.0.0` → `main` + tag `v1.0.0`) sob **Feature Freeze**.
- **Baselines Históricas Preservadas**:
  - **Ciclo A (VITA CORE)**: `v0.1.0-core-local` (`5e8af26`, `main`).
  - **Ciclo B (VITA PLANNING)**: `v0.2.0-planning-local` (`9b70c18`, `feature/cycle-b-planning`).
  - **Ciclo C (VITA INTELLIGENCE)**: `v0.3.0-intelligence-local` (`b2bf7eb`, `feature/cycle-c-intelligence`).
  - **Ciclo D + Gate C+**: `v0.4.0-copilot-local` (`0647b98`, `feature/cycle-d-copilot`).
- **Infraestrutura Pessoal Independente Conectada (V4.0)**:
  - **GitHub**: `origin` → `https://github.com/FamiliaGestao/Financas.git`.
  - **Supabase Pessoal**: Organização `dadvlqfmaerehsfbptgp`, projeto `Financas` (`wckltbpgxcncpvqmpidy`, PostgreSQL 17, `us-west-2`), 6 migrações aplicadas (`000001`–`000006`) e `db advisors` com **0 erros** e **0 avisos** de `function_search_path_mutable` / `multiple_permissive_policies`.
  - **Vercel Pessoal**: Time `InoveTec` (`inove-tec`), projeto `financas778` (`https://financas778.vercel.app`), variáveis remotas obrigatórias configuradas (`VITA_REQUIRE_REMOTE_DB="true"`, `VITA_DEMO_MODE="false"`, `VITA_AI_ENABLED="false"`).
  - **Isolamento Corporativo**: Contas **G10 - Operações** intocadas.
- **Workspace local**: `C:\Dev\VitaFinance` (`.vita-data/household.json` preservado integralmente).
- **Hashes SHA-256 das Migrações**:
  - `20261207000001_vita_core_schema.sql`: `45BFA107C7B3FDB5B21BA73292ADA66126C98F029289FC16FCD3189783A47C96`
  - `20261207000002_vita_planning_schema.sql`: `3928CE9066CA0EC70E616AFCD7907F5385E4DA4040F21BB5A2A32202B49602B9`
  - `20261207000003_vita_intelligence_schema.sql`: `B05E71C4190FCE55755106D2D175E9E7BC445C797D442D0897573102C53EB754`
  - `20261207000004_vita_copilot_and_parity_schema.sql`: `D71F7CDF30D947D371AC29ECCBB27E90FA79CF047FE19CB7F6B5E6599B69EE60`
  - `20261207000005_vita_release_hardening.sql`: `279850A74F011C274D01D54E90264191330C0DD4811D5AD24C0F9548C4439573`
  - `20261207000006_vita_atomic_sync_and_concurrency.sql`: `2D12E8A006763792001262CAF76484D201A0A9C9459CC25A41C6FC36D3A4EB95`

## Evidências da Release V1.0.0 (`V4.1`)

- `npm run test:coverage`: 21 arquivos, 80/80 testes aprovados — `96,95%` statements, `87,22%` branches, `97,75%` functions, `98,37%` lines em `src/domain` e `src/engines`.
- `npm run test:sql` (`@electric-sql/pglite` — PostgreSQL 17): 7 arquivos, 17/17 testes aprovados (Ciclos A + B + C + D + Hardening `000005` + Commit Atômico/Concorrência `000006` + Restauração em Banco Descartável PG17).
- **Homologação Remota PG17 (`wckltbpgxcncpvqmpidy`)**: Validações multi-família (`000005`, 9/9 checks) e commit atômico / concorrência simultânea (`000006`: `stmt_total=40000`, `debt_bal=150000`, `acc_bal=800000`, `ledger_sum=0`, OCC `CONCURRENT_MODIFICATION_CONFLICT` + rollback integral) aprovadas em transação isolada com `ROLLBACK`.
- **Autenticação & Callback**: `/auth/callback` (PKCE `code` e OTP `token_hash`), `/login` (Entrar, Criar conta, Recuperar senha e Redefinição de senha `mode=recovery`) e `Confirm email = ON`.
- **CI/CD**: Workflow configurado em [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
- **Estado Pós-Publicação**:
  1. `RemoteGatewayCopilotAdapter` permanece travado (`VITA_AI_ENABLED=false`); Copiloto determinístico operacional em produção.
  2. Ciclo E longitudinal permanece planejado para evolução pós-V1.0 (`cycle-e-contracts.ts`).
