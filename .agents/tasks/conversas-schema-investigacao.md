# Investigação — Tabelas de Conversas e Mensagens (C8 Control + Agência)

Investigação READ-ONLY. Nada foi implementado. As recomendações no final indicam
o que fazer (e limpezas necessárias), mas não foram aplicadas.

---

## Resumo (responde às 7 perguntas)

**1. Tabelas de conversas do C8 Control (lado cliente):** a família
`client_channel_*`, criada na migration `105_channel_conversations_c8control.sql`.
Principais: `client_channel_conversations` (conversas), `client_channel_messages`
(mensagens), `client_channel_contacts` + `client_contact_identities` (contatos),
`client_channel_events` (idempotência de webhook), `client_channel_handoffs`,
`client_channel_timeline`. Isolamento por `client_id` (NOT NULL) + `organization_id`.

**2. Tabelas de conversas da Agência:** a família `omni_*`, resultado da expansão
da família original `whatsapp_*` (migration `104`) + rename para `omni_*`
(migration `143`). Principais: `omni_conversations`, `omni_messages`,
`omni_contacts` + `omni_contact_identities`, `omni_agents`, `omni_handoffs`,
`omni_timeline_events`, `omni_distribution_rules`. Isolamento só por
`organization_id` (o `client_id` é nullable e foi adicionado depois em 143).

**3. Diferença estrutural entre as duas:** o lado cliente exige `client_id` NOT NULL
e é o "tenant C8 Control" (cliente final de um restaurante/loja/clínica); o lado
agência não tem `client_id` obrigatório e atende os contatos da própria agência.
Detalhes técnicos: lado cliente usa `TEXT` + `CHECK` para enums e coluna
`status`; lado agência usa tipos `ENUM` (`omni_channel_type`, `omni_conv_status`,
`omni_sentiment`) e coluna `omni_status`. Lado cliente grava o ID externo em
`external_message_id`; lado agência em `external_id`. Lado cliente tem campos
extra (`media_caption`, `template_params`, `error_message`, `meta_timestamp`).

**4. Função `send_message`:** é uma **Edge Function** (não RPC SQL), em
`supabase/functions/send-message/index.ts` (existe nos dois repositórios; a
versão do C8 Control é mais recente). Ela envia via Meta Graph API (WhatsApp,
Instagram DM, Facebook DM, reply de comentário IG/FB) e **persiste a mensagem
escolhendo a tabela pela presença de `client_id` no body**: com `client_id` →
insere em `client_channel_messages` (C8 Control); sem `client_id` → insere em
`omni_messages` (agência). É exatamente a "distinção de duas tabelas" citada pelo
usuário.

**5. Campos obrigatórios para criar uma conversa:**
- C8 Control (`client_channel_conversations`): `client_id`, `organization_id`,
  `channel_type` são NOT NULL; o resto tem default (`status='open'`,
  `bot_active=true`, `sentiment='neutral'`, `lead_score=50`, etc.). O RPC
  `get_or_create_omni_conversation(p_omni_contact_id, p_channel_type,
  p_client_id, p_organization_id, ...)` cria/busca a conversa do lado cliente.
- Agência (`omni_conversations`): só `organization_id` é NOT NULL
  estritamente (`channel_type` tem default `'whatsapp'`, `omni_status` default
  `'open'`). O RPC `get_or_create_agency_conversation(p_omni_contact_id,
  p_channel_type, p_organization_id, p_meta_connection_id)` cria/busca a
  conversa da agência.

**6. Canal de origem / motivo de abertura:** o **canal** existe em ambas as
tabelas como `channel_type` (`whatsapp`, `instagram_dm`, `facebook_dm`,
`instagram_comment`, `facebook_comment`). Existe `sentiment`
(`positive`/`neutral`/`negative`) em ambas — perfeito para marcar comentário
negativo. **NÃO existe** um campo dedicado de "motivo da abertura". Os lugares
mais próximos são: `tags TEXT[]`, `handoff_summary TEXT`, o campo `reason` das
tabelas de handoff (`omni_handoffs.reason`, `client_channel_handoffs.reason`) e
o `metadata JSONB` dos eventos de timeline. Ver recomendação abaixo.

