# Implementation Plan — Chatbot Flow Builder Fase 1

**Repo:** `c:\automacoes\C8 Control`  
**Derived from:** `.agents/tasks/chatbot-flow-builder-design.md` (approved)  
**Target files:** 3 migrations + 6 Edge Function TypeScript files = 9 files total

---

## Discovered facts (grounded in code read)

### Updated-at trigger function name
`update_updated_at_column()` — defined in `migrations/003_marketing_tables.sql`, used consistently in all recent migrations (104+). Pattern in migration 154 (most recent):
```sql
DROP TRIGGER IF EXISTS trg_acc_updated_at ON public.agent_channel_configs;
CREATE TRIGGER trg_acc_updated_at
  BEFORE UPDATE ON public.agent_channel_configs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
```
Use `EXECUTE FUNCTION` (not `EXECUTE PROCEDURE`).

### Next migration number
Last migration: `154_agent_channel_configs.sql`. Next numbers 155, 156, 157 do **not** exist. ✓

### bot-router Edge Function
Does **not** exist yet — `supabase/functions/bot-router/` directory is absent. ✓

### CORS headers (exact pattern from `meta-webhook-client/index.ts`)
```typescript
const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-hub-signature-256",
};
```
For `bot-router`, `x-hub-signature-256` is not needed (no HMAC verification). Use:
```typescript
const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization",
};
```

### Supabase client pattern (from `meta-webhook-client/index.ts`)
```typescript
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// ...
const admin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
```
Use `SUPABASE_SERVICE_ROLE_KEY` (not `SERVICE_KEY`).

### _shared directory
Only `emailTemplate.ts` and `jwt.ts` exist. No `cors.ts` or `supabase.ts`. All CORS headers must be inlined in `bot-router/index.ts`.

### RLS function
`get_user_organization_id()` — used consistently in migrations 104+ (confirmed in 154). Use this exact name.

### schema_migrations pattern
```sql
INSERT INTO public.schema_migrations (version)
VALUES ('155_bot_mode_toggle')
ON CONFLICT (version) DO NOTHING;
```

### condition operators — design doc vs. task spec reconciliation
The design doc uses `eq, not_eq, contains, starts_with, regex, gt, lt, is_empty, is_not_empty`.  
The task spec for `nodes.ts` uses `equals, not_equals, contains, not_contains, starts_with, ends_with, is_empty, is_not_empty, regex_match`.  
**Decision:** implement the task spec's operator names (they are more explicit and match the `types.ts` `NodeData` that will be set by the builder). The design doc's operators are design-level names only.

### upsert_flow_state — ON CONFLICT strategy
The design spec says "ON CONFLICT (id) DO UPDATE" but `id` is the PK (UUID) — inserting with `p_id IS NULL` means there is no conflict possible on id. Use INSERT RETURNING id when p_id IS NULL; use UPDATE WHERE id = p_id when p_id is NOT NULL. Do not use ON CONFLICT here — just a branching IF.

### contact identity resolution in router.ts
The webhook already calls `upsert_omni_contact_identity` (seen in `meta-webhook-client/index.ts`). The router must resolve `contact_id` from `omni_contacts` via RPC `upsert_omni_contact_identity` which returns `JSONB { contact_id, identity_id, ... }` (changed in migration 149, confirmed in code comment in `meta-webhook-client/index.ts`).

---

## Gotchas

1. **`uq_cf_active_general` / `uq_cf_active_channel`** are UNIQUE INDEXES, not UNIQUE CONSTRAINTs — use `CREATE UNIQUE INDEX IF NOT EXISTS`, not `ADD CONSTRAINT`.

2. **`contact_flow_state.status` default** — the design doc says `DEFAULT 'running'` but the task spec lists `NOT NULL` without a default. Add `DEFAULT 'running'` to be consistent with the design and because insert will always set it.

