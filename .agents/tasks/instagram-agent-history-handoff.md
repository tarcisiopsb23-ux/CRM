# Instagram Agent — History & Handoff: Findings Report

**File:** `c:\automacoes\CRM\docs\n8n_workflows\Instagram Agent.json`  
**Scope:** Instagram DM (IGDM) path only — the user's request applies to the DM bot flow, not the comment (IGC) flow.

---

## 1. Summary Answers

| Question | Answer |
|---|---|
| Does `send-message` save outbound messages? | **YES** — when both `conversation_id` and `client_id` are passed, it inserts into `client_channel_messages` with `direction=outbound` |
| Is inbound save currently in the workflow? | **NO** — there is no INSERT for inbound messages anywhere in the IGDM path |
| Are the handoff nodes wired? | **NO** — `Buscar Agente Disponível`, `Atribuir Conversa ao Agente`, `Adicionar à Fila de Espera`, `Enviar Mensagem de Espera` all have empty `bodyParameters: [{}]` and are not connected to the main flow |
| Is there a handoff branch after the AI agent? | **NO** — `Code in JavaScript` goes directly to `Enviar Resposta IGDM` unconditionally |

---

## 2. Current IGDM Node Flow (DM Path)

```
Webhook Instagram (id: 2188fb54)
  → Resolver Payload Meta (id: 0147eaff)
    → If [error?] (id: 14abda17)
      [false/no error] → Switch (id: 13caab1f)
        [DM output] → Buscar Contexto do Bot IGDM (id: ceb2adf1)
          → Bot Ativo? IGDM (id: 53443083)
            [true] → Buscar Perfil Meta IGDM (id: ab6f900d)
              → Parsear Contato IGDM (id: febb977a)
                → Criar Contato Unificado IGDM (id: ba25a4f5)
                  → Criar Conversa Unificada IGDM (id: 5c54441c)
                    → Message Type1 [switch text/audio/image] (id: aa7b48dc)
                      [Text] → Texto (id: f384c2df)
                      [Audio] → Baixar Audio → Transquição de Áudio2
                      [Image] → Baixar Imagem → Analyze image
                      all → Mesclar Mensagens IGDM (id: 6a19b86a)
                        → Content Final IGDM (id: 8203ba76)
                          → Push Mensagem [Redis] (id: 7fe0d8fa)
                            → Delay msg IGDM [Wait 5s] (id: 2514bbe6)
                              → Get Mensagem [Redis] (id: bf44ab39)
                                → Filtrar Buffer (id: 7e05e95f)
                                  → Deletar Buffer [Redis] (id: 8eadf442)
                                    → junta_msgs3 (id: 9de038ce)
                                      → Parsear Info IGDM (id: b75f3d9b) ← "ig-get-context" equivalent
                                        → Agente_IG_DM (id: fccf7bcc)
                                          → Code in JavaScript (id: bb0dafce) ← "AI parser node"
                                            → Enviar Resposta IGDM (id: cc3aea46) ← TERMINUS
```

**Orphaned / unconnected handoff nodes** (exist in the workflow but have no connections to the DM path):
- `Buscar Agente Disponível` (id: `630571a4`) — empty body
- `Agente Encontrado?` (id: `d4503e8b`)
- `Atribuir Conversa ao Agente` (id: `8be7f815`) — empty body
- `Adicionar à Fila de Espera` (id: `940b282a`) — empty body
- `Enviar Mensagem de Espera` (id: `45c0bf02`) — empty body

There are also "1"-suffixed duplicates at positions ~5100–5800,800 (`Buscar Agente Disponível1`, etc.) also unconnected and with empty bodies.

---

## 3. Node Names Used in `Parsear Info IGDM` (the context node)

The node `Parsear Info IGDM` (id: `b75f3d9b`) builds the context object. Its output fields:

```js
{
  systemMessage,
  chatInput,
  connection_id,     // from Resolver Payload Meta
  organization_id,
  client_id,
  channel_type,      // e.g. "instagram_dm"
  recipient_id,      // sender_id
  conversation_id,   // from Criar Conversa Unificada IGDM
  contact_id,        // from Criar Contato Unificado IGDM
  handoff_active,    // from Criar Conversa Unificada IGDM
  bot_active,
  handoff_keywords
}
```

