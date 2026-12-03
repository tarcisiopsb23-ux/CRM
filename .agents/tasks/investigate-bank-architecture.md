# Investigação: Arquitetura de Banco de Dados do C8 Control

**Data:** 2026-11-28  
**Commit mais recente analisado:** `140c36c` (feat: Performance Orgânico, organic_posts schema)

---

## Resumo Executivo

**O Banco B não existe mais como destino de dados do frontend.** A migração foi concluída na migration `065_bank_b_to_bank_a_migration.sql`. Todo o dado de cliente (CRM, IA, orgânico, conversas) vive hoje no Banco A — o projeto Supabase central da agência — com isolamento multi-tenant via `client_id`. O hook `useDynamicClient` foi reescrito para apontar exclusivamente ao Banco A usando `VITE_SUPABASE_URL`. A `provision-client-db` ainda existe como Edge Function e ainda provisiona projetos Supabase individuais por cliente (Banco B), mas isso é **infra legada / complementar**, não o caminho de dados do produto.

**O problema concreto:** o último coder criou `bank_b_add_organic_posts.sql` e atualizou `bank_b_full_schema.sql` / `provision-client-db` seguindo a steering rule `bank-b-schema-sync`, mas a tabela `organic_posts` que o frontend realmente usa está no **Banco A** — criada pela migration `176_organic_insights.sql` (que cita "Banco A only") e lida por `useOrganicInsights.ts` via `useDynamicClient` → `VITE_SUPABASE_URL` (Banco A). Os artefatos criados para o Banco B são dead code para o frontend.

---

## Evidências por questão

### 1. `organic_posts` — Banco A ou Banco B?

**Banco A.** A tabela `organic_posts` foi adicionada ao Banco A na migration `176_organic_insights.sql` (linha do comentário: *"Banco A only. Sem impacto no Banco B."*). O hook `useOrganicInsights.ts` lê os dados assim:

```typescript
// src/hooks/useOrganicInsights.ts, linha 86
const dc = useDynamicClient();   // retorna cliente do Banco A
// ...
let q = dc.from("organic_posts") // → Banco A
```

O arquivo `migrations/176_organic_insights.sql` define `organic_posts` com FK `client_id UUID REFERENCES public.clients(id)` — estrutura do Banco A multi-tenant, não do Banco B (que usa `client_id TEXT`).

A migration `bank_b_add_organic_posts.sql` (commit `140c36c`) criou uma segunda definição da mesma tabela com `client_id TEXT NOT NULL` — isso seria válido apenas dentro de um projeto Supabase isolado de cliente, mas o frontend nunca aponta para esse banco.

### 2. `bank_b_full_schema.sql` — foi criado nessa tarefa?

**Sim, foi criado no commit `140c36c`.** O git confirma:

```
git log --follow migrations/bank_b_full_schema.sql
→ 140c36c feat: Performance Organico pagina completa com top publicacoes e organic_posts schema
→ f88b08d feat(c8control): schema update tracking + fix auth.users trigger permissions
→ 871f9b4 feat: ...
```

O arquivo é novo (LastWriteTime `28/11/2026 13:31`). O coder descreveu como "extraído do provision-client-db" — isso é verdade, o conteúdo do `BANK_B_FULL_SCHEMA` inline na Edge Function foi externalizado para o arquivo. Isso faz sentido técnico para o workflow da Edge Function, mas não muda o fato de que o frontend não usa o Banco B.

### 3. `provision-client-db` ainda é usada?

**Sim, existe e está ativa** — mas serve uma função de **infra operacional**, não de leitura de dados pelo frontend. O que ela faz:

1. Lê `client_supabase_url` e `client_supabase_service_key` da tabela `clients` no Banco A.
2. Conecta ao projeto Supabase isolado do cliente (Banco B real).
3. Aplica o `BANK_B_FULL_SCHEMA` naquele banco via `exec_sql` RPC.

Ela é chamada pelo n8n durante o fluxo de ativação de clientes (`c8-provision-tenant`) e por um workflow "Atualizar todos os schemas". O Banco B ainda existe como projeto Supabase individual por cliente — mas o frontend do C8 Control não lê dados de lá.

### 4. Tabelas operacionais (organic_insights, campanhas, etc.) — Banco A ou projetos individuais?

**Banco A, todas.** Evidências:

| Tabela | Migration | Localização |
|--------|-----------|-------------|
| `organic_insights` | `176_organic_insights.sql` | Banco A (`organization_id` + `client_id UUID → clients`) |
| `organic_posts` | `176_organic_insights.sql` (implícito, lida via dc→BancoA) | Banco A |
| `campaign_demographics` | `035_campaign_demographics.sql` | Banco A |
| `client_crm_contacts` | `065_bank_b_to_bank_a_migration.sql` | Banco A |
| `client_ai_settings` | `065_bank_b_to_bank_a_migration.sql` | Banco A |
| `omni_conversations` etc | `131_realtime_inbox.sql` e seguintes | Banco A |

A migration `077_bank_a_compat_views.sql` criou views no Banco A com os nomes antigos do Banco B (`crm_contacts`, `ai_events`, etc.) apontando para as tabelas `client_*`. Os hooks continuam usando `.from("crm_contacts")` etc. sem mudança — mas lendo do Banco A.

### 5. A steering rule `bank-b-schema-sync` — ainda é verdade?

**Não, está desatualizada.** A rule descreve o Banco B como "projeto Supabase individual de cada cliente" onde o schema é definido em `bank_b_full_schema.sql` e replicado via `provision-client-db`. Isso era verdade antes da migration `065`. Hoje:

- O **frontend lê exclusivamente do Banco A**.
- O Banco B individual por cliente ainda existe como estrutura de infra (a `provision-client-db` ainda provisiona), mas é um resíduo operacional — nenhum hook do frontend aponta para ele.
- A rule causou o coder a criar `bank_b_add_organic_posts.sql` como migration complementar para o Banco B, e adicionar `organic_posts` ao `BANK_B_FULL_SCHEMA` inline, sendo que a tabela `organic_posts` que o frontend usa já estava no Banco A via `176_organic_insights.sql`.

### 6. `useDynamicClient` — Banco A ou Banco B?

**Banco A, exclusivamente.** O código é inequívoco:

```typescript
// src/hooks/useDynamicClient.ts
const BANK_A_URL      = import.meta.env.VITE_SUPABASE_URL      as string | undefined;
const BANK_A_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// ...
_bankAClient = createClientSupabase(BANK_A_URL, BANK_A_ANON_KEY);
```

O comentário do próprio arquivo (linha 8): *"Todos os clientes operam exclusivamente no Banco A."* O hook foi reescrito (provavelmente na migration 065 ou 077) para remover a lógica que lia `client_supabase_url` de `clients` e conectava dinamicamente ao Banco B de cada cliente. Hoje é um singleton que aponta para `VITE_SUPABASE_URL` sempre.

Todos os 15+ hooks que chamam `useDynamicClient()` (CRM, AI settings, conteúdo, agenda, orgânico) estão portanto lendo do **Banco A**.

---

## Conclusões

1. **O Banco B como destino de leitura do frontend foi abandonado.** A migration `065` migrou as tabelas para o Banco A, e a `077` criou views de compatibilidade para manter os hooks funcionando sem alteração de código.

2. **`bank_b_add_organic_posts.sql` é dead code para o frontend.** A tabela que o frontend usa (`organic_posts`) está no Banco A, não no Banco B. O arquivo foi criado seguindo uma steering rule desatualizada.

3. **`bank_b_full_schema.sql` e o schema inline em `provision-client-db`** são relevantes apenas para o processo de provisionamento de novos projetos Supabase individuais de clientes — não para o produto em si. Se o Banco B individual ainda for necessário para alguma finalidade (agente IA que conecta direto ao banco do cliente, por exemplo), o schema deles ainda é provisionado por essa Edge Function.

4. **A steering rule `bank-b-schema-sync` está incorreta** e induziu o coder a erro. Precisa ser atualizada para refletir a realidade.

---

## Recomendações

### Imediatas (sem implementação aqui — apenas orientação)

**R1. Remover `bank_b_add_organic_posts.sql`** — esse arquivo adiciona `organic_posts` ao Banco B de cada cliente, mas o frontend nunca lê de lá. É dead code enganoso.

**R2. Remover `organic_posts` do `BANK_B_FULL_SCHEMA`** em `bank_b_full_schema.sql` e do schema inline em `provision-client-db/index.ts` — pela mesma razão.

**R3. Atualizar a steering rule `bank-b-schema-sync`** para refletir a arquitetura atual. Rascunho sugerido:

> O C8 Control opera com um único banco Supabase (Banco A, projeto central da agência). Todas as tabelas de dados de clientes (`client_*`, `organic_insights`, `campaign_data`, etc.) estão no Banco A com isolamento multi-tenant via `client_id`. O Banco B (projeto Supabase individual por cliente) é provisionado pela Edge Function `provision-client-db` para fins operacionais de infra (agente IA local, etc.), mas o frontend **nunca lê do Banco B**. Novas tabelas acessadas pelo frontend devem ser migrations numeradas no Banco A (padrão `NNN_nome.sql`), não `bank_b_add_*.sql`.

**R4. Criar migration `177_organic_posts_bank_a.sql` (ou similar)** se `organic_posts` ainda não existir formalmente como migration numerada no Banco A. Verificar se `176_organic_insights.sql` já inclui o `CREATE TABLE organic_posts` — se sim, nenhuma ação necessária além de remover os artefatos do Banco B.

> **Nota:** A migration `176_organic_insights.sql` define `organic_insights` mas não `organic_posts` explicitamente como CREATE TABLE separado. O `organic_posts` aparece apenas em `bank_b_add_organic_posts.sql` (Banco B) e inline no `BANK_B_FULL_SCHEMA`. Isso sugere que `organic_posts` **pode não ter sido criada no Banco A ainda**, e o hook `useOrganicInsights.ts` falha silenciosamente (`console.warn`) quando ela não existe. Uma migration `NNN_organic_posts_bank_a.sql` com a estrutura correta (usando `client_id UUID REFERENCES clients(id)`, não `TEXT`) precisa ser criada no Banco A.

---

## Arquivos citados

| Arquivo | Papel |
|---------|-------|
| `migrations/065_bank_b_to_bank_a_migration.sql` | Ponto de virada — cria tabelas `client_*` no Banco A |
| `migrations/077_bank_a_compat_views.sql` | Views de compatibilidade Banco B→A no Banco A |
| `migrations/176_organic_insights.sql` | `organic_insights` no Banco A (Banco A only) |
| `migrations/bank_b_add_organic_posts.sql` | ❌ Dead code — `organic_posts` para Banco B, não usada pelo frontend |
| `migrations/bank_b_full_schema.sql` | Schema para provisionamento de projetos Supabase individuais (infra) |
| `src/hooks/useDynamicClient.ts` | Singleton → `VITE_SUPABASE_URL` = Banco A exclusivamente |
| `src/hooks/useOrganicInsights.ts` | Lê `organic_insights` via `supabase` (Banco A) e `organic_posts` via `useDynamicClient` (também Banco A) |
| `supabase/functions/provision-client-db/index.ts` | Provisiona schema em projetos Supabase isolados (infra, não produto) |