**7. Conceito de contato:** sim, há tabela de contatos vinculada às conversas,
em dois níveis (contato + identidades por canal):
- Agência: `omni_contacts` (um contato, many-to-many com canais via
  `omni_contact_identities`). RPC `upsert_omni_contact_identity` cria/busca.
- Cliente: `client_channel_contacts` + `client_contact_identities`.
- Unificação: a migration `144` adicionou `omni_contact_id` em
  `client_channel_conversations` e o webhook `meta-webhook-client` cria o contato
  cliente **e** dispara `upsert_omni_contact_identity` para manter o histórico
  unificado agência+cliente, linkando via `link_conversation_omni_contact`.

---

## Evidência — Schema completo

### A. Lado cliente (C8 Control) — `client_channel_*`

Criado em `migrations/105_channel_conversations_c8control.sql` (presente em ambos
os repositórios: `CRM/migrations` e `C8 Control/migrations`).

#### `client_channel_contacts` (contato do cliente final do tenant)
```
id              UUID PK default gen_random_uuid()
client_id        UUID NOT NULL FK clients(id) ON DELETE CASCADE
organization_id UUID NOT NULL FK organizations(id) ON DELETE CASCADE
display_name    TEXT NOT NULL DEFAULT 'Contato'
phone           TEXT
email           TEXT
tags            TEXT[] DEFAULT '{}'
notes           TEXT
metadata        JSONB DEFAULT '{}'
crm_contact_id  UUID FK client_crm_contacts(id) ON DELETE SET NULL
lead_id         UUID   -- ref a lead no CRM do cliente (sem FK por isolamento)
is_blocked      BOOLEAN NOT NULL DEFAULT false
created_at, updated_at TIMESTAMPTZ
```
RLS por `organization_id = get_user_organization_id()`.

#### `client_contact_identities` (vínculo contato ↔ canal externo)
```
id              UUID PK
client_id        UUID NOT NULL FK clients
organization_id UUID NOT NULL FK organizations
contact_id      UUID NOT NULL FK client_channel_contacts
channel_type    TEXT NOT NULL CHECK IN ('whatsapp','instagram_dm','facebook_dm','instagram_comment','facebook_comment')
external_user_id TEXT NOT NULL  -- phone (WA), ig_user_id, psid (FB)
display_name    TEXT
username        TEXT            -- @username Instagram
metadata        JSONB
created_at      TIMESTAMPTZ
UNIQUE (client_id, channel_type, external_user_id)
```

#### `client_channel_conversations` (conversa omnichannel do cliente C8)
```
id                  UUID PK
client_id           UUID NOT NULL FK clients   -- TENANT obrigatório
organization_id     UUID NOT NULL FK organizations
channel_type        TEXT NOT NULL CHECK IN ('whatsapp','instagram_dm','facebook_dm','instagram_comment','facebook_comment')
meta_connection_id  UUID FK meta_connections ON DELETE SET NULL
external_account_id TEXT  -- waba_id, instagram_account_id, page_id
contact_id         UUID FK client_channel_contacts ON DELETE SET NULL
status             TEXT NOT NULL DEFAULT 'open' CHECK IN ('open','bot_active','waiting_human','human_active','waiting_customer','resolved','closed')
priority           TEXT NOT NULL DEFAULT 'medium' CHECK IN ('low','medium','high','urgent')
sentiment          TEXT NOT NULL DEFAULT 'neutral' CHECK IN ('positive','neutral','negative')
lead_score         INTEGER NOT NULL DEFAULT 50 CHECK 0..100
tags               TEXT[] DEFAULT '{}'
is_vip             BOOLEAN NOT NULL DEFAULT false
assigned_agent_id  TEXT  -- UUID de client_crm_users (sem FK, string)
assigned_team      TEXT
bot_active         BOOLEAN NOT NULL DEFAULT true
bot_context        JSONB DEFAULT '{}'
bot_session_id     TEXT
sla_limit_mins     INTEGER DEFAULT 60
sla_started_at     TIMESTAMPTZ
sla_breached       BOOLEAN NOT NULL DEFAULT false
handoff_summary    TEXT
handoff_at         TIMESTAMPTZ
last_message_at    TIMESTAMPTZ
resolved_at, closed_at TIMESTAMPTZ
created_at, updated_at TIMESTAMPTZ
-- adicionado em migration 144:
omni_contact_id    UUID FK omni_contacts(id) ON DELETE SET NULL
```
Índices em client_id+status, client_id+channel_type, contact_id, assigned_agent_id, meta_connection_id, last_message_at, SLA.

