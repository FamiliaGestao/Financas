# Backup, Portabilidade e Recuperação — VITA Finance

## Exportação Portável (`src/engines/backup/portability.ts`)
1. **JSON Estruturado com Checksum SHA-256 (`buildPortableJsonBackup` / `GET /api/privacy?format=json`)**:
   - Exporta exclusivamente os registros autorizados do escopo do usuário autenticado (`filterAuthorizedRecords`), preservando valores monetários inteiros sem perda de precisão (`__vitaBigInt`).
   - Recalcula `ledgerIntegrityCheckCents` via `computeLedgerBalances` e gera `checksumSha256` sobre o bloco `data`.
2. **CSV Sanitizado (`buildPortableCsvExport` / `GET /api/privacy?format=csv`)**:
   - Exporta movimentações autorizadas com proteção contra Formula Injection (`sanitizeUntrustedCsvText`).
3. **Relatórios Exportáveis (`GET /api/reports`)**:
   - Resumo Financeiro Semanal (`?type=weekly&format=json|csv`) e Relatório Mensal Inteligente (`?type=monthly&format=json|csv`).

## Validação e Restauração Isolada — Dry-Run (`D16`)
- **`validateAndRestoreBackupIsolated(rawJson)` / `POST /api/privacy { action: "validate_restore_dry_run" }`**:
  - Executa deserialização segura e verificação de integridade em memória isolada/descartável, sem jamais modificar a base ativa.
  - Verifica correspondência exata do `checksumSha256` (detectando adulterações) e soma zero de todas as entradas contábeis (`journalEntries`).
- **Proteção contra Limpeza Acidental (`D13`)**:
  - Endpoints destrutivos de reset (`POST /api/onboarding { action: "reset_empty" }`) exigem confirmação explícita (`confirmDestructiveReset: true`) em uso não-teste e jamais aceitam acesso de rotinas de teste ao diretório real `.vita-data`.
