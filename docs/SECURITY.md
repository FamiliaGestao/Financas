# Segurança e Privacidade — VITA Finance

## Controles Reforçados na Auditoria do Ciclo A + Ciclo B

1. **Separação Estrita de Ambiente (`src/repositories/runtime-mode.ts`)**:
   - `resolvePersistenceMode()` bloqueia fallback silencioso para `LocalStore` quando `VERCEL=1`, `VITA_ENV=production` ou `VITA_REQUIRE_REMOTE_DB=true` sem Supabase remoto configurado, lançando `PersistenceConfigurationError`.
   - `assertLocalStoreAllowed()` protege toda leitura/escrita em `.vita-data/`.
2. **Sessão Real por Requisição (`src/security/session.ts` e `/api/auth`)**:
   - Modo local utiliza cookie `HttpOnly` (`vita_local_session`, `SameSite=Lax`). Logout grava sentinela `__logged_out__`, fazendo páginas Server Component redirecionarem para `/login` e APIs retornarem `401`.
   - Modo remoto delega exclusivamente a `supabase.auth.getUser()` por requisição (nunca cliente global compartilhado nem `user_metadata`).
   - Papéis `viewer` e integrantes `revoked` recebem bloqueio `403` em qualquer tentativa de mutação.
3. **RLS Multi-Tenant e Privacidade (`000001` + `000002`)**:
   - Todas as 30+ tabelas de domínio possuem `ENABLE + FORCE ROW LEVEL SECURITY`, trigger `vita_private.guard_ownership_columns()` e políticas explícitas `TO authenticated`.
   - Registros `visibility = 'private'` permanecem inacessíveis a qualquer outro integrante da família, inclusive em totais e gráficos.
4. **Dados Não Confiáveis & LGPD**:
   - Importação CSV sanitiza fórmulas (`=`, `+`, `-`, `@`) contra CSV Formula Injection.
   - `aiConsentEnabled = false` por padrão; nenhuma chamada externa de IA ocorre nos Ciclos A e B.
   - Exportação JSON autorizada em `/api/privacy`.