#### `client_channel_messages`
```
id                  UUID PK
client_id           UUID NOT NULL FK clients
organization_id     UUID NOT NULL FK organizations
conversation_id     UUID NOT NULL FK client_channel_conversations ON DELETE CASCADE
external_message_id TEXT  -- ID da mensagem na Meta API
direction           TEXT NOT NULL CHECK IN ('inbound','outbound')
sender_type         TEXT NOT NULL DEFAULT 'customer' CHECK IN ('customer','bot','human','system','automation')
sender_agent_id     TEXT
sender_name         TEXT
channel_type        TEXT NOT NULL CHECK IN ('whatsapp','instagram_dm','facebook_dm','instagram_comment','facebook_comment')
message_type        TEXT NOT NULL DEFAULT 'text' CHECK IN ('text','image','video','audio','document','sticker','reaction','template','interactive','comment')
content             TEXT
media_url, media_type, media_caption TEXT
template_name       TEXT
template_params     JSONB
delivery_status     TEXT NOT NULL DEFAULT 'sent' CHECK IN ('pending','sent','delivered','read','failed')
error_message       TEXT
reply_to_id         UUID FK client_channel_messages(id)
n8n_execution_id    TEXT
meta_timestamp      BIGINT
metadata            JSONB DEFAULT '{}'
created_at          TIMESTAMPTZ
UNIQUE (client_id, external_message_id)  -- idempotência por cliente
```
Trigger `trg_cmsg_update_conv` atualiza `last_message_at` da conversa a cada insert.

#### `client_channel_events` (idempotência de webhook Meta)
```
client_id, organization_id, meta_connection_id, external_event_id (TEXT NOT NULL),
channel_type, event_type, raw_payload JSONB, processed_at, processing_status
CHECK IN ('pending','processed','failed','skipped'), error_message, n8n_execution_id,
UNIQUE (client_id, channel_type, external_event_id)
```

#### `client_channel_handoffs` / `client_channel_timeline`
Handoffs: `from_type` (bot/human/automation), `from_agent_id`, `to_agent_id`,
`to_team`, **`reason` TEXT**, `summary` TEXT, `last_n_messages` JSONB,
`customer_data` JSONB, `intent_detected` TEXT, `lead_score_at_transfer`, `accepted_at`.
Timeline: `event_type` TEXT, `actor_type` (bot/human/system/n8n/automation),
`actor_id`, `actor_name`, `metadata` JSONB.

### B. Lado agência — `omni_*` (ex-`whatsapp_*`)

Origem: tabelas `whatsapp_*` criadas em `supabase/migrations/00001_maestr_ia_schema.sql`,
expandidas para omnichannel em `104_omnichannel_agency.sql`, renomeadas em
`143_rename_whatsapp_tables.sql` (com views de compatibilidade
`whatsapp_conversations`/`whatsapp_messages`).

