# Implementation Plan — Custom Flow Per Channel

## Context

The investigation report (`flow-builder-channel-integration.md`) confirms the infrastructure is 70% ready. The `bot-router` already does keyword matching and returns `{mode:'padrao'}` on miss. The gap is that `resolve_bot_strategy` exits immediately when `bot_mode='padrao'`, never reaching the keyword check. The fix adds a **per-channel flag** `custom_flow_enabled` so the router is called conditionally from n8n, while the SQL function bypasses the global `bot_mode` gate for channels that have the flag set.

**No changes to `bot-router/router.ts`, `engine.ts`, `bank_b_full_schema.sql`, or `provision-client-db/index.ts`.**

---

## Key design decisions

- **Migration number**: 172 in C8 Control (next after 171). CRM already has migrations 172 and 173 (chatbot_flows, chatbot_flows_rpc, client_post_comments), so the mirror goes as **174** in CRM.
- **SQL approach**: The n8n workflow calls `bot-router` **only when** `custom_flow_enabled=true`. `resolve_bot_strategy` is also updated to bypass the global `bot_mode` gate for that channel — both safeguards work together.
- **n8n flow design**: New IF node inserted between `Parsear Info IGDM` → `Agente_IG_DM`. True branch calls `Buscar Configurações Flow IGDM` (already exists, just disconnected). Second IF checks `mode=flow`; true → execute actions; false → `Agente_IG_DM` (keyword miss fallback).
- **Action execution**: A new Code node maps `actions[]` to send-message payloads, forwarded by an HTTP node. This follows the same pattern as `Prepara Action IGC Flow` / `Responder Comentário IGC FP` already in the workflow.

---

- [ ] 1. **Migration 172 (C8 Control) — `c:\automacoes\C8 Control\migrations\172_custom_flow_per_channel.sql`**

      Add `custom_flow_enabled BOOLEAN NOT NULL DEFAULT false` to both channel config tables. Update all 6 related RPCs with `CREATE OR REPLACE`.

      **Tables altered (ADD COLUMN IF NOT EXISTS):**
      - `public.agent_channel_configs`
      - `public.agency_channel_configs`

      **RPCs replaced (CREATE OR REPLACE):**
      1. `upsert_agent_channel_config` — add param `p_custom_flow_enabled BOOLEAN DEFAULT false`, include in INSERT/UPDATE. New GRANT signature has 22 params.
      2. `get_agent_channel_configs` — add `'custom_flow_enabled', custom_flow_enabled` to `jsonb_build_object`.
      3. `upsert_agency_channel_config` — same as #1 for agency side. New GRANT has 22 params.
      4. `get_agency_channel_configs` — same as #2 for agency side.
      5. `resolve_bot_strategy` — add new block at the **top** of the function body (before the `agent_configs` SELECT): query `agent_channel_configs.custom_flow_enabled` for `(p_client_id, p_channel)`; if `true`, attempt channel-specific then general active flow; return `{mode:'flow', flow_id, definition}` if found, else `{mode:'padrao'}`. Existing `bot_mode` logic unchanged below.
      6. `get_bot_channel_context` — add `'custom_flow_enabled', v_client_chan.custom_flow_enabled` to `meta` block in the client path; add `'custom_flow_enabled', v_agency_chan.custom_flow_enabled` to `meta` block in the agency path. For early-return when `is_enabled=false`, add `'custom_flow_enabled', false`.

      Add: `INSERT INTO public.schema_migrations (version) VALUES ('172_custom_flow_per_channel') ON CONFLICT (version) DO NOTHING;`

      Files: `c:\automacoes\C8 Control\migrations\172_custom_flow_per_channel.sql`
      Verify: File exists, opens without SQL syntax errors (visual review). `Test-Path` returns True.

- [ ] 2. **Migration 174 (CRM mirror) — `c:\automacoes\CRM\migrations\174_custom_flow_per_channel.sql`**

      Identical to migration 172 except the `schema_migrations` version string is `'174_custom_flow_per_channel'`.

      Files: `c:\automacoes\CRM\migrations\174_custom_flow_per_channel.sql`
      Verify: `Test-Path 'c:\automacoes\CRM\migrations\174_custom_flow_per_channel.sql'` returns True. Version string differs from C8 Control file.

- [ ] 3. **Frontend — `ChatbotAgentePage.tsx`**

      **Read the full file first** (it is ~1000 lines).

      a) `ChannelConfig` interface: add `custom_flow_enabled: boolean;`
      b) `baseDefault` object: add `custom_flow_enabled: false,`
      c) `ChannelTab` component: insert a new Card **after** the first "canal ativo" Card (around line 321), **before** the Identidade SectionCard. Use the `GitBranch` icon (already imported). Card content: `flex items-center justify-between` row with label "Flow Personalizado ativo", description "Verifica keywords do flow ativo para este canal. Se nenhuma keyword bater, usa IA padrão.", and `<Switch checked={cfg.custom_flow_enabled ?? false} onCheckedChange={v => set('custom_flow_enabled', v)} />`.
      d) `saveMutation` → `upsert_agent_channel_config` RPC call: add `p_custom_flow_enabled: configs[ch].custom_flow_enabled,`
      e) `load()` → `setConfigs()` block: add `custom_flow_enabled: remote[ch].custom_flow_enabled ?? false,`

      Files: `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotAgentePage.tsx`
      Verify: `npx tsc --noEmit -p "c:\automacoes\C8 Control\tsconfig.app.json"` — zero **new** errors (pre-existing ClauseEditor.tsx error is acceptable and must be ignored).

