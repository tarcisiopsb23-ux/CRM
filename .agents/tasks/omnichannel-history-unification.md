# Investigação: Unificação do Histórico Omnichannel
> Relatório de impacto para renomear `whatsapp_conversations`/`whatsapp_messages` → `omni_conversations`/`omni_messages` e unificar histórico de contatos entre agência e C8 Control.

---

## 1. Lista completa de arquivos impactados pelo rename das tabelas whatsapp_*

### 1.1 Origem das tabelas

As tabelas `whatsapp_contacts`, `whatsapp_conversations` e `whatsapp_messages` foram criadas em:

- **`supabase/migrations/00001_maestr_ia_schema.sql`** — criação original
- **`supabase/migrations/00002_indexes_rls_realtime.sql`** — índices, RLS, publicação Realtime
- **`supabase/migrations/00015_whatsapp_n8n_integration.sql`** — coluna `lead_id` em `whatsapp_contacts`, coluna `external_id` e `media_type` em `whatsapp_messages`, RPC `process_incoming_whatsapp_message`

Estrutura original (pré-migrations 104+):

```sql
whatsapp_contacts (id, organization_id, phone, name, profile_pic_url, metadata, lead_id)
whatsapp_conversations (id, organization_id, contact_id→whatsapp_contacts, assigned_to→profiles, status conversation_status, last_message_at, metadata)
whatsapp_messages (id, organization_id, conversation_id→whatsapp_conversations, direction, content, media_url, media_type, status, external_id, metadata)
```

As migrations 104+ expandem essas tabelas com ALTER TABLE (não as recriam), portanto o rename precisa ocorrer **antes** de qualquer ALTER TABLE subsequente — ou as migrations precisam ser reescritas.

---

### 1.2 Migrations impactadas (pós-criação)

| Arquivo | Referência | Tipo |
|---|---|---|
| `migrations/104_omnichannel_agency.sql` | `ALTER TABLE whatsapp_conversations` (múltiplas colunas), `ALTER TABLE whatsapp_messages` (múltiplas colunas), índices `idx_wa_conv_*`, `idx_wa_msg_*`, RPC `get_conversation_summary`, RPC `assign_conversation`, FK em `omni_handoffs.conversation_id`, FK em `omni_timeline_events.conversation_id` | Extensa — é a migration de expansão principal |
| `migrations/107_multi_agents_c8control.sql` | linha 374: `FK omni_queue_entries.conversation_id → whatsapp_conversations(id)` | 1 referência |
| `migrations/138_omni_agent_sessions_rpc.sql` | comentário linha 160, trigger `trg_sync_omni_agent_load` criado em `whatsapp_conversations` (linhas 211–220) | 1 trigger + comentário |
| `supabase/migrations/00002_indexes_rls_realtime.sql` | Índices, RLS e publicação Realtime para as 3 tabelas | Múltiplos |
| `supabase/migrations/00015_whatsapp_n8n_integration.sql` | ALTER TABLE, índices, RPC `process_incoming_whatsapp_message` | Extensa |
| `supabase/migrations/00008_security_audit_registration.sql` | Trigger de auditoria `audit_whatsapp_conversations` | 1 trigger |

### 1.3 Edge Functions impactadas

| Função | Arquivo | Linhas | Detalhes |
|---|---|---|---|
| `meta-webhook-agency` | `supabase/functions/meta-webhook-agency/index.ts` | 275, 303, 312 | `.from("whatsapp_contacts")` (busca contato), `.from("whatsapp_conversations")` (busca conversa existente), `.from("whatsapp_messages").upsert(…)` |
| `send-message` | `supabase/functions/send-message/index.ts` | 305 | Ternário: `client_id ? "client_channel_messages" : "whatsapp_messages"` — só muda a string da tabela agência |

### 1.4 Hooks impactados

| Arquivo | Linha | Detalhes |
|---|---|---|
| `src/hooks/useDashboard.ts` | 64 | `.from("whatsapp_conversations")` com join `contact:whatsapp_contacts(phone, name)` |

> **Atenção**: `src/hooks/useDashboard.ts` é **idêntico** ao arquivo em `C8 Control/src/hooks/useDashboard.ts` (mesmo hash MD5). Uma única correção em CRM se aplica a ambos os projetos.

### 1.5 Páginas impactadas