#### `omni_conversations` (ex `whatsapp_conversations`)
Base (00001): `id`, `organization_id` NOT NULL FK orgs, `contact_id` (FK
whatsapp_contacts, **agora nullable após 152**), `assigned_to` FK profiles,
`status conversation_status DEFAULT 'aberta'`, `last_message_at`, `metadata`,
`created_at`, `updated_at`.
Expansão 104 (ADD COLUMN IF NOT EXISTS):
```
channel_type      omni_channel_type NOT NULL DEFAULT 'whatsapp'
omni_status       omni_conv_status NOT NULL DEFAULT 'open'  -- open,bot_active,waiting_human,human_active,waiting_customer,resolved,closed
priority          omni_priority NOT NULL DEFAULT 'medium'
sentiment         omni_sentiment NOT NULL DEFAULT 'neutral'  -- positive,neutral,negative
lead_score        INTEGER NOT NULL DEFAULT 50 CHECK 0..100
assigned_agent_id UUID FK profiles ON DELETE SET NULL
assigned_team     TEXT
is_vip            BOOLEAN NOT NULL DEFAULT false
tags              TEXT[] DEFAULT '{}'
sla_limit_mins, sla_started_at, sla_breached
bot_session_id, bot_context JSONB
handoff_summary, handoff_at, handoff_by UUID FK profiles
external_account_id TEXT  -- page_id, instagram_account_id, waba_id
meta_connection_id UUID FK meta_connections
resolved_at, closed_at, close_probability, next_action
```
Expansão 143: `client_id UUID FK clients` (nullable), `omni_contact_id UUID FK
omni_contacts` (nullable). 152: drop da FK legada `contact_id → whatsapp_contacts`,
`contact_id` vira nullable.

ENUMs (104):
```
omni_channel_type: whatsapp, instagram_dm, facebook_dm, instagram_comment, facebook_comment
omni_conv_status:  open, bot_active, waiting_human, human_active, waiting_customer, resolved, closed
omni_msg_sender_type: customer, bot, human, system, automation
omni_priority:     low, medium, high, urgent
omni_sentiment:     positive, neutral, negative
```

#### `omni_messages` (ex `whatsapp_messages`)
Base (00001): `id`, `organization_id`, `conversation_id` FK whatsapp_conversations,
`direction VARCHAR(10)`, `content TEXT`, `media_url TEXT`, `status VARCHAR(20)`,
`metadata JSONB`, `created_at`.
00015 adicionou: `external_id VARCHAR(255)` (+ UNIQUE por conversation_id),
`media_type VARCHAR(50)`, `lead_id` em contacts.
104 adicionou: `sender_type omni_msg_sender_type DEFAULT 'customer'`,
`sender_agent_id UUID FK profiles`, `channel_type omni_channel_type DEFAULT 'whatsapp'`,
`delivery_status TEXT CHECK IN ('pending','sent','delivered','read','failed')`,
`reply_to_id UUID FK omni_messages`, `message_type TEXT CHECK IN
('text','image','video','audio','document','sticker','reaction','template','interactive')`,
`template_name TEXT`, `is_bot_response BOOLEAN`, `n8n_execution_id TEXT`.

> Observação de consistência: o `send-message` EF grava `external_id` na agência e
> `external_message_id` no cliente — bate com o schema de cada tabela. OK.

#### `omni_contacts` + `omni_contact_identities` (141)
`omni_contacts`: `id`, `organization_id` NOT NULL FK orgs, `client_id` FK clients
(nullable), `lead_id` FK leads, `display_name`, `phone`, `email`, `tags`, `notes`,
`metadata`, `is_blocked`, `merged_into_id` (self-FK), `merged_at`, timestamps.
UNIQUE em `(organization_id, phone)` onde phone não nulo.
`omni_contact_identities`: `id`, `organization_id`, `contact_id` FK omni_contacts,
`channel_type`, `external_user_id`, `display_name`, `username`, `metadata`,
`UNIQUE (organization_id, channel_type, external_user_id)`.
RPC `upsert_omni_contact_identity(p_organization_id, p_channel_type,
p_external_user_id, p_display_name, p_username) RETURNS UUID`.

#### `omni_agents`, `omni_handoffs`, `omni_timeline_events`, `omni_distribution_rules` (104)
`omni_handoffs.reason` TEXT + `summary` + `last_n_messages` JSONB + `intent_detected`
+ `lead_score_at_transfer` + `accepted_at`/`accepted_by_id`.
`omni_timeline_events.event_type` TEXT (ex: bot_responded, handoff_requested,
agent_assigned, lead_created, n8n_workflow_triggered), `actor_type`, `metadata` JSONB.

---

## Evidência — função `send-message`

Arquivo: `supabase/functions/send-message/index.ts` (CRM e C8 Control; C8 mais novo).

