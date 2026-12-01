---
inclusion: always
---

# Regra: Arquitetura de banco do C8 Control

## Arquitetura atual

O C8 Control usa **um único banco de dados** — o Banco A, que é o projeto Supabase central (`VITE_SUPABASE_URL`). Não existe mais Banco B. Desde a migration `065`, todos os dados do frontend são lidos e gravados exclusivamente no Banco A via `useDynamicClient`.

A Edge Function `provision-client-db` e o arquivo `bank_b_full_schema.sql` são legados e **não devem ser modificados** nem usados como referência para novas tabelas.

## Regras obrigatórias

1. **Toda nova tabela, coluna, índice, constraint, função, trigger ou view** deve ser criada no Banco A via migration numerada sequencialmente em `migrations/`.

2. **Nomenclatura das migrations:** seguir o padrão já existente no projeto (ex: `migrations/177_add_organic_posts.sql`). Verificar o número mais alto existente em `migrations/` e incrementar.

3. **Idempotência**: todas as instruções devem usar `IF NOT EXISTS`, `IF EXISTS`, `ON CONFLICT DO NOTHING`, `OR REPLACE` ou `DO $$ ... IF EXISTS ... END $$`.

4. **Nunca criar** arquivos `bank_b_add_*.sql` nem modificar `bank_b_full_schema.sql` ou o schema inline em `provision-client-db/index.ts` para novas funcionalidades.

## Checklist ao alterar o banco

- [ ] Migration numerada criada em `migrations/<número>_<descricao>.sql`
- [ ] Instruções idempotentes (`IF NOT EXISTS` etc.)
- [ ] Hook/query do frontend aponta para o Banco A (`useDynamicClient` / `VITE_SUPABASE_URL`)