| Arquivo | Projeto | Linha | Detalhes |
|---|---|---|---|
| `src/pages/AuditPage.tsx` | CRM + C8 Control (arquivo idêntico) | 147 | `whatsapp_conversations: "CRM"` — label de exibição no mapa de tabelas do audit log |

### 1.6 Tipos TypeScript (gerado)

| Arquivo | Linhas | Detalhes |
|---|---|---|
| `src/types/supabase.ts` | 3102–3295 | Tipos gerados para `whatsapp_contacts`, `whatsapp_conversations`, `whatsapp_messages` com todas as FK relationships |

> `src/types/supabase.ts` é **idêntico** em CRM e C8 Control (mesmo hash).

### 1.7 Workflows n8n

| Arquivo | Linhas | Detalhes |
|---|---|---|
| `docs/n8n_workflows/meta_inbound_agency.json` | 73, 113, 223, 242 | 3 chamadas `GET/POST /rest/v1/whatsapp_conversations`, 1 chamada `POST /rest/v1/whatsapp_messages` — acesso direto via API REST do Supabase |

### 1.8 Documentação (não impede funcionalidade, mas precisa atualizar)

Arquivos `.md` em `docs/` que referenciam os nomes antigos das tabelas (apenas documentação):
- `docs/AUDITORIA_TECNICA_MAESTRIA.md`
- `docs/FASE0_AUDITORIA_AUTOMACAO_MULTICANAL.md`
- `docs/N8N_INTEGRATION_DESIGN.md`
- `docs/WHATSAPP_N8N_INTEGRATION.md`

---

## 2. Análise de viabilidade da tabela unificada `omni_conversations`

### 2.1 Schema atual de `whatsapp_conversations` (agência, pós-migration 104)

```sql
id, organization_id, contact_id→whatsapp_contacts, assigned_to→profiles,
status conversation_status (enum legado: 'aberta', 'em_atendimento', etc.),
-- colunas adicionadas pela 104:
channel_type omni_channel_type, omni_status omni_conv_status,
priority omni_priority, sentiment omni_sentiment, lead_score INTEGER,
assigned_agent_id→profiles, assigned_team, is_vip, tags,
sla_limit_mins, sla_started_at, sla_breached,
bot_session_id, bot_context, handoff_summary, handoff_at, handoff_by→profiles,
external_account_id, meta_connection_id→meta_connections,
resolved_at, closed_at, close_probability, next_action,
last_message_at, metadata, created_at, updated_at
```

### 2.2 Schema atual de `client_channel_conversations` (C8 Control / Banco A)

```sql
id, client_id→clients, organization_id, channel_type, meta_connection_id→meta_connections,
external_account_id, contact_id→client_channel_contacts,
status TEXT (check inline), priority TEXT, sentiment TEXT, lead_score,
tags, is_vip, assigned_agent_id→client_crm_users (sem FK real), assigned_team,
bot_active BOOLEAN, bot_context, bot_session_id,
sla_limit_mins, sla_started_at, sla_breached,
handoff_summary, handoff_at,
last_message_at, resolved_at, closed_at,
created_at, updated_at
```

### 2.3 Diferenças que precisam ser resolvidas

| Dimensão | whatsapp_conversations (agência) | client_channel_conversations (C8 tenants) | Impacto na unificação |
|---|---|---|---|
| Discriminador | `organization_id` apenas | `client_id + organization_id` | Adicionar `client_id NULLABLE` na tabela unificada — `NULL` = agência |
| Contato | `contact_id → whatsapp_contacts` | `contact_id → client_channel_contacts` | Criar tabela unificada `omni_contacts` ou aceitar FK polimórfica |
| Agente atribuído | `assigned_agent_id → profiles` | `assigned_agent_id TEXT` (sem FK real para `client_crm_users`) | Manter como TEXT UUID sem FK, com validação em nível de aplicação |
| Status (enum vs. TEXT) | ENUM `omni_conv_status` | TEXT com CHECK constraint | Padronizar — usar TEXT com CHECK (mais flexível e compatível) |
| Status legado | Campo `status conversation_status` (enum antigo: 'aberta', 'em_atendimento') | Não existe campo legado | Campo `status` precisa ser deprecated/removido ou mantido para compatibilidade |
| `bot_active` | Não existe campo booleano separado — implícito no `omni_status` | Campo `bot_active BOOLEAN` explícito | Adicionar `bot_active` ou inferir do `status` |
| `handoff_by` | `handoff_by → profiles` existe | Não existe | Adicionar nullable |
| `close_probability` / `next_action` | Existe | Não existe | Adicionar nullable |

