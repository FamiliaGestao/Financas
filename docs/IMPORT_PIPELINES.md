# Pipelines de Importação Segura — VITA Finance

## Formatos Suportados (`src/engines/importer/`)
1. **CSV (`csv-import.ts`)**: Datas brasileiras (`DD/MM/YYYY`) e ISO (`YYYY-MM-DD`), deduplicação por hash SHA-256 do arquivo e chave por linha, revisão manual obrigatória de duplicidades ambíguas e sanitização de CSV Formula Injection (`=`, `+`, `-`, `@`).
2. **OFX (`advanced-import.ts` — `parseOfxToRows`)**: Extração de blocos `<STMTTRN>`, conversão de `<DTPOSTED>` e `<TRNAMT>`, preservação de `<FITID>` para deduplicação idempotente (`D10`) e sanitização de `<MEMO>`/`<NAME>`.
3. **XLSX sem Macros (`advanced-import.ts` — `parseXlsxToCsvLines`)**: Leitor determinístico de entradas ZIP/XML (`xl/sharedStrings.xml` e `xl/worksheets/sheet1.xml`, suportando células compartilhadas `t="s"`, `inlineStr` e numéricas), sem bibliotecas pesadas e com conversão segura de decimais numéricos.
4. **Itens Opcionais de Cupom (`receipt-items.ts`)**: Recurso opcional preparatório para comparação unitária no Ciclo E (`parseReceiptItemsText`), normalizando unidades (`kg -> g`, `l -> ml`, `un -> un`) e bloqueando comparações entre unidades incompatíveis (`compareProductPricesSafely`).

## Controles de Segurança contra Arquivos Não Confiáveis (`D11`)
- `validateUntrustedImportFile()` rejeita:
  - Arquivos vazios (`INVALID_FILE_EMPTY`) ou maiores que **2 MB** (`MAX_IMPORT_BYTES`).
  - Extensões perigosas ou com suporte a macros (`.exe`, `.bat`, `.cmd`, `.ps1`, `.sh`, `.js`, `.mjs`, `.xlsm`, `.docm`, `.vbs`).
  - Binários executáveis detectados por assinatura (`MZ` / `ELF`).
  - Conteúdo ativo em ZIP/XML (`vbaProject.bin`, `<script`).
- Descrições importadas passam por `sanitizeImportedDescription()` (neutro a CSV Formula Injection e a padrões de prompt injection — `D05`).