The node `Code in JavaScript` (id: `bb0dafce`) parses the AI output and produces:
```js
{
  message_type,     // "text" | "image" | "audio" | "document"
  content,          // text or media URL
  enviar_texto_separado,  // bool
  texto_separado,         // string | null
  handoff,          // bool
  acao,             // "responder" | "ignorar" | "handoff"
  intencao,
  etapa_funil,
  motivo
}
```

---

## 4. `client_channel_messages` Schema (Minimum Insert Payload)

Table: `public.client_channel_messages`  
Source: `migrations/105_channel_conversations_c8control.sql`

Required columns (NOT NULL, no DEFAULT):
```sql
client_id        UUID   -- references clients(id)
organization_id  UUID   -- references organizations(id)
conversation_id  UUID   -- references client_channel_conversations(id)
direction        TEXT   -- 'inbound' or 'outbound'
channel_type     TEXT   -- 'instagram_dm'
```

Columns with defaults (should be set explicitly for inbound):
```sql
sender_type      TEXT   DEFAULT 'customer'  -- set to 'user' for inbound
message_type     TEXT   DEFAULT 'text'
delivery_status  TEXT   DEFAULT 'sent'
content          TEXT   -- the message text
external_message_id TEXT  -- Meta message ID (for idempotency UNIQUE key)
```

**Minimum inbound INSERT body (REST API):**
```json
{
  "client_id":          "{{ $('Parsear Info IGDM').item.json.client_id }}",
  "organization_id":    "{{ $('Parsear Info IGDM').item.json.organization_id }}",
  "conversation_id":    "{{ $('Parsear Info IGDM').item.json.conversation_id }}",
  "direction":          "inbound",
  "sender_type":        "user",
  "channel_type":       "instagram_dm",
  "message_type":       "text",
  "content":            "{{ $('Resolver Payload Meta').item.json.content }}",
  "external_message_id": "{{ $('Resolver Payload Meta').item.json.message_id }}"
}
```

**URL:** `POST {{$env.SUPABASE_URL}}/rest/v1/client_channel_messages`  
**Headers:** `Authorization: Bearer {{$env.SUPABASE_SERVICE_KEY}}`, `apikey: {{$env.SUPABASE_SERVICE_KEY}}`, `Content-Type: application/json`, `Prefer: return=minimal`

> Note: The UNIQUE constraint is `(client_id, external_message_id)`. Add header `Prefer: resolution=ignore-duplicates` or use `ON CONFLICT DO NOTHING` via upsert to avoid errors on webhook retries.  
> Header: `Prefer: return=minimal,resolution=ignore-duplicates`

---

## 5. `omni_messages` Schema

Table: `public.omni_messages` (renamed from `whatsapp_messages`, migration 143).  
The DM path uses `client_channel_messages` because `client_id` is present. `omni_messages` is the agency-side table (no `client_id`). **Not relevant for this workflow.**

---

## 6. `get_next_available_agent` Signature

Source: `migrations/107_multi_agents_c8control.sql`, lines 190–244

```sql
CREATE OR REPLACE FUNCTION public.get_next_available_agent(
  p_client_id    UUID,
  p_channel_type TEXT DEFAULT 'whatsapp',
  p_rule_type    TEXT DEFAULT 'round_robin'
)
RETURNS UUID  -- agent_id or NULL if none available
```

**n8n HTTP body for IGDM:**
```json
{
  "p_client_id":    "{{ $('Parsear Info IGDM').item.json.client_id }}",
  "p_channel_type": "instagram_dm",
  "p_rule_type":    "round_robin"
}
```

**URL:** `POST {{$env.SUPABASE_URL}}/rest/v1/rpc/get_next_available_agent`

**Returns:** a `UUID` string directly (not an object with `.agent_id`). The existing `Agente Encontrado?` IF node checks `$json.agent_id ?? $json` — this is correct since the raw response is the UUID itself when no agent object wrapping is present. Use `$json` directly to get the agent UUID.

---

## 7. `assign_client_conversation` Signature

Source: `migrations/107_multi_agents_c8control.sql`, lines 250–316