- [ ] 4. **n8n workflow — `Instagram Agent.json`**

      **Read the file first** via `ConvertFrom-Json` to work with the actual node IDs and positions.

      **Node modifications:**

      a) **`Parsear Info IGDM`** (id `b75f3d9b-...`): in `jsCode`, add inside the returned object (after `handoff_keywords` line):
      ```
      custom_flow_enabled: meta.custom_flow_enabled ?? false,
      ```

      b) **`Buscar Configurações Flow IGDM`** (id `fab35629-...`): fix the `jsonBody` — replace the entire string with:
      ```json
      {
        "channel": "instagram_dm",
        "client_id": "{{ $('Parsear Info IGDM').first().json.client_id }}",
        "organization_id": "{{ $('Parsear Info IGDM').first().json.organization_id }}",
        "contact": {
          "external_id": "{{ $('Parsear Info IGDM').first().json.recipient_id }}",
          "name": ""
        },
        "message": {
          "text": "{{ $('Parsear Info IGDM').first().json.chatInput }}",
          "type": "text"
        },
        "timestamp": "{{ new Date().toISOString() }}"
      }
      ```

      **New nodes to add** (append to `$.nodes` array):

      c) **`IF: Custom Flow Ativo? IGDM`** — `n8n-nodes-base.if`, typeVersion 2.3, position `[4480, 160]`. Condition: `$json.custom_flow_enabled` equals (boolean) `true`. This node sits between `Parsear Info IGDM` and `Agente_IG_DM`.

      d) **`IF: Flow Personalizado? IGDM`** — `n8n-nodes-base.if`, typeVersion 2.3, position `[1808, 592]`. Condition: `$json.mode` string equals `flow`. Sits after `Buscar Configurações Flow IGDM`.

      e) **`Executar Ações Flow IGDM`** — `n8n-nodes-base.code`, typeVersion 2, position `[2080, 496]`. Maps the `actions` array from the bot-router response, filtering for `send_message` type, to send-message payloads with `connection_id`, `organization_id`, `recipient_id`, `conversation_id` from `$('Parsear Info IGDM').first().json`.

      f) **`Enviar Ação Flow IGDM`** — `n8n-nodes-base.httpRequest`, typeVersion 4.5, position `[2320, 496]`. POST `{{ $env.SUPABASE_URL }}/functions/v1/send-message` with Bearer auth (`$env.SUPABASE_SERVICE_KEY`). Sends `connection_id`, `organization_id`, `channel_type: 'instagram_dm'`, `recipient_id`, `conversation_id`, `message_type: 'text'`, `content` from `$json`.

      **Connection updates** (edit `$.connections`):

      | From | Branch | To |
      |------|--------|----|
      | `Parsear Info IGDM` | 0 (was Agente_IG_DM) | `IF: Custom Flow Ativo? IGDM` |
      | `IF: Custom Flow Ativo? IGDM` | 0 (true) | `Buscar Configurações Flow IGDM` (encoded key) |
      | `IF: Custom Flow Ativo? IGDM` | 1 (false) | `Agente_IG_DM` |
      | `Buscar Configurações Flow IGDM` | 0 (was empty) | `IF: Flow Personalizado? IGDM` |
      | `IF: Flow Personalizado? IGDM` | 0 (true, mode=flow) | `Executar Ações Flow IGDM` |
      | `IF: Flow Personalizado? IGDM` | 1 (false, keyword miss) | `Agente_IG_DM` |
      | `Executar Ações Flow IGDM` | 0 | `Enviar Ação Flow IGDM` |
      | `Enviar Ação Flow IGDM` | 0 | _(terminal — empty)_ |

      Files: `c:\automacoes\CRM\docs\n8n_workflows\Instagram Agent.json`
      Verify: `Get-Content '...\Instagram Agent.json' -Raw | ConvertFrom-Json` succeeds. Count of new nodes = 4. `Parsear Info IGDM` connection[0] points to `IF: Custom Flow Ativo? IGDM`.

- [ ] 5. **Commits**

      Commit in C8 Control:
      - `migrations/172_custom_flow_per_channel.sql`
      - `src/pages/public-dashboard/ChatbotAgentePage.tsx`

      Commit in CRM:
      - `migrations/174_custom_flow_per_channel.sql`
      - `docs/n8n_workflows/Instagram Agent.json`

      Message: `feat: custom_flow_enabled per channel — migration, UI toggle, IGDM n8n flow`

      Do not push — commit locally only.

---

## FEAT artifact location

FEAT artifacts for the restructured workflow are at:
`c:\automacoes\C8 Control\.agents\tasks\custom-flow-impl\`
- `task.json`
- `context.json`
- `features/FEAT-001.json` — Migration (DB)
- `features/FEAT-002.json` — Frontend (UI toggle)
- `features/FEAT-003.json` — n8n workflow (Instagram Agent)