**Body (POST `/functions/v1/send-message`):**
```
connection_id   string  -- ID da meta_connection
organization_id string  -- lookup de permissão
channel_type    string  -- "whatsapp" | "instagram_dm" | "facebook_dm" | "instagram_comment" | "facebook_comment"
recipient_id    string  -- phone (WA) ou PSID (FB/IG)
message_type    string  -- "text" | "image" | "video" | "audio" | "document" | "template" | "reaction" | "comment_reply"
content         string  -- texto ou URL de mídia
reply_to_id?    string  -- external_message_id para reply
template_name?, template_params?
post_id?, comment_id?  -- para comment_reply
conversation_id? string  -- para registrar na conversa
client_id?      string  -- SE presente => tabela do cliente; se ausente => tabela da agência
```
**Persistência (trecho chave):**
```ts
const msgTable = client_id ? "client_channel_messages" : "omni_messages";
const insertData = client_id
  ? { client_id, organization_id, conversation_id, external_message_id: messageId,
      direction:"outbound", sender_type:"human", channel_type, message_type, content, delivery_status:"sent" }
  : { organization_id, conversation_id, direction:"outbound", content,
      external_id: messageId, sender_type:"human", channel_type, message_type, delivery_status:"sent" };
```
Para Instagram DM o Graph URL é `${GRAPH}/${conn.instagram_account_id}/messages`
com payload `{ recipient:{ id: recipient_id }, message:{ text: content } }`.

---

## Evidência — fluxo de entrada (webhook)

Arquivo: `supabase/functions/meta-webhook-client/index.ts`. Recebe eventos Meta
(WA/IG/FB DM e comentários), normaliza, e para cada evento:
1. lookup `meta_connections` por page_id/instagram_account_id/waba_id/phone_number_id;
2. acha o tenant C8 via `clients` onde `c8_control_enabled = true`;
3. idempotência em `client_channel_events`;
4. cria/busca `client_channel_contacts` + `client_contact_identities`;
5. em paralelo faz `upsert_omni_contact_identity` e `link_conversation_omni_contact`
   (unifica histórico agência+cliente);
6. cria/busca `client_channel_conversations` (status `open`, bot_active true);
7. insere inbound em `client_channel_messages`;
8. dispara webhook n8n por canal — URL lida de
   `organization_integrations.config` com chaves
   `whatsappAgentWebhookUrl` / `instagramAgentWebhookUrl` / `facebookAgentWebhookUrl`.

Ou seja: o comentário Instagram chega ao n8n via `instagramAgentWebhookUrl` já
com `conversation_id`, `client_id`, `contact_id`, `comment_id`, `sender_id`,
`sender_name`, `content`, `channel_type='instagram_comment'`.

---

## Evidência — workflow n8n de referência (`n8n_instagram_agent.json`)

Arquivo: `docs/n8n_workflows/n8n_instagram_agent.json` (CRM). É o "exemplo que
mandei" do usuário. Nós existentes e relevantes:

- `ig-webhook` (Webhook Instagram) → `ig-respond-200` + `ig-extract`
- `ig-extract` (Set): extrai `sender_psid`, `page_id`, `message_text`, `is_comment`,
  `comment_id`, `media_id`, `sender_name`, `event_type`, `conversation_id`,
  `client_id`, `fallback_assign_after_mins`, `source`
- `ig-source-router` (switch por `source` agency/client)
- `ig-switch` (switch por `event_type`): message_inbound / handoff_requested /
  message_outbound / conversation_resolved
- `ig-get-context` (RPC `get_agent_context_by_instagram_id`) → `ig-get-ai-settings`
  → `ig-get-context` (code, monta contexto) → `ig-if-bot-active`
- `ig-if-is-comment` → `ig-get-history` (10 msgs) → `ig-build-prompt` →
  `ig-openai` (gpt-4o-mini) → `ig-if-handoff` (detecta `[HANDOFF]`)
- `ig-if-is-comment-reply`: true → `ig-send-comment-reply`
  (`channel_type:'instagram_comment'`, `comment_id`); false → `ig-send-dm-reply`
  (`channel_type:'instagram_dm'`)
- ramo handoff: `ig-get-agent` (RPC `get_next_available_agent`) →
  `ig-if-agent-found` → `ig-assign-conv` (RPC `assign_client_conversation`) ou
  `ig-add-queue` + `ig-send-wait-msg`
