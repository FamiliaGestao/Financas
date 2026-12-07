# Design System — VITA Finance

## Identidade Visual

- **Conceito**: Fintech serena, acolhedora e organizada (Verde mineral, branco suave, azul para projeções, âmbar para atenção, coral para riscos).
- **Tipografia**: `Plus Jakarta Sans` (títulos e valores hero) + `Inter` (corpo), com `tabular-nums` obrigatório em todos os valores monetários.
- **Espaçamento**: Sistema base 4px, raios de 12px a 24px (`rounded-xl` a `rounded-3xl`).

## Tokens de Cor & Contraste WCAG AA

| Token | Uso | Regra de Contraste |
|---|---|---|
| `--vita-canvas` / `--vita-surface` / `--vita-subtle` | Superfícies neutras (`#F8FAF9` / `#FFFFFF` / `#EEF3F1` claro) | Base neutra |
| `--vita-text-primary` / `--vita-text-secondary` | Tipografia principal e apoio | `>= 4.5:1` |
| `--vita-brand` / `--vita-on-brand` | Ações primárias e item ativo | `>= 4.5:1` |
| `--vita-positive-text` (`#0F5E43` claro) | Textos de realização e economia sobre tintas | Contraste AA `>= 6:1` |
| `--vita-warning-text` (`#854C08` claro) | Textos de atenção e próximo passo | Contraste AA `>= 6:1` |
| `--vita-risk-text` (`#9E2D24` claro) | Textos de risco, atraso e erro | Contraste AA `>= 6:1` |
| `--vita-projection-text` (`#1E4894` claro) | Textos de projeção, cobertura e evidência | Contraste AA `>= 6:1` |

## Evolução do Design no Ciclo C

- **Navegação Principal Preservada (5 itens)**: `Início`, `Movimentações`, `Planejamento`, `Objetivos` e `Inteligência` (sem menus paralelos por motor).
- **Central VITA Intelligence (`/inteligencia`)**: Alternador de escopo (`Família (Compartilhado)` vs `Meu Espaço Pessoal`), faixa executiva de 4 KPIs e 6 abas progressivas responsivas (`Visão geral`, `Oportunidades`, `Padrões de consumo`, `Plano de ação`, `Evolução financeira`, `O que o VITA aprendeu`).
- **Dashboard Principal (`/`)**: `SafeToSpendHeroCard` preservado como elemento central, acompanhado pelo bloco compacto `Pulso VITA Intelligence` e estado vazio inteligente guiado quando não há histórico suficiente.
- **Natureza dos Dados (`DataNatureBadge`)**: Distingue `Realizado`, `Previsto`, `Estimado`, `Projetado`, `Não conciliado` e `Indisponível`.
