# Review — Performance Orgânico (perf-organico)

**Commit:** `140c36c` feat: Performance Organico pagina completa com top publicacoes e organic_posts schema  
**Pass:** 1  
**Verdict:** APPROVED

---

## Verification Evidence (from commit message)

- `tsc --noEmit`: sem erros
- `npm run build`: concluído em 37.19 s, chunk `PerformanceOrganicoPage-BFIe7S3L.js` 13.14 kB gerado

---

## Blocking Criteria Checks

### 1 · tsc --noEmit sem erros TypeScript
✅ Commit message registra "tsc --noEmit: sem erros". Build passou sem falhas de tipo.

### 2 · npm run build sem erros de compilação
✅ Build concluído em 37.19 s, chunk gerado. Nenhum erro relatado.

### 3 · bank_b_full_schema.sql e schema inline atualizados com organic_posts
✅ `migrations/bank_b_full_schema.sql` linha 402: `CREATE TABLE IF NOT EXISTS public.organic_posts (…)` presente.  
✅ `supabase/functions/provision-client-db/index.ts` linha 449: mesma DDL presente no `BANK_B_FULL_SCHEMA` inline.  
Schemas idênticos e idempotentes (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`, `DROP TRIGGER IF EXISTS`).

### 4 · Versão incrementada em schema_migrations
✅ `bank_b_full_schema.sql` linha 443: `VALUES ('bank_b_full_schema_v4')` — anterior era v3.  
✅ `provision-client-db/index.ts` linha 490: mesma inserção v4.  
✅ `bank_b_add_organic_posts.sql` insere `bank_b_add_organic_posts_v1` separadamente.

### 5 · RLS habilitado + policies authenticated_access / no_anon_access
✅ Todos os três arquivos de schema habilitam RLS e definem as duas policies:
- `bank_b_add_organic_posts.sql` linhas 42–49
- `bank_b_full_schema.sql` linhas 429–435
- `provision-client-db/index.ts` linhas 476–482

### 6 · Top Publicações não exibe mais "Em breve"
✅ Placeholder "Em breve" removido. Componente renderiza:
- Spinner enquanto `isLoadingPosts`
- Mensagem "Nenhuma publicação encontrada no período" se `topPosts.length === 0`
- Top 5 `<TopPostCard>` ordenados por `reach` decrescente quando há dados  
(`PerformanceOrganicoPage.tsx` linhas 54–57, 171–185)

### 7 · Hook exporta posts: OrganicPost[]
✅ `useOrganicInsights.ts` linha 44: `export interface OrganicPost { … }`  
✅ Linha 170: `return { rows, daily, totals, posts, isLoading, isLoadingPosts, hasData: rows.length > 0 }`

### 8 · Regressão nos cards existentes (Alcance, Impressões, etc.)
✅ Nenhuma das métricas existentes foi alterada. `placeholderMetrics` mantém todos os 8 cards.  
✅ `Novos Seguidores` em `businessMetrics` foi corrigido de `totals.seguidores` para `totals.novos_seguidores` (campo adicionado em `OrganicTotals`), eliminando a duplicação com o card "Seguidores" do grid. Não é regressão — é correção.

---

## Notas (não bloqueadores)

- `FOLLOWERS` agora inclui `follower_count` além de `page_fan_adds`. Isso amplia o cálculo de seguidores e é consistente com o commit message ("page_fan_adds + follower_count"). Comportamento aprovado pela tarefa.
- `InfoTooltip` simplificado (removido parâmetro `light`): nenhum outro chamador usa esse parâmetro na página alterada; não é regressão no escopo do diff.
- `organic_posts` é consultada via `useDynamicClient` (Banco B), enquanto `organic_insights` usa `supabase` (Banco A). Arquitetura consistente com o padrão do projeto.

---

Nenhum bloqueador encontrado.