```sql
CREATE OR REPLACE FUNCTION public.assign_client_conversation(
  p_conversation_id UUID,
  p_agent_id        UUID,
  p_from_bot        BOOLEAN DEFAULT false,
  p_reason          TEXT    DEFAULT NULL,
  p_summary         TEXT    DEFAULT NULL
)
RETURNS JSONB  -- { success, conversation_id, agent_id }
```

**Effect:** Updates `client_channel_conversations` → sets `assigned_agent_id`, `status='human_active'`, `bot_active=false`, removes from queue, inserts timeline event, increments agent load.

**n8n HTTP body for IGDM handoff:**
```json
{
  "p_conversation_id": "{{ $('Parsear Info IGDM').item.json.conversation_id }}",
  "p_agent_id":        "{{ $json }}",
  "p_from_bot":        true,
  "p_reason":          "handoff solicitado pelo bot instagram_dm",
  "p_summary":         "{{ $('Code in JavaScript').item.json.motivo }}"
}
```
> `$json` here is the UUID returned directly by `get_next_available_agent`.

**URL:** `POST {{$env.SUPABASE_URL}}/rest/v1/rpc/assign_client_conversation`

---

## 8. `client_queue_entries` Insert Body

When no agent is available, insert into the queue:

```json
{
  "client_id":       "{{ $('Parsear Info IGDM').item.json.client_id }}",
  "organization_id": "{{ $('Parsear Info IGDM').item.json.organization_id }}",
  "conversation_id": "{{ $('Parsear Info IGDM').item.json.conversation_id }}",
  "channel_type":    "instagram_dm",
  "reason":          "handoff",
  "customer_intent": "{{ $('Code in JavaScript').item.json.intencao }}",
  "bot_summary":     "{{ $('Code in JavaScript').item.json.motivo }}"
}
```

**Headers:** add `Prefer: return=minimal,resolution=merge-duplicates` to avoid error if already queued (UNIQUE on `conversation_id`).

---

## 9. `send-message` Outbound Save — Confirmed

Source: `c:\automacoes\C8 Control\supabase\functions\send-message\index.ts`, lines 466–497

```typescript
if (conversation_id && messageId) {
  const msgTable = client_id ? "client_channel_messages" : "omni_messages";
  const insertData = client_id
    ? { client_id, organization_id, conversation_id, external_message_id: messageId,
        direction: "outbound", sender_type: "human", channel_type, message_type,
        content: isMedia ? null : content, media_url: isMedia ? content : null,
        delivery_status: "sent" }
    : { ... omni_messages variant ... };
  await admin.from(msgTable).insert(insertData);
}
```

**Confirmed:** `Enviar Resposta IGDM` already passes `conversation_id` and `client_id` in its JSON body — so outbound messages are automatically saved. No new node needed for outbound persistence.

---

## 10. Exact Insertion Points

### 10a. Inbound Message Save

**Insert AFTER:** `junta_msgs3` (id: `9de038ce`) AND/OR after `Parsear Info IGDM` (id: `b75f3d9b`)

**Recommended position:** After `Parsear Info IGDM` — because it's the first node that has both `conversation_id` and `client_id` available.

**Current wire:** `junta_msgs3` → `Parsear Info IGDM` → `Agente_IG_DM`

**New wire:** `junta_msgs3` → `Parsear Info IGDM` → `Salvar Mensagem Inbound` → `Agente_IG_DM`

The inbound save node is a simple HTTP POST (see body in §4). It should not block the agent if it fails — wrap with error continuation or use `continueOnFail: true`.

### 10b. Handoff Branch

**Insert AFTER:** `Code in JavaScript` (id: `bb0dafce`)  
**Insert BEFORE:** `Enviar Resposta IGDM` (id: `cc3aea46`)

**Current wire:** `Agente_IG_DM` → `Code in JavaScript` → `Enviar Resposta IGDM`

