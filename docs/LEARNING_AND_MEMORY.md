# Aprendizado e Memória Financeira Persistente — VITA Finance

## 1. Arquitetura de Memória (`financial_preferences` & `merchant_category_mappings`)

A memória financeira é isolada por `household_id`, `owner_user_id` e `visibility` (`shared` vs `private`), distinguindo explicitamente:
- **Preferências explícitas (`explicit`)**: definidas conscientemente pelo usuário na aba *O que o VITA aprendeu* ou na proteção de categorias (`is_protected`).
- **Correções e histórico (`category_correction` / `history`)**: aprendidas por `suggestAdaptiveCategory()` em `src/engines/fie/intelligence.ts`, sempre permitindo substituição imediata sem presumir finalidade única para todo gasto no estabelecimento.
- **Preferências inferidas (`is_inferred = true`)**: observações derivadas do comportamento (ex.: categoria predominante do escopo), auditáveis e removíveis a qualquer momento.
- **Feedback de recomendações (`recommendation_feedback`)**: registra `accepted | rejected | snoozed | not_applicable | review_requested` com `data_fingerprint` e motivo opcional.

## 2. Regras de Rejeição e Reabertura (`C11`)

Quando o usuário rejeita ou marca uma recomendação como não aplicável, a recomendação permanece suprimida (`status = "rejected"`) enquanto `dataFingerprint` não sofrer alteração material na base de dados do respectivo escopo.

## 3. Segregação e Privacidade Indireta (`C12` e `C20`)

- **Escopo `shared`**: `IntelligenceService` filtra todas as entidades (`transactions`, `accounts`, `debts`, `budgets`, `reserves`, `goals`, `financialPreferences`, `merchantCategoryMappings`) para `visibility === "shared"` antes de acionar qualquer motor.
- **Escopo `personal`**: acessível e computado exclusivamente para `ownerUserId === ctx.userId` e `visibility === "private"`.
- Consequência verificada nos testes (`intelligence-privacy.test.ts` e `cycle_c_intelligence.test.ts`): despesas ou preferências pessoais de um integrante nunca aparecem — nem alteram direta ou indiretamente — recomendações, oportunidades ou pontuações do parceiro ou do painel compartilhado.
- Na interface `/inteligencia` (aba *O que o VITA aprendeu*), o usuário pode consultar, criar, atualizar proteções e **excluir** aprendizados inferidos via `DELETE/POST /api/intelligence`.
