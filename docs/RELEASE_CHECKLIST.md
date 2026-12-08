# Checklist de Release V1.0.0 — VITA Finance

## Legenda de Evidência
- **Implementado**: Código-fonte validado com TypeScript strict e ESLint.
- **Testado localmente**: Validado via Vitest, Next.js build e Playwright em `.vita-test-e2e-data` / `os.tmpdir()`.
- **Testado em Postgres PGlite / Remoto PG17**: Validado em PostgreSQL 17 (PGlite local + projeto pessoal `wckltbpgxcncpvqmpidy` em transação isolada com `ROLLBACK`).

## Matriz de Verificação Release 1.0.0

| Frente / Requisito | Implementado | Testado localmente | Testado em Postgres PGlite & Remoto PG17 | Homologação Externa / Preview |
|---|---|---|---|---|
| Proteção de `.vita-data` em testes (`D13`) | Sim | Sim (`persistence-contract`) | N/A | N/A (`household.json` preservado) |
| Contrato Gate C+, Adapter Atômico & Anti-fallback (`D12`) | Sim | Sim (`persistence-contract`, `request-dataset-context`) | Sim (`cycle_d`, `cycle_release_v1`, `cycle_release_v1_atomic` + PG17 Remoto) | `/api/health` confirma `version: "1.0.0"`, `persistenceMode: "supabase"` |
| Autenticação Real, Callback & Recuperação (`/login`, `/auth/callback`) | Sim | Sim (`typecheck`/`build`) | Sim (GoTrue signup + confirmação e-mail ativa) | UI `/login` + `/auth/callback` publicados e testados em produção |
| Convites, Aceite, RBAC & Concorrência Simultânea (`/familia`, `000005`, `000006`) | Sim | Sim (`release-v1-integrity`) | Sim (`cycle_release_v1_atomic_concurrency` + PG17 Remoto 2 usuários simultâneos) | Sem perda de atualização em faturas/dívidas; OCC HTTP 409 |
| Núcleo Contábil, Cartões, Parcelamentos & Estornos (`M01`) | Sim | Sim (`fce`, `accounting-chain`, `release-v1-integrity`) | Sim (`rls_and_ledger`, `cycle_d` + PG17 Remoto) | Persistência remota conectada |
| Motores de Planejamento & SafeToSpend V2 (`M02`, `M05`–`M07`, `M11`–`M13`) | Sim | Sim (`bie`, `cffe`, `dme`, `goals-rfpe-cle-wee`, `release-v1-integrity`) | Sim (`cycle_b_planning` + PG17 Remoto) | Persistência remota conectada |
| Inteligência Determinística, FHS & Missões (`M03`, `M04`, `M08`, `M09`, `M14`) | Sim | Sim (`data-quality-fie`, `sie`, `fhe-re-fae`, `backtesting`) | Sim (`cycle_c_intelligence`) | Persistência remota conectada |
| VITA Copilot `M10` (`faic-v1.0.0`, 20 tools, `D01`–`D09`, `D17`, `D18`) | Sim | Sim (`copilot-faic`, `vita-copilot-rc`, `release-v1-integrity`) | Sim (`cycle_d_copilot_and_parity` + PG17 Remoto) | Gateway externo desligado por segurança (`VITA_AI_ENABLED=false`) |
| Privacidade entre Parceiros & Cross-Tenant (`D14`, `D15`) | Sim | Sim (`persistence-contract`, `intelligence-privacy`, E2E) | Sim (`cycle_release_v1` + PG17 Remoto 2 famílias Alpha/Beta) | RLS verificada com `partner_reads=1 shared`, `outsider_reads=0` |
| Importação Segura CSV / OFX / XLSX / Cupom (`D10`, `D11`) | Sim | Sim (`advanced-import-notifications-reports`, E2E) | N/A | Persistência remota conectada |
| Backup SHA-256, CSV & Restauração Descartável PG17 (`D16`) | Sim | Sim (`executeDisposableBackupRestore` em `release-v1-integrity`) | Sim (`backup_disposable_db_restore.test.ts` em PGlite PG17) | Disponível em `POST /api/privacy` |
| CI/CD Pipeline & Vercel Preview (`financas778`) | Sim | `.github/workflows/ci.yml` criado | `db advisors` 0 erros | Preview Vercel publicado no projeto `inove-tec/financas778` |
| Contratos Preparatórios Ciclo E (`cycle-e-contracts.ts`) | Sim | Sim (`advanced-import-notifications-reports`) | N/A | Pós-release V1.0 (Ciclo E) |