- ramo fallback: `ig-hf-wait` (wait N mins) → `ig-hf-get-conv` →
  `ig-hf-if-assigned` → `ig-hf-get-online` → `ig-hf-assign`/`ig-hf-noagent`

**Hoje NÃO existe** um ramo de "comentário negativo". Toda mensagem/comentário
vai direto ao LLM; o handoff só dispara quando o LLM emite `[HANDOFF]`. Para o
cenário pedido (comentário negativo → abrir DM + ativar handoff), faltam nós
explícitos de detecção de sentimento negativo e de abertura da conversa DM.

---

## RPCs relevantes para criar conversa

| RPC | Tabela alvo | Lado | Parâmetros |
|-----|-------------|------|-----------|
| `get_or_create_omni_conversation` | `client_channel_conversations` | **cliente** (C8) | `p_omni_contact_id, p_channel_type, p_client_id, p_organization_id, p_meta_connection_id, p_external_account_id, p_bot_active` |
| `get_or_create_agency_conversation` | `omni_conversations` | **agência** | `p_omni_contact_id, p_channel_type, p_organization_id, p_meta_connection_id` |
| `upsert_omni_contact_identity` | `omni_contacts`+`omni_contact_identities` | ambos | `p_organization_id, p_channel_type, p_external_user_id, p_display_name, p_username` → retorna `contact_id` |
| `link_conversation_omni_contact` | `client_channel_conversations` | cliente | `p_conversation_id, p_omni_contact_id` |
| `assign_conversation` (104) | `omni_conversations`+`omni_agents`+`omni_timeline_events` | agência | `p_conversation_id, p_agent_id, p_from_bot, p_reason, p_summary` |
| `assign_client_conversation` | `client_channel_conversations` | cliente | `p_conversation_id, p_agent_id, p_from_bot, p_reason` (usado pelo workflow IG) |
| `get_next_available_agent` / `get_online_agents_for_client` | — | — | round-robin / agentes online |

Nota de nomenclatura confusa: `get_or_create_omni_conversation` apesar do nome
"omni" grava na tabela do **cliente** (`client_channel_conversations`). A que
grava na agência é `get_or_create_agency_conversation`.

---

## Conclusões e recomendações (implementar depois; nada aplicado agora)

### Para o cenário do usuário (comentário negativo → DM no lado cliente)

O fluxo n8n, ao receber `event_type=message_inbound` com
`channel_type=instagram_comment`, deve ganhar um ramo:

1. **Nó de classificação de sentimento** — antes/depois do LLM, decidir
   negativo. Pode ser o próprio LLM retornando um campo `sentiment`, ou um nó
   de palavras-chave, ou um segundo modelo. (O `ig-openai` já está no fluxo; pode
   pedir ao LLM que classifique o sentimento do comentário.)
2. **Nó "É comentário negativo?"** (If) — ramo true segue para os nós abaixo.
3. **Nó get_or_create_omni_conversation** (RPC) com
   `p_channel_type='instagram'` (o RPC converte para `instagram_dm`), o
   `p_client_id`/`p_organization_id` do evento e `p_omni_contact_id` (do
   `upsert_omni_contact_identity` já feito pelo webhook ou buscado via
   `client_contact_identities`). Isto cria a conversa DM do lado cliente.
4. **Nó UPDATE da conversa** para `sentiment='negative'` e
   `status='waiting_human'` (ativar handoff). Hoje não há RPC que sete só esses
   campos; pode ser um PATCH em `/rest/v1/client_channel_conversations?id=eq.X`
   com `{"sentiment":"negative","status":"waiting_human"}` ou um novo RPC.
5. **Nó send-message** com `channel_type:'instagram_dm'`, `recipient_id` =
   `sender_psid` (ou o `ig_user_id` do contato), `conversation_id` da conversa
   DM criada, `client_id` presente, e `content` = mensagem de abertura
   informando o motivo (ex: "Vimos seu comentário e queremos resolver isso…").