**New wire:**
```
Code in JavaScript
  → Detectar Handoff? IGDM  [IF: $json.handoff === true OR $json.acao === 'handoff']
    [true / handoff]  → Atualizar Status Conversa (PATCH conversations set status='waiting_human', bot_active=false)
                       → Buscar Agente Disponível1 (get_next_available_agent)
                       → Agente Encontrado?1 (IF $json is not empty)
                         [true / found]  → Atribuir Conversa ao Agente1 (assign_client_conversation)
                                          → Enviar Mensagem de Espera1 (send-message: "Você será atendido em breve por um de nossos atendentes.")
                         [false / none]  → Adicionar à Fila de Espera1 (INSERT client_queue_entries)
                                          → Enviar Mensagem de Espera1 (send-message: "Você está na fila de atendimento. Em breve um atendente entrará em contato.")
    [false / normal] → Verificar Acao IGDM  [IF $json.acao === 'responder']
                        [true]  → Enviar Resposta IGDM (existing, unchanged)
                        [false] → No-Op (ignorar)
```

---

## 11. Full Flow Diagram — IGDM Path After Changes

```
Webhook Instagram
  → Resolver Payload Meta
    → If [error?]
      → Switch [DM branch]
        → Buscar Contexto do Bot IGDM
          → Bot Ativo? IGDM
            → Buscar Perfil Meta IGDM
              → Parsear Contato IGDM
                → Criar Contato Unificado IGDM
                  → Criar Conversa Unificada IGDM
                    → Message Type1
                      → [merge] → Content Final IGDM
                        → Push Mensagem (Redis)
                          → Delay msg IGDM (5s)
                            → Get Mensagem (Redis)
                              → Filtrar Buffer
                                → Deletar Buffer (Redis)
                                  → junta_msgs3
                                    → Parsear Info IGDM
                                      → [NEW] Salvar Mensagem Inbound ──────────► client_channel_messages (inbound INSERT)
                                          → Agente_IG_DM
                                            → Code in JavaScript
                                              → [NEW] Detectar Handoff? IGDM (IF handoff=true)
                                                 │
                                                 ├─[true: handoff]─────────────────────────────────────────────────────────────┐
                                                 │  [NEW] Atualizar Status Conversa                                            │
                                                 │    (PATCH client_channel_conversations                                     │
                                                 │     status=waiting_human, bot_active=false)                                │
                                                 │      → [FILL] Buscar Agente Disponível1                                    │
                                                 │          → [FILL] Agente Encontrado?1                                      │
                                                 │            ├─[found]─→ [FILL] Atribuir Conversa ao Agente1                 │
                                                 │            │               → Enviar Mensagem de Espera1 (send-message)     │
                                                 │            └─[none]──→ [FILL] Adicionar à Fila de Espera1                  │
                                                 │                            → Enviar Mensagem de Espera1 (send-message)     │
                                                 │                                                                            │
                                                 └─[false: normal]──────────────────────────────────────────────────────────► │
                                                    [NEW] Verificar Acao IGDM (IF acao='responder')                           │
                                                      ├─[true]──→ Enviar Resposta IGDM (existing, unchanged)                  │
                                                      └─[false]─→ No-Op (ignorar)                                            │
```

---

## 12. Node Bodies — Complete HTTP Payloads

### Salvar Mensagem Inbound (new node)
```
Method: POST
URL:    {{$env.SUPABASE_URL}}/rest/v1/client_channel_messages
Headers:
  Authorization:  Bearer {{$env.SUPABASE_SERVICE_KEY}}
  apikey:         {{$env.SUPABASE_SERVICE_KEY}}
  Content-Type:   application/json
  Prefer:         return=minimal,resolution=ignore-duplicates
Body (JSON):
{
  "client_id":           "{{ $('Parsear Info IGDM').item.json.client_id }}",
  "organization_id":     "{{ $('Parsear Info IGDM').item.json.organization_id }}",
  "conversation_id":     "{{ $('Parsear Info IGDM').item.json.conversation_id }}",
  "direction":           "inbound",
  "sender_type":         "user",
  "channel_type":        "instagram_dm",
  "message_type":        "text",
  "content":             "{{ $('junta_msgs3').item.json.text }}",
  "external_message_id": "{{ $('Resolver Payload Meta').item.json.message_id }}"
}
```
> Enable `continueOnFail: true` so agent runs even if the save fails.

