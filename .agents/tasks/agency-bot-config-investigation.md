# Agency Bot Config Investigation — Maestr.IA

**Data:** Investigação das tabelas e RPCs existentes para configuração do bot do lado AGÊNCIA  
**Objetivo:** Entender o que existe para configurar o Maestr.IA (agência atendendo seus próprios canais Instagram/Facebook/WhatsApp)

---

## Resumo Executivo

**As tabelas necessárias para configurar o bot da agência NÃO EXISTEM ainda nas migrations.**

O frontend (`useMaestriaAgentConfig.ts`, `useMaestriaKnowledge.ts`, `BotConfigPage.tsx`) já foi implementado e referencia quatro tabelas que ainda não têm migrations:

| Tabela esperada (frontend) | Migration correspondente | Status |
|---|---|---|
| `agency_bot_configs` | — | **AUSENTE** |
| `agency_channel_configs` | — | **AUSENTE** |
| `agency_knowledge_faqs` | — | **AUSENTE** |
| `agency_knowledge_policies` | — | **AUSENTE** |

Toda a infra atual de bot (`agent_configs`, `agent_channel_configs`, `client_knowledge_faqs`, etc.) exige `client_id NOT NULL`, tornando-a inaplicável para a agência.

---

## Evidências Detalhadas

### 1. `agent_configs` suporta configuração sem `client_id`?

**Não.** A coluna é declarada `NOT NULL`:

```sql
-- 106_agent_configs_knowledge_base.sql, linha 22
client_id  UUID  NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
```

Há também um `UNIQUE (client_id)` — uma linha por cliente. Isso impossibilita o uso para a agência (que não tem `client_id`).

A migration 145 (`consolidate_agent_configs`) e a 154 (`agent_channel_configs`) mantêm a mesma constraint `client_id NOT NULL`.

### 2. Existe tabela/RPC específica para configuração do bot da agência?

**Parcialmente.** A tabela `omni_distribution_rules` (criada em `104_omnichannel_agency.sql`, expandida em `138_omni_agent_sessions_rpc.sql`) contém campos de configuração de bot para a agência:

```sql
-- 138_omni_agent_sessions_rpc.sql
ALTER TABLE public.omni_distribution_rules
  ADD COLUMN IF NOT EXISTS whatsapp_bot_active        BOOLEAN  DEFAULT true,
  ADD COLUMN IF NOT EXISTS instagram_bot_active       BOOLEAN  DEFAULT true,
  ADD COLUMN IF NOT EXISTS facebook_bot_active        BOOLEAN  DEFAULT true,
  ADD COLUMN IF NOT EXISTS fallback_assign_after_mins INTEGER  DEFAULT 2,
  ADD COLUMN IF NOT EXISTS queue_message              TEXT,
  ADD COLUMN IF NOT EXISTS outside_hours_message      TEXT,
  ADD COLUMN IF NOT EXISTS handoff_keywords           TEXT[]   DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS human_hours_start          TIME,
  ADD COLUMN IF NOT EXISTS human_hours_end            TIME,
  ADD COLUMN IF NOT EXISTS human_days                 TEXT[]   DEFAULT '{"mon","tue","wed","thu","fri"}';
```

**Porém**, `omni_distribution_rules` cobre apenas configuração de distribuição/disponibilidade. Ela **não tem**:
- Identidade do agente (`agent_name`, `agent_role`, `agent_description`)
- Personalidade (`tone`, `formality`, `use_emojis`, `response_length`)
- Objetivo e instruções customizadas
- Overrides por canal

### 3. A tabela de knowledge base tem `client_id` obrigatório?

**Sim.** Todas as tabelas de knowledge base definidas em `106_agent_configs_knowledge_base.sql` têm `client_id NOT NULL`:

```sql
-- client_knowledge_faqs — client_id NOT NULL
-- client_knowledge_policies — client_id NOT NULL
-- client_knowledge_services — client_id NOT NULL
-- client_knowledge_schedules — client_id NOT NULL (com UNIQUE client_id, day_of_week)
```

Nenhuma aceita `organization_id` sem `client_id`.

### 4. `chatbot_flows` existe?

**Não.** Não há nenhuma migration com `chatbot_flows` em todo o diretório `migrations/`. A página `FlowBuilderPage.tsx` referencia um sistema que ainda não foi criado.

### 5. `whatsapp_templates` tem `client_id` obrigatório?

**Não — esta é a exceção.** A tabela `whatsapp_templates` (criada em `114_whatsapp_templates_and_reminders.sql`) usa `organization_id NOT NULL` **sem** `client_id`:

