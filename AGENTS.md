# AGENTS.md — Guia Operacional para Agentes no VITA Finance

Este repositório segue a especificação mestre em [`docs/MASTER_SPEC.md`](docs/MASTER_SPEC.md). Qualquer agente que assumir a continuidade deste projeto deve ler primeiro [`docs/PROJECT_STATE.md`](docs/PROJECT_STATE.md) e [`docs/FINANCIAL_RULES.md`](docs/FINANCIAL_RULES.md).

## Regras Invioláveis de Engenharia

1. **Precisão Monetária**: Nunca usar `number` em ponto flutuante como fonte da verdade financeira. Valores monetários devem ser manipulados exclusivamente em centavos inteiros (`bigint` em TypeScript, `BIGINT` em PostgreSQL) e serializados como string decimal/inteira em JSON.
2. **Ledger de Partidas Dobradas**: Todo evento efetivado gera um lançamento balanceado (`soma = 0`, `>= 2 contrapartidas`). Nunca editar ou apagar `ledger_postings` efetivados; usar reversão auditada.
3. **Inteligência Híbrida**: Motores determinísticos (`src/engines/`) são a única fonte de saldos, faturas, parcelas, projeções e SafeToSpend. IA generativa (Ciclo D) nunca inventa ou altera valores financeiros.
4. **Segurança e Privacidade**:
   - Nunca expor `service_role` no frontend.
   - Nunca confiar em `user_metadata` para autorização.
   - Consentimento de IA (`aiConsentEnabled`) inicia `false` por padrão.
   - Registros com `visibility = 'private'` pertencem exclusivamente ao `ownerUserId` e não podem aparecer em totais ou gráficos compartilhados.
5. **Provisionamento Remoto**: Nunca criar projetos ou bancos remotos no Supabase ou Vercel sem confirmação explícita do usuário e identificação da conta/organização correta.
6. **Dados de Teste**: Nunca misturar fixtures de demonstração com dados reais. O workspace local inicia vazio por padrão.

## Estrutura de Diretórios

- `src/domain/` — Tipos canônicos, aritmética monetária (`money.ts`), invariantes (`invariants.ts`) e categorias iniciais.
- `src/engines/` — Motores financeiros puros, versionados e testáveis (`fce/`, `safe-to-spend/`).
- `src/security/` — Autorização, privacidade familiar, guardas de IA e clientes Supabase por requisição.
- `src/repositories/` — Persistência local isolada (`.vita-data/`, gitignored) e adaptador Supabase.
- `src/services/` — Camada de aplicação orquestrando engines, validação e persistência.
- `src/app/` e `src/features/` — Interface Next.js App Router mobile-first + PWA e Route Handlers Zod.
- `supabase/migrations/` — Migrações PostgreSQL reproduzíveis.
- `supabase/tests/` — Testes SQL reais de ledger e matriz RLS em PGlite.
- `src/tests/` — Testes unitários, propriedade (`fast-check`) e E2E (`Playwright` + `axe-core`).