### Atualizar Status Conversa (new node — PATCH)
```
Method: PATCH
URL:    {{$env.SUPABASE_URL}}/rest/v1/client_channel_conversations?id=eq.{{ $('Parsear Info IGDM').item.json.conversation_id }}
Headers:
  Authorization:  Bearer {{$env.SUPABASE_SERVICE_KEY}}
  apikey:         {{$env.SUPABASE_SERVICE_KEY}}
  Content-Type:   application/json
  Prefer:         return=minimal
Body (JSON):
{
  "status":     "waiting_human",
  "bot_active": false,
  "handoff_at": "{{ new Date().toISOString() }}",
  "handoff_summary": "{{ $('Code in JavaScript').item.json.motivo }}"
}
```

### Buscar Agente Disponível1 (fill existing empty body)
```
Method: POST
URL:    {{$env.SUPABASE_URL}}/rest/v1/rpc/get_next_available_agent
Headers:
  Authorization:  Bearer {{$env.SUPABASE_SERVICE_KEY}}
  apikey:         {{$env.SUPABASE_SERVICE_KEY}}
  Content-Type:   application/json
Body (JSON):
{
  "p_client_id":    "{{ $('Parsear Info IGDM').item.json.client_id }}",
  "p_channel_type": "instagram_dm",
  "p_rule_type":    "round_robin"
}
```
> Returns raw UUID (or null). The existing `Agente Encontrado?1` check `$json.agent_id ?? $json` handles this — `$json` is the UUID itself.

### Atribuir Conversa ao Agente1 (fill existing empty body)
```
Method: POST
URL:    {{$env.SUPABASE_URL}}/rest/v1/rpc/assign_client_conversation
Headers:
  Authorization:  Bearer {{$env.SUPABASE_SERVICE_KEY}}
  apikey:         {{$env.SUPABASE_SERVICE_KEY}}
  Content-Type:   application/json
Body (JSON):
{
  "p_conversation_id": "{{ $('Parsear Info IGDM').item.json.conversation_id }}",
  "p_agent_id":        "{{ $json }}",
  "p_from_bot":        true,
  "p_reason":          "handoff instagram_dm",
  "p_summary":         "{{ $('Code in JavaScript').item.json.motivo }}"
}
```
> `$json` is the raw UUID from `get_next_available_agent`.

### Adicionar à Fila de Espera1 (fill existing empty body)
```
Method: POST
URL:    {{$env.SUPABASE_URL}}/rest/v1/client_queue_entries
Headers:
  Authorization:  Bearer {{$env.SUPABASE_SERVICE_KEY}}
  apikey:         {{$env.SUPABASE_SERVICE_KEY}}
  Content-Type:   application/json
  Prefer:         return=minimal,resolution=merge-duplicates
Body (JSON):
{
  "client_id":       "{{ $('Parsear Info IGDM').item.json.client_id }}",
  "organization_id": "{{ $('Parsear Info IGDM').item.json.organization_id }}",
  "conversation_id": "{{ $('Parsear Info IGDM').item.json.conversation_id }}",
  "channel_type":    "instagram_dm",
  "reason":          "handoff",
  "customer_intent": "{{ $('Code in JavaScript').item.json.intencao }}",
  "bot_summary":     "{{ $('Code in JavaScript').item.json.motivo }}"
}
```

### Enviar Mensagem de Espera1 (fill existing empty body — two variants)

**After agent assigned (true branch):**
```json
{
  "connection_id":    "{{ $('Parsear Info IGDM').item.json.connection_id }}",
  "organization_id":  "{{ $('Parsear Info IGDM').item.json.organization_id }}",
  "channel_type":     "instagram_dm",
  "recipient_id":     "{{ $('Parsear Info IGDM').item.json.recipient_id }}",
  "conversation_id":  "{{ $('Parsear Info IGDM').item.json.conversation_id }}",
  "client_id":        "{{ $('Parsear Info IGDM').item.json.client_id }}",
  "message_type":     "text",
  "content":          "Olá! Vou transferir você para um de nossos atendentes. Um momento! 😊"
}
```