### 2.4 Viabilidade: VIÁVEL com `client_id NULLABLE`

Uma única tabela `omni_conversations` é tecnicamente viável:

```sql
CREATE TABLE public.omni_conversations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Discriminador de origem
  organization_id     UUID NOT NULL REFERENCES organizations(id),
  client_id           UUID REFERENCES clients(id) ON DELETE CASCADE,  -- NULL = agência
  -- ...campos comuns...
  CONSTRAINT chk_owner CHECK (
    (client_id IS NULL)           -- conversa da agência
    OR (client_id IS NOT NULL)    -- conversa de tenant C8 Control
  )
);
```

A RLS já é baseada em `organization_id`, então o isolamento é mantido. O campo `client_id = NULL` identifica conversas da agência.

**Risco principal**: a tabela `whatsapp_conversations` tem dados de produção. A migration de renaming precisa usar `ALTER TABLE ... RENAME TO` (sem perda de dados), não DROP+CREATE.

---

## 3. Schema proposto para contatos unificados

### 3.1 Estado atual dos contatos

**Agência (Maestria):**
- `whatsapp_contacts` — apenas contatos WhatsApp, campos: `organization_id, phone, name, profile_pic_url, lead_id→leads, client_id→clients`
- Sem tabela dedicada de identidades por canal
- `clients` — tem `phone` e `whatsapp` (legado), mas **não tem** `instagram_id`, `facebook_id` diretamente (esses campos estão em `client_crm_contacts`, não em `clients`)

**C8 Control (tenants):**
- `client_channel_contacts` — contatos omnichannel com `client_id + organization_id`, campos: `display_name, phone, email, tags, notes, crm_contact_id→client_crm_contacts, lead_id`
- `client_contact_identities` — identidades por canal: `(client_id, channel_type, external_user_id)` com UNIQUE constraint

### 3.2 O que a agência precisa e não tem

1. **Tabela de identidades de canal** para `whatsapp_contacts` — um contato pode usar WhatsApp, Instagram e Facebook, mas hoje só existe a coluna `phone`
2. **Campos de canal no cadastro de clientes** (`clients`) — o usuário quer vincular um cliente a seus identificadores no WhatsApp, Instagram e Facebook
3. **Cadastro de contatos não-clientes** — pessoas que enviaram mensagem sem ser clientes cadastrados
4. **Merge de duplicatas** — mecanismo para unificar registros de contato

### 3.3 Schema proposto

#### Tabela `omni_contacts` (unificada — substitui `whatsapp_contacts`)

```sql
CREATE TABLE IF NOT EXISTS public.omni_contacts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id           UUID REFERENCES clients(id) ON DELETE SET NULL,     -- vínculo opcional com cliente da agência
  lead_id             UUID REFERENCES leads(id) ON DELETE SET NULL,       -- vínculo opcional com lead

  -- Identidade
  display_name        TEXT NOT NULL DEFAULT 'Contato',
  phone               TEXT,                                                -- número WhatsApp principal (legado + novo)
  email               TEXT,

  -- Metadados
  tags                TEXT[] DEFAULT '{}',
  notes               TEXT,
  metadata            JSONB DEFAULT '{}',
  is_blocked          BOOLEAN NOT NULL DEFAULT false,

  -- Merge: aponta para o contato "master" quando foi unificado
  merged_into_id      UUID REFERENCES public.omni_contacts(id) ON DELETE SET NULL,
  merged_at           TIMESTAMPTZ,

  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (organization_id, phone) NULLS NOT DISTINCT
);
```

#### Tabela `omni_contact_identities` (unificada — substitui `client_contact_identities`)

```sql
CREATE TABLE IF NOT EXISTS public.omni_contact_identities (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  contact_id          UUID NOT NULL REFERENCES omni_contacts(id) ON DELETE CASCADE,

  channel_type        TEXT NOT NULL CHECK (channel_type IN (
                        'whatsapp','instagram_dm','facebook_dm',
                        'instagram_comment','facebook_comment'
                      )),
  external_user_id    TEXT NOT NULL,   -- phone (WA), ig_user_id, PSID (FB/IG)
  display_name        TEXT,
  username            TEXT,            -- @handle no Instagram
  metadata            JSONB DEFAULT '{}',

  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (organization_id, channel_type, external_user_id)
);
```

