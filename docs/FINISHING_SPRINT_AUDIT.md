# Sprint de acabamento — revisão inicial
Baseline: 9fb9c0c68a34efe7ba1b9a3aeac5fc314e5ea61f (main). CI da baseline: https://github.com/FamiliaGestao/Financas/actions/runs/47960072919 (success). A CI da branch inclui Playwright com persistência local descartável.
## Performance
- loadRemoteDataset fazia 48 consultas PostgREST paralelas por leitura, além da sessão, identificação do domicílio e eventual inicialização. O lote proposto é 1 RPC SQL invoker para a leitura, mantendo RLS, a ordem existente, escopo do perfil e precisão BIGINT como texto. Não é cache global e não ignora falhas de autorização.
- A sétima migração foi validada em transação com rollback no PostgreSQL hospedado e aplicada em produção pelo Supabase MCP, que registrou a versão 20261208014329. O arquivo local foi alinhado ao histórico remoto. A latência autenticada ainda precisa ser medida antes/depois. Fallback legado somente para função indisponível. Não houve benchmark de navegação autenticada nesta revisão.
- O limite de linhas do PostgREST pode truncar as leituras legadas; a agregação SQL evita o limite por tabela na leitura agrupada. O crescimento do payload exige futura projeção por domínio/paginação, sem excluir histórico necessário aos cálculos.
- Supabase Performance Advisor reportou 130 FKs sem índice de cobertura. Não são evidência de lentidão específica; não criar índices indiscriminadamente. Investigar planos de execução e volume antes de aplicar.
## Branding
Símbolo SF vetorial inspirado no S curvo/geométrico da marca Stravix Unique, com transição azul/ciano/verde de crescimento, aplicado no shell desktop/mobile, login e ícones PWA. Mantém nome Stravix Finance já existente. Não altera a marca Stravix Unique.
## Auditoria funcional (estática, não homologação)
O repositório contém os 14 motores planejados, 12 páginas protegidas e login, APIs e testes de domínio, integração, SQL e E2E. A existência de código não comprova comportamento em produção.
| Domínio | Evidência no código | Estado |
|---|---|---|
| FCE + SafeToSpend | src/engines/fce, safe-to-spend, financial-service e APIs | Implementado; reteste autenticado necessário |
| BIE/CFFE/DME | src/engines/bie,cffe,dme, planejamento | Implementado; reteste matemático e persistência necessário |
| GPE/CLE/RFPE/WEE | src/engines/gpe,cle,rfpe,wee, objetivos/planejamento | Implementado; reteste necessário |
| FIE/SIE/FHE/RE/FAE | src/engines/fie,sie,fhe,re,fae, inteligência | Implementado; precisão longitudinal não comprovada |
| FAIC | src/engines/copilot | Determinístico; IA externa não homologada |
| CSV/XLSX/OFX, relatórios, notificações, backup | APIs e serviços existentes | Implementação reportada; testes remotos pendentes |
| Autenticação, convites, RLS | APIs, migrações e testes SQL | Testes anteriores registrados; fluxo real de email e dois usuários pendentes |
| PWA / mobile | manifest, ícones e shell | Instalação em dispositivo real pendente |
## Gate
Executar CI e E2E exclusivamente em ambiente descartável, sem reset de dados reais. A suíte all-tabs-validation.spec.ts usa reset_empty e load_demo e não deve apontar para produção. Conferir isolamento, comparação do snapshot legado/lote, BIGINT, mais de 1000 registros, revogação, concorrência e tempos de navegação p50/p95. Não publicar sem autorização e aprovação dos gates. O repositório está público; revisar exposição e visibilidade com o titular.
