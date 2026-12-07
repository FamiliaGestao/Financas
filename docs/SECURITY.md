# Segurança e Privacidade — VITA Finance

## Controles Reforçados (Ciclos A + B + C)

1. **Separação Estrita de Ambiente (`src/repositories/runtime-mode.ts`)**:
   - `resolvePersistenceMode()` bloqueia fallback silencioso para `LocalStore` quando `VERCEL=1`, `VITA_ENV=production` ou `VITA_REQUIRE_REMOTE_DB=true` sem Supabase remoto configurado, lançando `PersistenceConfigurationError`.
   - `assertLocalStoreAllowed()` protege toda leitura/escrita em `.vita-data/` (pasta explicitamente ignorada no `.gitignore` e ausente do controle de versão).
2. **Bloqueio de Impersonação / Troca de Usuário em Produção**:
   - `isLocalDevAuthAllowed()` e `assertLocalDevAuthAllowed()` restringem a seleção simulada de integrantes em `/api/auth` e `/login` exclusivamente ao ambiente local de desenvolvimento (retorna HTTP `403 LOCAL_DEV_AUTH_FORBIDDEN` se `VERCEL=1`, `VITA_ENV=production`, `VITA_DISABLE_LOCAL_DEV_AUTH=true` ou Supabase remoto configurado).
3. **Sessão Real por Requisição (`src/security/session.ts`)**:
   - Modo local utiliza cookie `HttpOnly` (`vita_local_session`, `SameSite=Lax`). Logout grava sentinela `__logged_out__`, fazendo páginas Server Component redirecionarem para `/login` e APIs retornarem `401`.
   - Modo remoto delega exclusivamente a `supabase.auth.getUser()` por requisição (nunca `user_metadata` para autorização).
   - Papéis `viewer` e integrantes `revoked` recebem bloqueio `403` em qualquer mutação (inclusive nas rotas de `/api/intelligence`).
4. **Privacidade Direta e Indireta na Inteligência (`C12` e `C20`)**:
   - `IntelligenceService` aplica segregação estrita por escopo antes de executar qualquer motor:
     - Escopo `shared`: filtra exclusivamente registros `visibility = 'shared'`; despesas, contas, dívidas ou preferências `private` de um integrante jamais entram em FHS, padrões, oportunidades ou recomendações compartilhadas.
     - Escopo `personal`: filtra exclusivamente `visibility = 'private' AND owner_user_id = ctx.userId`.
   - RLS no Postgres (`000001` + `000002` + `000003`): todas as tabelas de domínio e inteligência aplicam `ENABLE + FORCE ROW LEVEL SECURITY`, triggers `vita_private.guard_ownership_columns()` e políticas `TO authenticated`.
5. **Preparação Segura Ciclo D & LGPD**:
   - Zero chamadas a modelos generativos externos no Ciclo C; `aiConsentEnabled = false` por padrão.
   - `buildStructuredCopilotPayload()` bloqueia payloads quando consentimento está desligado e sanitiza identificadores sensíveis (`[CPF_OCULTO]`, `[EMAIL_OCULTO]`).
   - Importador CSV sanitiza fórmulas (`=`, `+`, `-`, `@`); exportação autorizada disponível em `/api/privacy`.