#### Coluna nova em `clients` (identificadores de canal)

```sql
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS whatsapp_phone   TEXT,      -- número WhatsApp do cliente
  ADD COLUMN IF NOT EXISTS instagram_handle TEXT,      -- @username no Instagram
  ADD COLUMN IF NOT EXISTS instagram_psid   TEXT,      -- Page-Scoped ID (DMs)
  ADD COLUMN IF NOT EXISTS facebook_psid    TEXT;      -- Page-Scoped ID (Messenger)
```

> Os campos `whatsapp_id`, `instagram_id`, `facebook_id` já existem em **`client_crm_contacts`** (migration 094). Precisamos adicionar campos equivalentes na tabela `clients` (que representa os clientes da agência, não os leads/contatos de CRM).

---

## 4. Mudanças necessárias na página de clientes do Maestria

A `ClientsPage.tsx` e o formulário de edição de cliente precisam de:

1. **Novos campos no formulário de cliente**: `whatsapp_phone`, `instagram_handle`, `instagram_psid`, `facebook_psid` — agrupados em uma seção "Canais de comunicação"
2. **Link "Contatos vinculados"**: listar os `omni_contacts` vinculados ao cliente (via `omni_contacts.client_id = clients.id`), com botão para vincular/desvincular
3. **Busca de contatos duplicados**: na tela de edição de cliente, oferecer busca por `omni_contacts` com `phone` ou `external_user_id` correspondente ao campo `whatsapp_phone` do cliente
4. **Merge de cadastros**: UI para unificar dois registros de `omni_contacts` — o "vencedor" recebe os dados do "perdedor" e o campo `merged_into_id` é setado no perdedor

A mutation dos campos de canal deve chamar a RPC `upsert_client` existente (migration 094) ou ser estendida via nova RPC `update_client_channel_identifiers`.

---

## 5. Plano de migration — ordem sem perda de dados

### Fase 1: Criar tabelas novas (sem remover as antigas)

```
migration_A: Criar omni_contacts (com UNIQUE duplicating whatsapp_contacts)
migration_B: Criar omni_contact_identities
migration_C: Adicionar client_id + channel identifiers em clients
```

### Fase 2: Migrar dados existentes

```
migration_D: 
  -- Copiar whatsapp_contacts → omni_contacts
  INSERT INTO omni_contacts (id, organization_id, phone, display_name, lead_id, created_at, updated_at)
  SELECT id, organization_id, phone, COALESCE(name,'Contato'), lead_id, created_at, updated_at
  FROM whatsapp_contacts
  ON CONFLICT (organization_id, phone) DO NOTHING;

  -- Criar identidades WhatsApp para todos os contatos migrados
  INSERT INTO omni_contact_identities (organization_id, contact_id, channel_type, external_user_id, display_name)
  SELECT organization_id, id, 'whatsapp', phone, name
  FROM omni_contacts
  WHERE phone IS NOT NULL
  ON CONFLICT (organization_id, channel_type, external_user_id) DO NOTHING;
```

### Fase 3: Renomear tabelas de conversa

```
migration_E:
  ALTER TABLE whatsapp_conversations RENAME TO omni_conversations;
  ALTER TABLE whatsapp_messages       RENAME TO omni_messages;
  -- Atualizar sequences, triggers, policies com novo nome
  -- Renomear triggers: update_whatsapp_conversations_updated → update_omni_conversations_updated
  -- Atualizar trigger trg_sync_omni_agent_load para apontar para omni_conversations
  -- Recriar publicação Realtime com novo nome
  ALTER PUBLICATION supabase_realtime DROP TABLE whatsapp_conversations;
  ALTER PUBLICATION supabase_realtime ADD TABLE omni_conversations;
```

### Fase 4: Adicionar coluna `client_id` em `omni_conversations`

```
migration_F:
  ALTER TABLE omni_conversations
    ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES clients(id) ON DELETE CASCADE;
  -- NULL = conversa da agência (comportamento atual)
  -- Adicionar coluna omni_contact_id para substituir contact_id→whatsapp_contacts
  ALTER TABLE omni_conversations
    ADD COLUMN IF NOT EXISTS omni_contact_id UUID REFERENCES omni_contacts(id) ON DELETE SET NULL;
  -- Backfill: preencher omni_contact_id para conversas existentes
  UPDATE omni_conversations SET omni_contact_id = contact_id;
```