3. **`question` node — "is resuming" detection** — the engine passes `state.current_node_id` into `executeNode`. A question node is resuming when `state.current_node_id === node.id` AND there is an incoming message. The engine must pass this context. In practice: when `executeFlow` is called to resume, `state.current_node_id` is already that node. The engine starts by calling `executeNode` directly on that node; the `question` handler checks if `incomingHandle === 'answer'` (set by the router before calling `executeFlow` in resume path) to distinguish first-pass from resume.

4. **`send_buttons` fallback handle** — when `wait_for_reply=true` and the user sends free text instead of clicking a button, `message.payload` will be empty/null. The router sets `incomingHandle` to `'btn_0'` as fallback. Document this in `router.ts`.

5. **`go_to_flow` depth counter** — `executeFlow` receives a `depth` parameter (default 0). When calling `executeFlow` recursively from `go_to_flow` inside `nodes.ts`, pass `depth + 1`. The `supabaseClient` must also be threaded down through `executeNode` → `go_to_flow` path. Pass it as a parameter to `executeNode`.

6. **Migration 155 has no trigger**, no new table — just two `ALTER TABLE ADD COLUMN IF NOT EXISTS` statements. Short file.

7. **`resolve_bot_strategy` returns `definition` in design doc (Seção 2d) but NOT in the task spec**. The task spec says return `{"mode":"flow","flow_id":"<uuid>","definition":<jsonb>}`. The router then uses `definition` directly without a second query. Follow the task spec — include `definition` in the RPC return.

8. **`expire_flow_states` grant** — granted to `service_role, authenticated`. The `authenticated` grant allows calling from a cron-like frontend admin action if needed.

9. **No `deno.json` / `import_map.json` needed** — all other Edge Functions import directly via `https://esm.sh/` URLs without a local import map file. Follow the same pattern.

---

## Implementation order

Files must be created in this exact dependency order:

```
1. migrations/155_bot_mode_toggle.sql        (no deps)
2. migrations/156_chatbot_flows.sql          (depends on agent_configs columns from 155 for FK logic — actually independent, but creates chatbot_flows table needed by 157)
3. migrations/157_contact_flow_state.sql     (depends on chatbot_flows from 156)
4. supabase/functions/bot-router/types.ts    (no deps, just type definitions)
5. supabase/functions/bot-router/variables.ts (depends on types.ts)
6. supabase/functions/bot-router/nodes.ts    (depends on types.ts + variables.ts)
7. supabase/functions/bot-router/engine.ts   (depends on types.ts + nodes.ts)
8. supabase/functions/bot-router/router.ts   (depends on types.ts + engine.ts)
9. supabase/functions/bot-router/index.ts    (depends on router.ts, types.ts)
```

---

## Checklist of 9 files

- [ ] `migrations/155_bot_mode_toggle.sql`
- [ ] `migrations/156_chatbot_flows.sql`
- [ ] `migrations/157_contact_flow_state.sql`
- [ ] `supabase/functions/bot-router/types.ts`
- [ ] `supabase/functions/bot-router/variables.ts`
- [ ] `supabase/functions/bot-router/nodes.ts`
- [ ] `supabase/functions/bot-router/engine.ts`
- [ ] `supabase/functions/bot-router/router.ts`
- [ ] `supabase/functions/bot-router/index.ts`

---

## Plan items

- [ ] 1. Create `migrations/155_bot_mode_toggle.sql`
      Add `bot_mode` and `bot_mode_per_channel` columns to `agent_configs`. Short migration: two `ADD COLUMN IF NOT EXISTS` + two `COMMENT ON COLUMN` + `schema_migrations` insert. No trigger, no new table, no RLS needed.
      Files: `c:\automacoes\C8 Control\migrations\155_bot_mode_toggle.sql`
      Verify: Apply to Supabase SQL editor → `SELECT bot_mode, bot_mode_per_channel FROM agent_configs LIMIT 1;` returns `n8n` and `{}`. No error on re-run (idempotent via `IF NOT EXISTS` and `ON CONFLICT`).

