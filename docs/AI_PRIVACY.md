# Privacidade, Governança e Segurança de IA — VITA Finance

## Controles Obrigatórios
1. **Consentimento Desligado por Padrão (`D03`)**:
   - `aiConsentEnabled` (individual) e `familyConsentGranted` (núcleo familiar em `ai_quota_configs`) iniciam como `false`.
   - `assertCopilotAuthorization()` bloqueia qualquer chamada externa sem consentimento individual, sem consentimento familiar no espaço compartilhado e sem política explícita do provedor.
2. **Política Estrita de Provedor Externo (`assertExternalProviderPolicy`)**:
   - Exige `zeroDataRetention === true` e `noTraining === true`. Provedores que retêm logs ou usam prompts para treinamento são rejeitados (`AI_PROVIDER_POLICY_REJECTED`).
3. **Minimização e Sanitização (`sanitizeForExternalProvider`)**:
   - Remove e mascara automaticamente CPF (`[CPF_OCULTO]`), CNPJ (`[CNPJ_OCULTO]`), números de cartão (`[CARTAO_OCULTO]`), e-mails (`[EMAIL_OCULTO]`) e tokens/senhas (`[CREDENCIAL_OCULTA]`) com teto de comprimento antes de qualquer saída externa potencial.
4. **Cota Mensal e Contabilidade de Consumo (`D08` & `D19`)**:
   - `ai_usage_ledger` registra modelo, provedor, chamadas, tokens e custo estimado (`BIGINT` micros de USD).
   - No Postgres (`000004`), `vita_consume_ai_quota` utiliza `SELECT ... FOR UPDATE` sobre `ai_quota_configs` e bloqueia concorrência acima de `monthly_call_limit`, `per_operation_max_tokens` e `monthly_budget_usd_micros`.
5. **Isolamento entre Integrantes (`D14` & `D15`)**:
   - Perguntas do Titular no escopo `shared` ou `personal` jamais têm acesso a transações, contas, dívidas ou rascunhos `visibility = 'private'` pertencentes ao Parceiro.
6. **Controle de Histórico pelo Usuário**:
   - O usuário pode pausar/reativar memória por conversa (`toggle_memory`) ou excluir conversas (`delete_conversation`) diretamente na UI do Copiloto e em `/api/copilot`.
7. **Separação Local vs Produção (`D18`)**:
   - Em desenvolvimento e testes locais, nenhuma chamada paga a APIs externas ocorre; todos os fluxos operam com o `DeterministicLocalCopilotProvider`.