```sql
CREATE TABLE IF NOT EXISTS public.whatsapp_templates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  -- SEM client_id — nível organização
  waba_id           TEXT NOT NULL,
  ...
);
```

A tabela `client_message_templates` (em `106_agent_configs_knowledge_base.sql`) é diferente e sim tem `client_id NOT NULL`. `whatsapp_templates` é a tabela da agência e já funciona por `organization_id`.

### 6. RPCs existentes que podem ser usadas para a agência

| RPC | Para quê serve | Funciona para agência? |
|---|---|---|
| `get_or_create_agency_conversation` | Busca/cria conversa na agência | ✅ Sim — usa `organization_id` |
| `upsert_omni_contact_identity` | Registra contato da agência | ✅ Sim — usa `organization_id` |
| `get_next_available_omni_agent` | Próximo atendente disponível | ✅ Sim |
| `set_omni_agent_status` | Status do atendente | ✅ Sim |
| `resolve_conversation` (p_source='agency') | Encerra conversa da agência | ✅ Sim |
| `get_agent_status_by_channel` | Status do bot por canal | ⚠️ Parcial — quando `client_id IS NULL` faz `LEFT JOIN agent_configs WHERE client_id = NULL`, retorna defaults |
| `get_agent_full_context` | Contexto completo do bot | ❌ Não — exige `client_id` como parâmetro |
| `get_agent_behavior` | Comportamento do bot | ❌ Não — lê de `agent_configs WHERE client_id = p_client_id` |

### 7. O frontend já está implementado, mas sem backend

Os arquivos abaixo existem no projeto e já chamam as tabelas ausentes:

- `src/hooks/useMaestriaAgentConfig.ts` — lê/grava `agency_bot_configs` e `agency_channel_configs`
- `src/hooks/useMaestriaKnowledge.ts` — lê/grava `agency_knowledge_faqs` e `agency_knowledge_policies`
- `src/pages/maestria/BotConfigPage.tsx` — UI de configuração do agente
- `src/pages/maestria/KnowledgeBasePage.tsx` — UI da base de conhecimento
- `src/pages/maestria/FlowBuilderPage.tsx` — UI do flow builder (tabela backend inexistente)
- `src/pages/maestria/WhatsAppTemplatesPage.tsx` — usa `whatsapp_templates` (OK, já existe)
- `src/pages/maestria/QuickRepliesPage.tsx` — não investigado (possível tabela ausente)

---

## Schema Recomendado para Criação

Com base nas tabelas existentes para clientes (`agent_configs`, `agent_channel_configs`, `client_knowledge_faqs`, `client_knowledge_policies`) e no que o frontend já espera, a estrutura a criar é:

### `agency_bot_configs` (espelho de `agent_configs` sem `client_id`)