6. **(Opcional) Nó de timeline/handoff** registrando o motivo em
   `client_channel_handoffs` (campo `reason='comentario_negativo'`,
   `summary` com o texto do comentário) ou em `client_channel_timeline`
   (`event_type='handoff_requested'`, `metadata={"reason":"comentario_negativo",
   "comment_id":...}`).

### Gap de schema: não há campo "motivo da abertura"

Nenhuma das duas conversas tem `opening_reason` / `motivo_abertura`. Opções:
- **Recomendado (mínimo atrito):** reusar `tags` (`['comentario_negativo']`) +
  `handoff_summary`/`reason` + `metadata` da timeline. Não exige migration.
- **Se quiser rastreio explícito e queryável:** adicionar coluna
  `opening_reason TEXT` em `client_channel_conversations` e
  `omni_conversations` via migration nova, e popular no nó 4 acima. Decisão a
  confirmar com o usuário (muda schema).

### Limpeza de referências a "Banco B" (item 1 do usuário)

Referências encontradas que ainda existem nos dois repositórios
(`CRM/migrations` e `C8 Control/migrations`) — devem ser removidas/renomeadas:

- `bank_b_add_contract_v2_payments_sync.sql` — o próprio arquivo aberto do
  usuário (nome + conteúdo). Avaliar se ainda é aplicável ou se virou lixo pós
  migração 065.
- `065_bank_b_to_bank_a_migration.sql` — migration de migração dos dados;
  depois de aplicada, normalmente fica só como histórico (decidir se remove).
- `docs/n8n_workflows/bank_b_provisioning.json` — workflow de provisioning do
  banco B (provavelmente obsoleto).
- Marcadores `schema_migrations` com prefixo `bank_b_full_schema_v...`:
  - `149_omni_contact_channel_type_simplify.sql` → `'bank_b_full_schema_v149_channel_simplify'`
  - `150_get_or_create_omni_conversation.sql` → `'bank_b_full_schema_v150_get_or_create_conv'`
  - `151_get_or_create_agency_conversation.sql` → `'bank_b_full_schema_v151_agency_conv'`
  - `152_omni_conversations_drop_legacy_fk.sql` → `'bank_b_full_schema_v152_drop_legacy_fk'`
  Cuidado: o valor é PK em `schema_migrations.version`; renomear exige UPDATE
  nessa tabela, não apenas editar o arquivo.
- Comentário em `130_agent_webhook_context.sql` linha ~62:
  "Verifica bot_active em ai_settings (Banco B via client_ai_settings no Banco A)"
  — só comentário, ajustar para refletir que é tudo Banco A.
- `145_consolidate_agent_configs.sql` já diz "Tudo é Banco A — não existe mais
  Banco B separado." (ok, só esclarece).

### Observação sobre "branches cliente vs agência"

O usuário fala em "branch do cliente" e "branch da agência" como tabelas
diferentes — o que bate com `client_channel_*` (cliente) vs `omni_*` (agência).
Ambos os repositórios (CRM e C8 Control) contêm as **mesmas** migrations
104/105/141/143/144/150/151/152, então a alteração n8n/EF deve ser feita em um e
replicada no outro. A escolha de tabela não é por repositório, e sim pela
presença de `client_id` (cliente) ou ausência (agência) no body do `send-message`.

### Resposta direta às perguntas do usuário (msgs 2 e 3)

- Msg 2.1 (banco B): confirmado — não há "banco B" real, só resquícios de
  nomenclatura (lista acima). Limpar.
- Msg 2.2 (canal): Instagram → `channel_type='instagram_dm'` para a conversa
  e `channel_type:'instagram_dm'` no send-message.
- Msg 2.3 (IDs): o fluxo já extrai `comment_id` e `sender_psid` (=
  `recipient_id` para a DM). O `recipient_id` da DM é o PSID/ig_user_id do
  autor do comentário.
- Msg 2.4 (nós a incluir): Detecção de negativo → get/create conversa DM →
  UPDATE sentiment+status (handoff) → send-message (DM de abertura). Ver
  detalhamento acima.
- Msg 3 (distinção de tabelas no registro): confirmado — o `send-message` já
  distingue via `client_id`: com ele grava em `client_channel_messages`
  (C8 Control), sem ele em `omni_messages` (agência).
