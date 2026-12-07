# Regras Financeiras Invioláveis — VITA Finance

1. **Centavos Inteiros**: Todos os valores são armazenados e calculados em centavos inteiros (`bigint` / `BIGINT`).
2. **Partidas Dobradas**: Todo lançamento efetivado tem ao menos 2 contrapartidas e soma igual a zero centavo.
3. **Imutabilidade**: Lançamentos efetivados nunca são editados ou apagados; correções geram lançamento de reversão referenciando o evento original com motivo e auditoria.
4. **Transferências Neutras**: Transferências entre contas próprias não geram receita nem despesa e mantêm o saldo consolidado inalterado.
5. **Saldos Iniciais**: Saldos iniciais têm contrapartida em `EQUITY_OPENING` e não entram como receita.
6. **Cartões e Faturas**:
   - Parcelamentos distribuem centavos residuais na 1ª parcela por padrão (`R$ 100,00 / 3 = R$ 33,34 + R$ 33,33 + R$ 33,33`).
   - Política padrão `full_on_purchase`: passivo integral reconhecido no ledger na data da compra; parcelas futuras não são somadas novamente ao limite utilizado.
   - Pagamentos de fatura reduzem `LIABILITY_CARD` e `ASSET_LIQUID` sem gerar nova despesa de consumo; pagamentos parciais preservam o saldo restante sem inventar juros.
7. **Estornos e Reembolsos**: Reduzem despesa/passivo com vínculo ao evento original, sem inflar receita recorrente.
8. **Orçamentos e Provisões Sazonais (Ciclo B)**:
   - Propostas adaptativas e sugestões de rebalanceamento nunca são aplicadas automaticamente.
   - Provisões sazonais não são confundidas com despesas efetivamente pagas.
   - SafeToSpend V2 (`sts-v2.0.0`) é limitado simultaneamente pela folga de caixa e pela folga orçamentária aprovada: `max(0, min(folga_caixa, folga_orcamento))`.
9. **Dívidas, Metas, Patrimônio e Fechamento (Ciclo B)**:
   - Principal amortizado de dívida entra em `LIABILITY_DEBT` sem ser confundido com despesa de consumo; juros/encargos entram separadamente.
   - Não inventar taxas, descontos de quitação nem rendimentos futuros de investimentos em metas.
   - Reservas protegidas já vinculadas a contas não são duplicadas no patrimônio líquido; avaliações estimadas de bens não representam liquidez disponível.
   - Simulações "E se?" são isoladas e imutáveis frente ao ledger real.
   - Fechamento mensal nunca é marcado como `is_reconciled = true` quando `reconciliation_diff_cents <> 0`.
10. **Importação CSV**: Idempotência por hash SHA-256 do arquivo e chave por linha; registros ambíguos nunca são importados automaticamente.