**After queued (false branch — different node or same with different content):**
```json
{
  "connection_id":    "{{ $('Parsear Info IGDM').item.json.connection_id }}",
  "organization_id":  "{{ $('Parsear Info IGDM').item.json.organization_id }}",
  "channel_type":     "instagram_dm",
  "recipient_id":     "{{ $('Parsear Info IGDM').item.json.recipient_id }}",
  "conversation_id":  "{{ $('Parsear Info IGDM').item.json.conversation_id }}",
  "client_id":        "{{ $('Parsear Info IGDM').item.json.client_id }}",
  "message_type":     "text",
  "content":          "Você entrou na nossa fila de atendimento. Em breve um atendente entrará em contato por aqui. 🙏"
}
```

---

## 13. Verificar Acao IGDM — IF Node Config

After the handoff IF node's false branch, add:
```
Condition: $json.acao == 'responder' (string equals)
True  → Enviar Resposta IGDM (existing)
False → No-Op (new Set node, empty, name: "Ignorar DM")
```

---

## 14. Node Count Summary for Implementation

| # | Action | Node Name | Type |
|---|---|---|---|
| 1 | Add | Salvar Mensagem Inbound | httpRequest (POST) |
| 2 | Add | Detectar Handoff? IGDM | if |
| 3 | Add | Atualizar Status Conversa | httpRequest (PATCH) |
| 4 | Fill body | Buscar Agente Disponível1 | httpRequest (exists, wire to flow) |
| 5 | Fill body | Agente Encontrado?1 | if (exists, wire to flow) |
| 6 | Fill body + wire | Atribuir Conversa ao Agente1 | httpRequest (exists) |
| 7 | Fill body + wire | Adicionar à Fila de Espera1 | httpRequest (exists) |
| 8 | Fill body × 2 | Enviar Mensagem de Espera1 | httpRequest (exists, may need 2 instances) |
| 9 | Add | Verificar Acao IGDM | if |
| 10 | Add | Ignorar DM | set (no-op) |

---

## 15. Important Notes / Gotchas

1. **`content` field for inbound**: Use `$('junta_msgs3').item.json.text` — this is the joined Redis buffer output (handles multi-message batching). For single messages it equals `$('Content Final IGDM').item.json.content`. Both work.

2. **`external_message_id`**: The `Resolver Payload Meta` RPC output has a `message_id` field (from the webhook `messaging[0].message.mid`). Double-check by inspecting the RPC's return columns in `migrations/170_resolve_meta_webhook_payload.sql`.

3. **`get_next_available_agent` returns NULL**: When no agent is online, the function returns `NULL` (Postgres `NULL`, which becomes JSON `null`). The existing `Agente Encontrado?1` check `$json.agent_id ?? $json` will evaluate `null ?? null = null`, which is NOT empty — this is a **bug in the existing check**. The correct check should be: `$json !== null && $json !== ''` using the string `isNotEmpty` check on `String($json)` or change to `$json != null`.

4. **`send-message` sets `sender_type: "human"`** even for bot messages (line 476 of the Edge Function). This is a minor inconsistency but doesn't affect the task.

5. **Existing `Buscar Histórico` node** (id: `c54fc763`) queries `client_channel_messages` with `client_id=eq.{{$('ig-get-context').first().json.client_id}}`. The node name `ig-get-context` does **not exist** in this workflow — it's a stale reference from the old `n8n_instagram_agent.json`. This node is at position `[4928, 1696]` and is on the `Auto Assign Ativo?` branch, **not** in the main DM flow. It will also fail when executed because the referenced node doesn't exist. This should be updated to reference `Parsear Info IGDM` instead.

6. **Realtime UI**: `client_channel_messages` is published to `supabase_realtime` (via trigger/publication). Saving inbound messages via REST INSERT will automatically surface them in the C8 Control UI without additional work.

---

## 16. References

- Workflow file: `c:\automacoes\CRM\docs\n8n_workflows\Instagram Agent.json`
- RPC signatures: `c:\automacoes\C8 Control\migrations\107_multi_agents_c8control.sql` (lines 190–316)
- Table schemas: `c:\automacoes\C8 Control\migrations\105_channel_conversations_c8control.sql`
- Edge Function: `c:\automacoes\C8 Control\supabase\functions\send-message\index.ts` (lines 466–497)
- Queue table: `c:\automacoes\C8 Control\migrations\107_multi_agents_c8control.sql` (lines 152–185)