```sql
CREATE TABLE IF NOT EXISTS public.agency_bot_configs (
  id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id             UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  UNIQUE (organization_id),

  -- Toggle global
  is_active                   BOOLEAN     NOT NULL DEFAULT true,

  -- Identidade
  agent_name                  TEXT        NOT NULL DEFAULT 'Assistente',
  agent_role                  TEXT        NOT NULL DEFAULT 'Atendimento',
  agent_description           TEXT,

  -- Personalidade
  tone                        TEXT        NOT NULL DEFAULT 'amigavel'
                              CHECK (tone IN ('amigavel','profissional','descontraido','tecnico')),
  formality                   INTEGER     NOT NULL DEFAULT 3 CHECK (formality BETWEEN 1 AND 5),
  use_emojis                  BOOLEAN     NOT NULL DEFAULT false,
  response_length             TEXT        NOT NULL DEFAULT 'medio'
                              CHECK (response_length IN ('curto','medio','longo')),

  -- Objetivo e instruções
  objective                   TEXT        DEFAULT 'atendimento',
  instructions                TEXT,

  -- Behaviors
  behavior_use_knowledge      BOOLEAN     NOT NULL DEFAULT true,
  behavior_collect_data       BOOLEAN     NOT NULL DEFAULT true,
  behavior_handoff            BOOLEAN     NOT NULL DEFAULT true,

  -- Handoff
  handoff_keywords            TEXT[]      DEFAULT '{}',
  handoff_after_mins          INTEGER     DEFAULT NULL,

  -- Configuração de atendimento (da omni_distribution_rules)
  auto_assign                 BOOLEAN     NOT NULL DEFAULT false,
  fallback_assign_after_mins  INTEGER     DEFAULT 2,
  queue_message               TEXT,
  outside_hours_message       TEXT,
  human_hours_start           TIME,
  human_hours_end             TIME,
  human_days                  TEXT[]      DEFAULT ARRAY['seg','ter','qua','qui','sex'],

  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### `agency_channel_configs` (espelho de `agent_channel_configs` sem `client_id`)

```sql
CREATE TABLE IF NOT EXISTS public.agency_channel_configs (
  id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id             UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_type                TEXT        NOT NULL
                              CHECK (channel_type IN (
                                'whatsapp', 'instagram_dm', 'instagram_comment',
                                'facebook_dm', 'facebook_comment'
                              )),
  UNIQUE (organization_id, channel_type),

  is_enabled                  BOOLEAN     NOT NULL DEFAULT true,

  -- Identidade (override por canal)
  agent_name                  TEXT,
  agent_role                  TEXT,
  agent_description           TEXT,

  -- Personalidade (override por canal)
  tone                        TEXT        CHECK (tone IN ('amigavel','profissional','descontraido','tecnico')),
  formality                   INTEGER     CHECK (formality BETWEEN 1 AND 5),
  use_emojis                  BOOLEAN,
  response_length             TEXT        CHECK (response_length IN ('curto','medio','longo')),

  objective                   TEXT,
  instructions                TEXT,

  -- Behaviors
  behavior_use_knowledge      BOOLEAN,
  behavior_collect_data       BOOLEAN,
  behavior_handoff            BOOLEAN,

  -- Handoff
  handoff_keywords            TEXT[]      DEFAULT '{}',
  handoff_after_mins          INTEGER,

  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### `agency_knowledge_faqs` e `agency_knowledge_policies`

Espelhos de `client_knowledge_faqs` e `client_knowledge_policies` sem `client_id`:

```sql
-- agency_knowledge_faqs
CREATE TABLE IF NOT EXISTS public.agency_knowledge_faqs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  question        TEXT NOT NULL,
  answer          TEXT NOT NULL,
  keywords        TEXT[] DEFAULT '{}',
  category        TEXT,
  priority        INTEGER NOT NULL DEFAULT 0,
  active          BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- agency_knowledge_policies
CREATE TABLE IF NOT EXISTS public.agency_knowledge_policies (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  content         TEXT NOT NULL,
  policy_type     TEXT DEFAULT 'geral',
  active          BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### RPCs necessárias para o n8n

Análogo ao `get_agent_full_context` para clientes, é preciso criar:

```
get_agency_agent_full_context(p_organization_id UUID, p_channel TEXT)
```

Que leia:
1. `agency_channel_configs` para config do canal (com fallback em `agency_bot_configs`)
2. `agency_knowledge_faqs` e `agency_knowledge_policies` para tools
3. `organization_id` para montar system prompt

E para o nó de status inicial (análogo ao `get_agent_status_by_channel`), o `get_agent_status_by_channel` existente já faz `LEFT JOIN clients` e retorna `v_client_id = NULL` para canais da agência. Porém, ao consultar `agent_configs WHERE client_id = NULL`, retorna apenas os defaults. É necessário que a RPC consulte `agency_bot_configs` quando `v_client_id IS NULL`.

---

## Conclusões e Recomendações

### O que falta criar (por ordem de dependência)

1. **Migration `157_agency_bot_configs.sql`** — criar:
   - `agency_bot_configs` (config base por organização)
   - `agency_channel_configs` (override por canal por organização)
   - RLS com `organization_id = get_user_organization_id()`
   - Trigger `updated_at`

2. **Migration `158_agency_knowledge_base.sql`** — criar:
   - `agency_knowledge_faqs`
   - `agency_knowledge_policies`
   - RLS com `organization_id = get_user_organization_id()`

3. **Migration `159_agency_agent_rpcs.sql`** — criar:
   - `get_agency_agent_full_context(p_organization_id UUID, p_channel TEXT)` — retorno análogo ao `get_agent_full_context`
   - Atualizar `get_agent_status_by_channel` para consultar `agency_bot_configs` quando `v_client_id IS NULL`

4. **Migration para `chatbot_flows`** (se `FlowBuilderPage.tsx` for implementado) — a tabela ainda não existe.

### O que já funciona para a agência

- Conversas (`omni_conversations`) — OK
- Contatos (`omni_contacts`, `omni_contact_identities`) — OK  
- Templates WhatsApp (`whatsapp_templates`) — OK, usa `organization_id`
- Distribuição/atendentes (`omni_agents`, `omni_distribution_rules`) — OK
- Resolução de conversa (`resolve_conversation` com `p_source='agency'`) — OK

### Risco imediato

O frontend Maestr.IA (`BotConfigPage.tsx`, `KnowledgeBasePage.tsx`) já está em produção chamando as tabelas ausentes. Toda operação de leitura ou escrita nessas páginas retorna erro 404/42P01 do Supabase até as migrations serem criadas.
