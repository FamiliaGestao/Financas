# Checklist de Release Candidate 1.0 — VITA Finance

## Legenda Honesta de Estado
- **Implementado**: Código-fonte completo no repositório.
- **Testado localmente**: Validado via Vitest, Next.js build ou Playwright em `.vita-test-e2e-data` / `os.tmpdir()`.
- **Testado em Postgres PGlite**: Validado em PostgreSQL 17 real com migrações `000001`–`000004`, triggers, RLS e `SECURITY DEFINER` RPCs.
- **Homologado remotamente (Bloqueado)**: Provisionamento GitHub/Supabase/Vercel aguarda credenciais pessoais do usuário; contas corporativas **G10 - Operações** permanecem estritamente intocadas.

## Matriz de Verificação RC 1.0

| Frente / Requisito | Implementado | Testado localmente | Testado em Postgres PGlite | Homologado remotamente |
|---|---|---|---|---|
| Proteção de `.vita-data` em testes (`D13`) | Sim | Sim (`persistence-contract`) | N/A | N/A |
| Contrato de Persistência Gate C+ & Anti-fallback (`D12`) | Sim | Sim (`persistence-contract`) | Sim (`cycle_d_copilot_and_parity`) | Bloqueado (credenciais pessoais) |
| Núcleo Contábil, Cartões, Parcelamentos & Estornos (`M01`) | Sim | Sim (`fce`, `accounting-chain`) | Sim (`rls_and_ledger`, `cycle_d`) | Bloqueado |
| Motores de Planejamento & SafeToSpend V2 (`M02`, `M05`–`M07`, `M11`–`M13`) | Sim | Sim (`bie`, `cffe`, `dme`, `goals-rfpe-cle-wee`) | Sim (`cycle_b_planning`) | Bloqueado |
| Inteligência Determinística, FHS & Missões (`M03`, `M04`, `M08`, `M09`, `M14`) | Sim | Sim (`data-quality-fie`, `sie`, `fhe-re-fae`, `backtesting`) | Sim (`cycle_c_intelligence`) | Bloqueado |
| VITA Copilot `M10` (`faic-v1.0.0`, 20 tools, `D01`–`D09`, `D17`, `D18`) | Sim | Sim (`copilot-faic`, `vita-copilot-rc`) | Sim (`cycle_d_copilot_and_parity`) | Bloqueado (gateway externo travado) |
| Privacidade entre Parceiros (`D14`, `D15`) | Sim | Sim (`persistence-contract`, E2E) | Sim (`cycle_d_copilot_and_parity`) | Bloqueado |
| Importação Segura CSV / OFX / XLSX / Cupom Opcional (`D10`, `D11`) | Sim | Sim (`advanced-import-notifications-reports`, E2E) | N/A | Bloqueado |
| Notificações, Resumo Semanal & Relatório Mensal | Sim | Sim (`advanced-import-notifications-reports`, E2E) | Sim (`cycle_d_copilot_and_parity`) | Bloqueado |
| Backup SHA-256, CSV & Restauração Dry-Run (`D16`) | Sim | Sim (`advanced-import-notifications-reports`, `/configuracoes`) | N/A | Bloqueado |
| Contratos Preparatórios Ciclo E (`cycle-e-contracts.ts`) | Sim | Sim (`advanced-import-notifications-reports`) | N/A | Aguarda Ciclo E |

## Pré-requisitos para Homologação Remota (Ciclo D Produção)
1. Criar repositório GitHub privado pessoal `vita-finance` (fora da organização G10).
2. Criar projeto pessoal no Supabase e aplicar migrações `000001`–`000004` em ordem.
3. Configurar `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` apenas em secrets seguros e `VITA_REQUIRE_REMOTE_DB="true"` na Vercel pessoal.
4. Ativar `VITA_ENABLE_EXTERNAL_AI="true"` apenas após validar provedor zero-retention, consentimento individual + familiar e limites de cota.
