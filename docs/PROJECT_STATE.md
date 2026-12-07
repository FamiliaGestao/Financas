# Estado Atual do Projeto — VITA Finance

- **Release Candidate Atual**: Branch `release/v1.0.0` (criado a partir de `dfe6354` em `feature/cycle-d-copilot`), consolidando os Ciclos A, B, C e D sob **Feature Freeze** para publicação V1.0.0.
- **Baselines Históricas Preservadas**:
  - **Ciclo A (VITA CORE)**: `v0.1.0-core-local` (`5e8af26`, `main`).
  - **Ciclo B (VITA PLANNING)**: `v0.2.0-planning-local` (`9b70c18`, `feature/cycle-b-planning`).
  - **Ciclo C (VITA INTELLIGENCE)**: `v0.3.0-intelligence-local` (`b2bf7eb`, `feature/cycle-c-intelligence`).
  - **Ciclo D + Gate C+**: `v0.4.0-copilot-local` (`0647b98`, `feature/cycle-d-copilot`).
- **Infraestrutura Pessoal Independente Conectada (V4.0)**:
  - **GitHub**: `origin` → `https://github.com/FamiliaGestao/Financas.git`.
  - **Supabase Pessoal**: Organização `dadvlqfmaerehsfbptgp`, projeto `Financas` (`wckltbpgxcncpvqmpidy`, PostgreSQL 17, `us-west-2`), 5 migrações aplicadas e `db advisors` com **0 erros** e **0 avisos** de `function_search_path_mutable` / `multiple_permissive_policies`.
  - **Vercel Pessoal**: Time `InoveTec` (`inove-tec`), projeto `financas778` (`https://financas778.vercel.app`), variáveis remotas obrigatórias configuradas (`VITA_REQUIRE_REMOTE_DB="true"`, `VITA_DEMO_MODE="false"`, `VITA_AI_ENABLED="false"`).
  - **Isolamento Corporativo**: Contas **G10 - Operações** intocadas.
- **Workspace local**: `C:\Dev\VitaFinance` (`.vita-data/household.json` preservado integralmente).
- **Hashes SHA-256 das Migrações**:
  - `20261207000001_vita_core_schema.sql`: `45BFA107C7B3FDB5B21BA73292ADA66126C98F029289FC16FCD3189783A47C96`
  - `20261207000002_vita_planning_schema.sql`: `3928CE9066CA0EC70E616AFCD7907F5385E4DA4040F21BB5A2A32202B49602B9`
  - `20261207000003_vita_intelligence_schema.sql`: `B05E71C4190FCE55755106D2D175E9E7BC445C797D442D0897573102C53EB754`
  - `20261207000004_vita_copilot_and_parity_schema.sql`: `D71F7CDF30D947D371AC29ECCBB27E90FA79CF047FE19CB7F6B5E6599B69EE60`
  - `20261207000005_vita_release_hardening.sql`: `279850A74F011C274D01D54E90264191330C0DD4811D5AD24C0F9548C4439573`

## Evidências da Release V1.0.0 (`release/v1.0.0`)

- `npm run test:coverage`: 21 arquivos, 80/80 testes aprovados — `96,95%` statements, `87,22%` branches, `97,75%` functions, `98,37%` lines em `src/domain` e `src/engines`.
- `npm run test:sql` (`@electric-sql/pglite` — PostgreSQL 17): 5 arquivos, 14/14 testes aprovados (Ciclos A + B + C + D + Hardening `000005`).
- **Homologação Remota PG17 (`wckltbpgxcncpvqmpidy`)**: 9 verificações multi-família aprovadas em transação isolada com `ROLLBACK` (bootstrap distinto de 2 famílias Alpha/Beta, convite/aceite, isolamento privado entre parceiros, bloqueio cross-tenant RLS, partidas dobradas + estorno, parcelamento 3x, alocação reserva→meta, cota IA + draft action, rebaixamento `viewer` e revogação).
- **CI/CD**: Workflow configurado em [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
- **Observações para Go-Live (`--prod`)**:
  1. `Confirm email = ON` está ativo no Supabase Auth do projeto hospedado (comportamento seguro de produção); validar um cadastro com e-mail real no Preview Vercel antes do `--prod`.
  2. `RemoteGatewayCopilotAdapter` permanece travado (`VITA_AI_ENABLED=false`) até habilitação explícita pós-release.
  3. Ciclo E longitudinal permanece planejado para evolução pós-V1.0 (`cycle-e-contracts.ts`).