### Fase 5: Atualizar views, RPCs e triggers

```
migration_G:
  -- Atualizar get_conversation_summary para usar omni_conversations + omni_messages
  -- Atualizar assign_conversation para usar omni_conversations
  -- Atualizar process_incoming_whatsapp_message para criar omni_contacts + omni_contact_identities
  -- Atualizar audit trigger
  -- Criar view de compatibilidade para não quebrar código em transição:
  CREATE OR REPLACE VIEW whatsapp_conversations AS SELECT * FROM omni_conversations;
  CREATE OR REPLACE VIEW whatsapp_messages AS SELECT * FROM omni_messages;
```

### Fase 6: Atualizar código e remover views de compat

Após atualizar Edge Functions, hooks, e n8n workflows: remover as views de compatibilidade.

---

## 6. Impacto nas Edge Functions

### `meta-webhook-agency/index.ts`

Impacto: **Alto**. 3 referências diretas:

1. **Linha 275** — `.from("whatsapp_contacts")`: trocar por `.from("omni_contacts")` e ajustar campo de busca (usar join com `omni_contact_identities` para lookup por channel_type + external_user_id, em vez de busca direta por `phone`)
2. **Linha 303** — `.from("whatsapp_conversations")`: trocar por `.from("omni_conversations")`
3. **Linha 312** — `.from("whatsapp_messages").upsert(…)`: trocar por `.from("omni_messages")`

Mudança adicional necessária: a criação de novos contatos hoje chama `process_incoming_whatsapp_message` RPC. Com a unificação, precisará criar um `omni_contact` + `omni_contact_identity` para o canal correto, não apenas um `whatsapp_contact`.

### `send-message/index.ts`

Impacto: **Baixo**. 1 referência:

1. **Linha 305** — ternário `client_id ? "client_channel_messages" : "whatsapp_messages"`: trocar `"whatsapp_messages"` por `"omni_messages"`. Uma linha de mudança.

### Edge Functions sem referências diretas às tabelas whatsapp_*

As seguintes funções fazem uso indireto via n8n ou RPC e não precisam de alteração direta:
- `dispatch-webhook` — não toca tabelas de conversa
- `crm-data-api` — não toca tabelas de conversa

---

## Resumo executivo

| Dimensão | Escopo | Criticidade |
|---|---|---|
| Migrations para rename | 1 migration principal de rename + 1 de backfill de dados | 🔴 Alta — produção tem dados |
| Edge Functions | 2 funções (meta-webhook-agency: 4 pontos; send-message: 1 ponto) | 🟠 Média |
| Hooks TypeScript | 1 arquivo (useDashboard.ts — idêntico em CRM e C8 Control) | 🟢 Baixa |
| Páginas | 1 arquivo (AuditPage.tsx — label de display) | 🟢 Baixa |
| n8n workflows | 1 workflow JSON (4 URLs REST para atualizar) | 🟠 Média |
| Tipos TypeScript | 1 arquivo gerado (supabase.ts) — regenerar após migration | 🟢 Baixa |
| Tabelas de contato (agência) | Criar `omni_contacts` + `omni_contact_identities` + adicionar campos a `clients` | 🟠 Média |
| ClientsPage | Nova seção "Canais" no formulário + UI de merge de contatos | 🟠 Média |

**Ponto de atenção crítico**: as tabelas `whatsapp_conversations` e `whatsapp_messages` são publicadas no Supabase Realtime (desde a migration `00001`). O rename precisa atualizar a publicação (`ALTER PUBLICATION supabase_realtime DROP TABLE whatsapp_conversations; ... ADD TABLE omni_conversations`), caso contrário o Realtime silenciosamente para de funcionar.

**Risco de dados**: a tabela `whatsapp_conversations` tem um campo `status` com enum legado (`conversation_status`: 'aberta', 'em_atendimento') **e** um campo `omni_status` com o novo enum. Ao unificar, o campo legado `status` precisa ser mantido ou ter os dados migrados para `omni_status` antes do rename.

**Simplicidade possível**: as views de compatibilidade (`CREATE VIEW whatsapp_conversations AS SELECT * FROM omni_conversations`) permitem fazer o rename do banco sem tocar em nenhum código cliente imediatamente, dando tempo para migrar Edge Functions, hooks e n8n de forma incremental.
