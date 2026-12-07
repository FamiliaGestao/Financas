# Regras Financeiras Invioláveis — VITA Finance

1. **Centavos Inteiros**: Todos os valores são armazenados e calculados em centavos inteiros (`bigint` / `BIGINT`).
2. **Partidas Dobradas**: Todo lançamento efetivado tem ao menos 2 contrapartidas e soma igual a zero centavo.
3. **Imutabilidade**: Lançamentos efetivados nunca são editados ou apagados; correções geram lançamento de reversão referenciando o evento original com motivo e auditoria.
4. **Transferências Neutras**: Transferências entre contas próprias não geram receita nem despesa e mantêm o saldo consolidado inalterado.
5. **Saldos Iniciais**: Saldos iniciais têm contrapartida em `EQUITY_OPENING` e não entram como receita.
6. **Cartões e Faturas**:
   - Parcelamentos distribuem centavos residuais na 1ª parcela por padrão (`R$ 100,00 / 3 = R$ 33,34 + R$ 33,33 + R$ 33,33`).
   - Política padrão `full_on_purchase`: passivo integral reconhecido no ledger na data da compra; parcelas futuras não são somadas novamente ao limite utilizado.
   - Pagamentos de fatura reduzem `LIABILITY_CARD` e `ASSET_LIQUID` sem gerar nova despesa de consumo.
   - Pagamento parcial mantém o saldo remanescente sem inventar juros nem migrar automaticamente para a próxima fatura.
7. **Estornos e Reembolsos**: Reduzem despesa/passivo com vínculo ao evento original, sem inflar receita recorrente.
8. **Reservas e Metas**: Aportes e resgates em reservas próprias não são consumo nem receita; reservas protegidas nunca são alocadas acima do saldo disponível livre.
9. **As Três Visões Financeiras**:
   - `V1 Consumo`: despesas realizadas + compras no cartão pelo valor integral na data da compra, deduzidos estornos.
   - `V2 Compromissos`: obrigações do mês + parcelas de cartão devidas no mês (sem duplicar compra integral com parcelas).
   - `V3 Caixa Realizado`: entradas e saídas efetivamente liquidadas nas contas líquidas.
10. **SafeToSpend**:
    - Soma real das contas líquidas (sem zerar contas negativas).
    - No mesmo dia, saídas são ordenadas antes de entradas previstas.
    - Expõe explicitamente risco de déficit intramês (`cashDeficitRiskCents`, `firstRiskDate`) mesmo quando o saldo mensal consolidado é positivo.
