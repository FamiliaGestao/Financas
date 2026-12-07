# Arquitetura — VITA Finance

## Estratégia: Domain-Driven Modular Monolith

A aplicação separa estritamente:
1. **Domínio (`src/domain/`)**: Regras puras, tipos canônicos, invariantes e precisão monetária em `bigint`. Zero dependência de UI ou framework.
2. **Motores (`src/engines/`)**: Motores versionados, puros e determinísticos com contratos explícitos (`EngineResult<T>` contendo versão, natureza do dado, cobertura, premissas, limitações e `traceId`).
3. **Segurança (`src/security/`)**: Matriz de papéis familiares, isolamento de visibilidade (`shared` vs `private`), guarda de consentimento de IA e criação de clientes Supabase por requisição.
4. **Persistência (`src/repositories/`)**:
   - `supabase-repository.ts`: integração com tabelas e RPCs transacionais (`vita_post_journal_entry`, `vita_reverse_journal_entry`, `vita_allocate_reserve_to_goal`).
   - `local-store.ts`: armazenamento local em JSON (`.vita-data/household.json`, fora do controle de versão) para execução e homologação local autônoma sem custos externos.
5. **Serviços & API (`src/services/`, `src/app/api/`)**: Validação Zod, idempotência e coordenação entre motores e repositórios.
6. **Interface (`src/app/`, `src/components/`, `src/features/`)**: Server Components para renderização inicial rápida e Client Components apenas onde há interatividade.
