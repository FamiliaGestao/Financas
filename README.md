# VITA Finance

**Controle. Estabilidade. Prosperidade.**

Plataforma de inteligência financeira pessoal e familiar em português brasileiro (`pt-BR`) e moeda Real brasileiro (`BRL`), construída como monólito modular orientado a domínios com núcleo contábil determinístico de partidas dobradas.

## Stack Implementada (Ciclo A — VITA CORE)

- **Aplicação Web & PWA**: Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS v4.
- **Núcleo Financeiro**:
  - **FCE (`fce-v1.0.0`)**: Ledger de partidas dobradas, precisão em centavos inteiros (`bigint`), cartões/faturas, parcelamentos, recorrências e Três Visões Financeiras (`V1 Consumo`, `V2 Compromissos`, `V3 Caixa Realizado`).
  - **SafeToSpend (`sts-v1.0.0`)**: Disponibilidade segura até o próximo recebimento e até o fechamento do mês, com detecção de risco de caixa intramês e memória de cálculo auditável.
- **Banco e Segurança**: PostgreSQL 17 / Supabase com RLS explícito (`FORCE ROW LEVEL SECURITY`), triggers deferíveis de balanço do ledger, imutabilidade de lançamentos efetivados e alocação concorrente segura de reservas (`vita_allocate_reserve_to_goal`).
- **Qualidade & Testes**: Vitest + fast-check, PGlite (testes reais SQL/RLS), Playwright + axe-core (desktop `1440×900` e mobile `390×844`).

## Execução Local

```bash
npm install
npm run dev
```

Acesse `http://localhost:3000`.

### Scripts Disponíveis

| Script | Finalidade |
|---|---|
| `npm run typecheck` | Validação TypeScript estrita (`tsc --noEmit`) |
| `npm run lint` | Lint ESLint / Next Core Web Vitals |
| `npm run test:coverage` | Testes unitários e de propriedade (`src/tests`) com cobertura >= 95% |
| `npm run test:sql` | Testes reais da migração SQL, triggers de ledger e matriz RLS em PostgreSQL 17 (PGlite) |
| `npm run build` | Build de produção Next.js |
| `npm run test:e2e` | Suíte Playwright + axe-core em mobile (`390×844`) e desktop (`1440×900`) |

## Variáveis de Ambiente

Copie `.env.example` para `.env.local` somente quando conectar a um projeto Supabase exclusivo. Nunca versionar `.env*`, tokens ou dados financeiros reais.

## Documentação

Consulte o diretório [`docs/`](docs/MASTER_SPEC.md) e [`AGENTS.md`](AGENTS.md) para detalhes completos de arquitetura, regras financeiras, banco de dados, segurança e estado atual do projeto.
