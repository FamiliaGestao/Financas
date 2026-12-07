# Regras Financeiras Invioláveis — VITA Finance

1. **Centavos Inteiros**: Todos os valores são armazenados e calculados em centavos inteiros (`bigint` / `BIGINT`).
2. **Partidas Dobradas**: Todo lançamento efetivado tem ao menos 2 contrapartidas e soma igual a zero centavo.
3. **Imutabilidade**: Lançamentos efetivados nunca são editados ou apagados; correções geram lançamento de reversão referenciando o evento original com motivo e auditoria.
4. **Transferências Neutras**: Transferências entre contas próprias não geram receita nem despesa e mantêm o saldo consolidado inalterado.
5. **Saldos Iniciais**: Saldos iniciais têm contrapartida em `EQUITY_OPENING` e não entram como receita.
6. **Cartões e Faturas**: Parcelamentos distribuem centavos residuais na 1ª parcela por padrão; política padrão `full_on_purchase`; pagamentos de fatura reduzem `LIABILITY_CARD` e `ASSET_LIQUID` sem gerar nova despesa de consumo.
7. **Estornos e Reembolsos**: Reduzem despesa/passivo com vínculo ao evento original, sem inflar receita recorrente.
8. **Orçamentos e SafeToSpend V2 (Ciclo B)**: Sugestões nunca são aplicadas automaticamente; `SafeToSpend V2 = max(0, min(folga_caixa, folga_orcamento))`.
9. **Dívidas, Metas, Patrimônio e Fechamento (Ciclo B)**: Principal amortizado entra em `LIABILITY_DEBT`; metas não inventam rendimentos futuros; fechamento conciliado exige `reconciliation_diff_cents = 0`.
10. **Importação CSV**: Idempotência por hash SHA-256 do arquivo e chave por linha; ambiguidades nunca são importadas automaticamente.
11. **Qualidade de Dados & Maturidade (Ciclo C)**: Mês sem movimentações sem conciliação/fechamento nunca é tratado como gasto zero; mês parcial nunca é tratado como economia comprovada (`C02`); sazonalidade anual estatística exige `>= 24` meses completos (`C16`).
12. **Sobreposição e Anualização de Economia (Ciclo C)**: Oportunidades no mesmo grupo/transações são consolidadas sem dupla contagem (`C05`); economias pontuais não são multiplicadas por 12.
13. **Verificação de Economia (Ciclo C)**: Aceitar recomendação ou concluir missão não comprova economia (`C06`, `C14`); a validação exige comparação de período completo e verificação de compensação em outras categorias.
14. **Saúde Financeira — FHS (`fhe-v1.0.0`)**: Pesos fixos `25/20/20/15/10/10`, cobertura `< 50%` mantém FHS indisponível (`C08`), risco de caixa/obrigação vencida trava em `59`, dívida `>= 40%`/rotativo trava em `55` (`C09`), transferências internas não inflam poupança (`C10`) e versões metodológicas diferentes preservam o histórico (`C18`).
15. **Metas Concorrentes & Rejeições (Ciclo C)**: A mesma economia potencial não é alocada integralmente a múltiplas metas (`C13`); recomendações rejeitadas permanecem suprimidas até alteração relevante dos dados (`C11`).
16. **Backtesting & Privacidade Indireta (Ciclo C)**: Walk-forward nunca utiliza dados futuros (`C15`) e trata denominadores próximos de zero; inteligência compartilhada jamais lê registros `private` (`C12`, `C20`).
17. **Copiloto IA sem Aritmética em LLM (Ciclo D — `D01`–`D09`, `D17`–`D19`)**: Modelos jamais calculam centavos ou consultam SQL direto; toda resposta passa por validação numérica e semântica pós-geração com fallback determinístico automático. Propostas `DraftAction` jamais são aplicadas sem confirmação explícita e revalidação de `contextFingerprint`.
18. **Proteção de Dados Locais & Anti-Fallback (`D12`, `D13`, `D16`)**: Testes automatizados são bloqueados de ler/modificar `.vita-data/`; produção falha de modo fechado se Supabase estiver ausente; validações de restauração executam apenas em sandbox em memória sem alterar dados ativos.