- [ ] 2. Create `migrations/156_chatbot_flows.sql`
      Create the `chatbot_flows` table with:
      - All columns per spec (id, organization_id, client_id, name, description, scope, channel_type, definition, version, status, default_timeout_hours, created_at, updated_at).
      - `CONSTRAINT chk_scope_channel` — NOTE: the table already has a `CHECK` on scope and channel_type individually; the cross-column constraint must be named separately.
      - Trigger `trg_chatbot_flows_updated_at` → `update_updated_at_column()`.
      - `CREATE UNIQUE INDEX IF NOT EXISTS uq_cf_active_general ON public.chatbot_flows(client_id) WHERE (scope='general' AND status='active')`.
      - `CREATE UNIQUE INDEX IF NOT EXISTS uq_cf_active_channel ON public.chatbot_flows(client_id, channel_type) WHERE (scope='channel' AND status='active')`.
      - Regular indexes: `idx_cf_client_status`, `idx_cf_client_scope_channel`.
      - RLS enable + policy `"cf_auth"` using `get_user_organization_id()`.
      - `GRANT SELECT,INSERT,UPDATE,DELETE TO authenticated; GRANT ALL TO service_role`.
      - `schema_migrations` insert.
      Files: `c:\automacoes\C8 Control\migrations\156_chatbot_flows.sql`
      Verify: Apply to Supabase SQL editor → `\d chatbot_flows` shows all columns and constraints. Re-run produces no error.

- [ ] 3. Create `migrations/157_contact_flow_state.sql`
      Create the `contact_flow_state` table + 4 RPCs.

      **Table:**
      - All columns per spec (id, organization_id, client_id, contact_id → `omni_contacts`, flow_id → `chatbot_flows`, current_node_id, variables, status `DEFAULT 'running'`, channel, expires_at, created_at, updated_at).
      - Trigger `trg_cfs_updated_at` → `update_updated_at_column()`.
      - `CREATE UNIQUE INDEX IF NOT EXISTS uq_cfs_active ON public.contact_flow_state(client_id, contact_id, channel) WHERE (status IN ('running','waiting'))`.
      - Regular indexes: `idx_cfs_lookup ON (client_id, contact_id, channel)`, `idx_cfs_expires ON (expires_at) WHERE (status='waiting')`.
      - RLS enable + policy `"cfs_auth"`.
      - `GRANT SELECT TO authenticated; GRANT ALL TO service_role`.

      **RPC 1 — `resolve_bot_strategy(p_client_id UUID, p_channel TEXT) RETURNS JSONB SECURITY DEFINER`:**
      - Reads `bot_mode`, `bot_mode_per_channel` from `agent_configs WHERE client_id = p_client_id`.
      - Effective mode = `COALESCE(bot_mode_per_channel->>p_channel, bot_mode, 'n8n')`.
      - If mode = `'n8n'`: `RETURN '{"mode":"n8n"}'::jsonb`.
      - If mode = `'flow'`: search channel-specific active flow, then general active flow.
        - Found: `RETURN jsonb_build_object('mode','flow','flow_id',v_flow.id,'definition',v_flow.definition)`.
        - Not found: `RETURN '{"mode":"n8n"}'::jsonb` (no active flow = fallback).
      - `GRANT EXECUTE TO service_role` only.

      **RPC 2 — `get_active_flow_state(p_client_id UUID, p_contact_id UUID, p_channel TEXT) RETURNS SETOF contact_flow_state SECURITY DEFINER`:**
      - `SELECT * FROM contact_flow_state WHERE client_id=p_client_id AND contact_id=p_contact_id AND channel=p_channel AND status IN ('running','waiting') LIMIT 1`.
      - `GRANT EXECUTE TO service_role`.

      **RPC 3 — `upsert_flow_state(p_id UUID, p_organization_id UUID, p_client_id UUID, p_contact_id UUID, p_flow_id UUID, p_current_node_id TEXT, p_variables JSONB, p_status TEXT, p_channel TEXT, p_expires_at TIMESTAMPTZ) RETURNS UUID SECURITY DEFINER`:**
      - `IF p_id IS NULL THEN INSERT ... RETURNING id INTO v_id; ELSE UPDATE ... WHERE id = p_id RETURNING id INTO v_id; END IF; RETURN v_id;`
      - `GRANT EXECUTE TO service_role`.

      **RPC 4 — `expire_flow_states() RETURNS INTEGER SECURITY DEFINER`:**
      - `UPDATE contact_flow_state SET status='expired', updated_at=now() WHERE status='waiting' AND expires_at < now(); GET DIAGNOSTICS v_count = ROW_COUNT; RETURN v_count;`
      - `GRANT EXECUTE TO service_role, authenticated`.

      `schema_migrations` insert at end.
      Files: `c:\automacoes\C8 Control\migrations\157_contact_flow_state.sql`
      Verify: Apply to Supabase SQL editor → all 4 functions visible in `pg_proc`. Re-run produces no error.

