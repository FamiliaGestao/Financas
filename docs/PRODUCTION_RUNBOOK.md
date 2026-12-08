# Runbook de Produção — VITA Finance V1.0

## 1. Arquitetura de Infraestrutura (Pessoal / Independente)

- **Repositório GitHub**: `https://github.com/FamiliaGestao/Financas` (`release/v1.0.0` → promover para `main` somente após GO formal).
- **Supabase**: Projeto pessoal `Financas` (`wckltbpgxcncpvqmpidy`, PostgreSQL 17, `us-west-2`).
- **Vercel**: Projeto `inove-tec/financas778` (`https://financas778.vercel.app`).
- **Isolamento Corporativo**: Contas corporativas (G10) nunca são tocadas ou referenciadas.

## 2. Variáveis de Ambiente Obrigatórias na Vercel

Configuradas para `Production` e `Preview`:

- `NEXT_PUBLIC_SUPABASE_URL`: URL pública do projeto `wckltbpgxcncpvqmpidy`.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: Chave publishable (`sb_publishable_...`). Nunca usar `service_role` no frontend ou em rotas comuns.
- `VITA_REQUIRE_REMOTE_DB="true"`: Impede boot ou operação silenciosa em filesystem local (`D12`).
- `VITA_DEMO_MODE="false"`: Desativa carga automática de dados fictícios.
- `VITA_AI_ENABLED="false"`: Mantém provedor externo de LLM desligado por padrão (Copilot opera via motor determinístico até consentimento e chave explícita).

## 3. Procedimento de Deploy & Migrações

2. Criar projeto pessoal no Supabase e aplicar migrações `000001`–`000006` em ordem.
   - `npm run test:sql` (inclui `backup_disposable_db_restore.test.ts` em PostgreSQL 17 descartável)
   - `npx supabase db push --remote=wckltbpgxcncpvqmpidy --yes`
   - `npx supabase db advisors --remote=wckltbpgxcncpvqmpidy`
   - Garantir nas configurações **Authentication → URL Configuration** do Supabase: `Site URL` = `https://financas778.vercel.app` e Redirect URLs contendo `https://financas778.vercel.app/auth/callback` e `https://financas778-*-inove-tec.vercel.app/auth/callback`.
2. Validar qualidade local completa:
   - `npm run typecheck && npm run lint && npm run test:coverage && npm run build && npm run test:e2e`
3. Deploy em **Preview** e promoção para **Produção**:
   - Preview: `npx vercel deploy --yes`
   - Produção (`main` + tag `v1.0.0`): `npx vercel deploy --prod --yes`
   - Smoke check público em `https://financas778.vercel.app`: `GET /api/health` (`HTTP 200`, `version: "1.0.0"`, `persistenceMode: "supabase"`), `GET /login` (`HTTP 200`), `GET /manifest.webmanifest` (`HTTP 200`), `GET /api/dashboard` (`HTTP 401` sem sessão) e `POST /api/auth` (`HTTP 403` em modo remoto).

## 4. Backup, Exportação & Recuperação (In-Memory vs Banco Descartável)

- **Exportação do Usuário**: `GET /api/privacy?format=json` gera `BackupBundle` com `checksumSha256` e `ledgerIntegrityCheckCents` respeitando estritamente `visibility` (`shared` vs `private` do solicitante).
- **Validação em Memória Isolada (`validate_restore_dry_run` / `verify_disposable_restore`)**: `POST /api/privacy` valida schema, SHA-256, soma zero do ledger e integridade referencial sem alterar banco ou `.vita-data`.
- **Restauração Efetiva em Banco Descartável (Comprovada em PostgreSQL 17)**: `supabase/tests/backup_disposable_db_restore.test.ts` restaura um `BackupBundle` real em uma instância limpa e descartável de PostgreSQL 17 com migrações `000001`–`000006` e comprova via SQL (`v_account_balances`, `ledger_postings`, `credit_cards`, `goal_allocations`) a recuperação exata de registros, relacionamentos e saldos.
- **Snapshots do Banco**: Utilizar backups automáticos diários do painel Supabase para disaster recovery de infraestrutura sem jamais sobrescrever ou executar `TRUNCATE` na base definitiva.

## 5. Resposta a Incidentes & Rollback

- **Falha após deploy Vercel**:
  - Executar rollback instantâneo pelo painel Vercel para o deployment estável anterior ou `npx vercel rollback <deployment-url> --yes`.
- **Falha ou regressão de schema SQL**:
  - **Nunca** editar migrações aplicadas (`000001`–`000006`). Criar nova migração corretiva incremental, validar em `npm run test:sql` (PGlite PG17), e aplicar com `npx supabase db push`.
- **Suspeita de vazamento de chave**:
  - Rotacionar imediatamente a chave no Supabase/Vercel, verificar `git log` e invalidar sessões ativas.
- **Erros de persistência em produção (`REMOTE_FETCH_ERROR` / `REMOTE_WRITE_ERROR`)**:
  - O sistema falha de forma explícita (`fail-closed`, `D12`) sem gravar em disco temporário. Inspecionar logs da Vercel (`npx vercel logs`) e logs do Postgres no painel Supabase (`wckltbpgxcncpvqmpidy`).

## 6. Sinais de Monitoramento Pós-Release

- Disponibilidade de `/api/health` (`persistenceMode === "supabase"`, status `200`).
- Taxa de erros 401/403 (esperados apenas para requisições não autenticadas ou RBAC `viewer`) vs 500.
- Alertas de segurança/performance em `npx supabase db advisors --remote=wckltbpgxcncpvqmpidy`.
