# Segurança e Privacidade — VITA Finance

## Controles Implementados no Ciclo A

1. **Row Level Security (RLS)**:
   - Todas as tabelas possuem `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`.
   - Políticas explícitas por entidade usando `TO authenticated` (nunca `auth.role()`).
   - Helpers em schema não exposto (`vita_private`), `SECURITY DEFINER`, `SET search_path = ''`, verificação de `(SELECT auth.uid())`, grants mínimos.
2. **Privacidade Familiar (`shared` vs `private`)**:
   - Registros com `visibility = 'private'` são visíveis apenas ao `owner_user_id`.
   - Trigger `vita_private.guard_ownership_columns()` impede alteração de `household_id`, `owner_user_id` e conversão de registros `shared` de outro integrante em `private`.
   - Agregações compartilhadas e totais nunca incluem registros privados de outros membros (`filterAuthorizedRecords`).
3. **Sessão e Chaves**:
   - Criação de cliente Supabase por requisição (`createSupabaseServerClient`), nunca compartilhado globalmente.
   - Nenhuma chave `service_role` no frontend.
   - `Cache-Control: no-store` em endpoints financeiros dinâmicos.
   - Headers de segurança configurados em `next.config.ts` (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`).
4. **IA e LGPD**:
   - `aiConsentEnabled = false` por padrão; guarda `assertAiConsentGranted` bloqueia qualquer chamada externa sem consentimento.
   - Exportação de dados autorizados em JSON (`/api/privacy`).
