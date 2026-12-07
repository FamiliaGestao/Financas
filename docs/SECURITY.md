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
5. **VITA Copilot, Backup & Proteção de Dados (Ciclo D + RC 1.0)**:
   - **Proteção Absoluta de `.vita-data/` (`D13`)**: `assertSafeLocalDataPath()` bloqueia leitura/gravação/exclusão em ambiente de teste (`DATA_PROTECTION_ERROR`), e `/api/onboarding { action: "reset_empty" }` exige `confirmDestructiveReset: true` fora de ambiente de teste.
   - **Consentimento Duplo e Anti-Alucinação (`D01`–`D09`, `D17`, `D18`)**: consentimento individual (`aiConsentEnabled`) e familiar (`familyConsentGranted`) desligados por padrão; política obrigatória zero-retention/no-training; 20 ferramentas `z.strictObject` read-only; guarda de prompt injection e minimização PII (`[CPF_OCULTO]`, `[EMAIL_OCULTO]`, `[CARTAO_OCULTO]`, `[CREDENCIAL_OCULTA]`); validador pós-geração com fallback determinístico; `RemoteGatewayCopilotAdapter` travado localmente.
   - **Privacidade entre Integrantes no Copiloto e Notificações (`D14`, `D15`)**: registros `private` nunca entram no contexto `shared` nem no contexto `personal` do cônjuge; prévias de notificação ocultam valores sensíveis na tela bloqueada.
   - **Importadores & Backup (`D10`, `D11`, `D16`)**: bloqueio de extensões executáveis/macros (`.xlsm`, `.exe`, `vbaProject.bin`, `<script>`), limite de 2 MB, sanitização de injeção em CSV/OFX/XLSX, exportação SHA-256 JSON + CSV e validação isolada de restauração em sandbox (`Dry-Run`).