- [ ] 4. Create `supabase/functions/bot-router/types.ts`
      Pure TypeScript type definitions as specified. No imports needed. Includes: `MatchType`, `NodeType`, `ActionType`, `FlowStatus`, `StateStatus`, `BotMode`, `ChannelType`, `NodeData`, `FlowNode`, `FlowEdge`, `FlowDefinition`, `ContactData`, `IncomingMessage`, `RouterRequest`, `Action`, `RouterResponse`, `FlowState`, `NodeResult`.
      Files: `c:\automacoes\C8 Control\supabase\functions\bot-router\types.ts`
      Verify: No separate test — correctness verified when `nodes.ts` and `router.ts` compile without type errors (Deno check in item 9).

- [ ] 5. Create `supabase/functions/bot-router/variables.ts`
      Single exported function `resolveVariables(template: string, variables: Record<string,string>, contact: ContactData): string`. Import `ContactData` from `./types.ts`. Implements five regex replacements per spec.
      Files: `c:\automacoes\C8 Control\supabase\functions\bot-router\variables.ts`
      Verify: Type check in item 9.

- [ ] 6. Create `supabase/functions/bot-router/nodes.ts`
      Exported function `executeNode(node: FlowNode, state: FlowState, message: IncomingMessage, incomingHandle: string | undefined, contact: ContactData, supabaseClient: SupabaseClient, depth: number): Promise<NodeResult>`.
      Implement switch on `node.type`:
      - `trigger_keyword`: return `{ actions: [] }` (never called by motor).
      - `send_message`: push `{type:'send_text', text: resolveVariables(...)}`, nextNodeId via `getNextNodeId(edges, node.id)`. **Note:** `nodes.ts` does not have access to `edges` — `getNextNodeId` must be moved here or `edges` must be passed in. Decision: add `edges: FlowEdge[]` as a parameter to `executeNode`. The engine passes `flow.edges`.
      - `send_buttons`: push `{type:'send_buttons', text, buttons}`; if `wait_for_reply=true` set `wait=true`; else advance via `btn_0`; on resume (`incomingHandle` set) use it for routing, fallback to `'btn_0'` if not found.
      - `question`: if NOT resuming (current_node_id ≠ node.id OR no incomingHandle): push send_text, set `wait=true`; if resuming (`incomingHandle === 'answer'`): `state.variables[data.save_response_to] = message.text`, nextNodeId via `getNextNodeId`.
      - `condition`: resolve left via `resolveVariables`, evaluate operator, nextNodeId = `'yes'` or `'no'` handle.
      - `send_document`: push `{type:'send_document', url, filename, caption}`, nextNodeId.
      - `set_variable`: mutate `state.variables[data.variable]`, nextNodeId.
      - `go_to_flow`: check depth >= 5 → return `{actions:[], done:true}`; else mark state completed via `supabaseClient.rpc('upsert_flow_state', ...)`, fetch target flow, execute recursively (call `executeFlow` from engine — circular dep). **Resolution:** import `executeFlow` from `./engine.ts` in `nodes.ts`; `engine.ts` imports `executeNode` from `nodes.ts`. This is a circular import. **Resolution:** move `getNextNodeId` helper to `nodes.ts` and accept `edges` as parameter; for `go_to_flow` recursion, accept `executeFlowFn` as a callback parameter passed from engine.
      Files: `c:\automacoes\C8 Control\supabase\functions\bot-router\nodes.ts`
      Verify: Type check in item 9.

- [ ] 7. Create `supabase/functions/bot-router/engine.ts`
      Exported function `executeFlow(flow: {definition: FlowDefinition, default_timeout_hours: number}, state: FlowState, message: IncomingMessage, contact: ContactData, supabaseClient: SupabaseClient, depth: number = 0): Promise<Action[]>`.
      - `MAX_HOPS = 50`.
      - Loop: find node → `executeNode(node, state, message, currentHandle, contact, edges, supabaseClient, depth, executeFlow)` → collect actions.
      - if `result.wait`: call `supabaseClient.rpc('upsert_flow_state', {..., status:'waiting', current_node_id: node.id, expires_at: addHours(now, flow.default_timeout_hours)})`, return actions.
      - if `result.done || !result.nextNodeId`: call upsert with `status:'completed'`, return actions.
      - advance `current_node_id`, clear `currentHandle`.
      - if `hopCount >= MAX_HOPS`: upsert `status:'error'`, return `[]`.
      - Helper `addHours(hours: number): string` — returns ISO string of `now + hours * 3600000`.
      - Helper `upsertState(supabase, state, status, nodeId?)` — calls `supabase.rpc('upsert_flow_state', {...})`.
      Files: `c:\automacoes\C8 Control\supabase\functions\bot-router\engine.ts`
      Verify: Type check in item 9.

- [ ] 8. Create `supabase/functions/bot-router/router.ts`
      Exported function `resolveAndExecute(req: RouterRequest, supabaseClient: SupabaseClient): Promise<RouterResponse>`.
      Wraps entire body in try/catch → on any error return `{mode:'n8n', error: e.message}`.
      Steps per design + task spec:
      1. Validate required fields (`client_id`, `organization_id`, `channel`, `contact.external_id`). Throw on missing.
      2. `supabaseClient.rpc('resolve_bot_strategy', {p_client_id, p_channel})` → if `mode === 'n8n'` return `{mode:'n8n'}`.
      3. Resolve `contact_id`: `supabaseClient.rpc('upsert_omni_contact_identity', {p_organization_id, p_channel_type: channel, p_external_user_id: contact.external_id, p_display_name: contact.name ?? null, p_username: contact.name ?? null})` → extract `contact_id` from JSONB result.
      4. `supabaseClient.rpc('get_active_flow_state', {p_client_id, p_contact_id: contactId, p_channel})` → `stateRow`.
      5. Determine `startNodeId` and `incomingHandle`:
         - If `stateRow` exists and `status === 'waiting'`:
           - Check expiry: `new Date(stateRow.expires_at) < new Date()` → mark expired via `upsert_flow_state(p_id=stateRow.id, ..., status='expired')`, treat as null state.
           - Else: set `startNodeId = stateRow.current_node_id`, set `incomingHandle`:
             - If `message.type === 'button_reply'`: `incomingHandle = message.payload ?? 'btn_0'`.
             - Else: `incomingHandle = 'answer'` (for `question` node resume).
         - If no active state (null or just-expired):
           - Fetch `flow.definition` from `strategy.definition` (already returned by `resolve_bot_strategy`).
           - Find `trigger_keyword` nodes, test `matchKeyword(message.text, triggerNode)` for each.
           - If no match → return `{mode:'n8n'}`.
           - If match → `startNodeId = getNextNodeId(flow.definition.edges, triggerNode.id)`.
           - Create initial state: `supabaseClient.rpc('upsert_flow_state', {p_id: null, ..., status:'running', current_node_id: startNodeId, variables: '{}', ...})`.
           - Fetch the new state id from return value.
      6. Build `FlowState` object and call `executeFlow(flow, state, message, contact, supabaseClient, 0)`.
      7. If `actions.length === 0` → return `{mode:'n8n'}`.
      8. Return `{mode:'flow', actions}`.

      `matchKeyword(text, node)` helper: implements `exact/contains/starts_with/regex` matching, case-insensitive, for any keyword in `node.data.keywords`.
      `getNextNodeId` also imported/defined here for trigger-edge lookup.
      Files: `c:\automacoes\C8 Control\supabase\functions\bot-router\router.ts`
      Verify: Type check in item 9.

- [ ] 9. Create `supabase/functions/bot-router/index.ts`
      Deno `serve` handler:
      ```typescript
      import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
      import { resolveAndExecute } from "./router.ts";
      import type { RouterRequest } from "./types.ts";
      ```
      - `OPTIONS` → `new Response("ok", { headers: corsHeaders, status: 204 })`.
      - `GET` → `json({status:'ok'})` 200 (health check).
      - `POST`:
        - Check `Content-Type: application/json` header → 400 if missing.
        - Parse body; catch JSON error → 400.
        - Cast to `RouterRequest`.
        - `const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { autoRefreshToken: false, persistSession: false } })`.
        - `const result = await resolveAndExecute(req, supabase)`.
        - Return `json(result)`.
      - Any other method → 405.
      - `json(body, status)` helper spreads `corsHeaders` + sets `Content-Type: application/json`.
      - CORS headers: `Access-Control-Allow-Origin: *`, `Methods: GET, POST, OPTIONS`, `Headers: content-type, authorization`.
      Files: `c:\automacoes\C8 Control\supabase\functions\bot-router\index.ts`
      Verify: `deno check supabase/functions/bot-router/index.ts` (run from repo root, requires Deno installed) — no type errors. If Deno is not installed locally, verify by deploying to Supabase and confirming `GET /functions/v1/bot-router` returns `{"status":"ok"}`.

---

## Circular dependency resolution for `go_to_flow`

`nodes.ts` needs to call `executeFlow` (from `engine.ts`), but `engine.ts` imports `executeNode` from `nodes.ts`. To break the cycle:

**Approach:** Pass `executeFlow` as a callback into `executeNode` via the function signature:
```typescript
// nodes.ts
export async function executeNode(
  node: FlowNode,
  edges: FlowEdge[],
  state: FlowState,
  message: IncomingMessage,
  incomingHandle: string | undefined,
  contact: ContactData,
  supabaseClient: SupabaseClient,
  depth: number,
  executeFlowFn: (flow: any, state: FlowState, message: IncomingMessage, contact: ContactData, supabase: any, depth: number) => Promise<Action[]>
): Promise<NodeResult>
```

`engine.ts` passes `executeFlow` itself as the last argument when calling `executeNode`. This avoids circular ES module imports entirely.

---

## Migration idempotency summary

| File | Idempotency mechanism |
|---|---|
| 155 | `ADD COLUMN IF NOT EXISTS` × 2; `ON CONFLICT DO NOTHING` |
| 156 | `CREATE TABLE IF NOT EXISTS`; `DROP TRIGGER IF EXISTS` before create; `CREATE INDEX IF NOT EXISTS` × 4; `DROP POLICY IF EXISTS` before create; `ON CONFLICT DO NOTHING` |
| 157 | Same pattern as 156 for table + indexes + policy; `CREATE OR REPLACE FUNCTION` × 4; `ON CONFLICT DO NOTHING` |

All three migrations can be re-applied to an already-migrated database without error.
