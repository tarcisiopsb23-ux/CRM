# Implementation Plan — Contact Modal (C8 Control) + n8n Branches & Summary Workflow (CRM)

Two repos. Part 1 touches `c:/automacoes/C8 Control`; Part 2 touches `c:/automacoes/CRM`. All objects referenced by the spec already exist in **Banco A** (the shared Supabase project used by both CRM and C8 Control via `@/lib/supabase`), so **no DDL is required and the Banco B sync rule is not triggered** (see “Bank model & gap” below). The user authorized pushing directly to `origin main` for both repos.

## Bank model & confirmed gap (read before implementing)

- **Banco A** (shared, `@/lib/supabase`) holds BOTH the agency tables (`omni_contacts`, `omni_contact_identities`, `omni_conversations`, `omni_messages` — renamed from `whatsapp_*` by migrations 141–143 in both repos) AND the C8 Control tenant tables (`client_channel_conversations`, `client_channel_contacts`, `client_contact_identities`, `client_channel_messages` — migration 105).
- **Existing objects (all confirmed, no DDL needed):** `omni_contacts`, `omni_contact_identities`, `omni_conversations`, `omni_messages`, `client_channel_conversations`, `clients`; RPCs `get_omni_contact_with_identities(UUID)`, `merge_omni_contacts(UUID,UUID,UUID)`, `upsert_omni_contact_identity(UUID,TEXT,TEXT,TEXT,TEXT)`, `get_online_agents_for_client(UUID)`, `assign_client_conversation(...)`. All are Banco A. `bank_b_full_schema.sql` only exists in a worktree and is unrelated to these objects.
- **Confirmed gap (Part 1):** The C8 Control inbox (`useOmnichannelInbox`) reads `client_channel_conversations`; `activeConversation.contact_id` is a `client_channel_contacts.id`. `omni_contacts` is a **separate** table not populated for tenant contacts, and `client_channel_conversations` has **no** `omni_contact_id` column. So `get_omni_contact_with_identities({ p_contact_id: contact_id })` returns `null` for every tenant conversation. The spec’s `activeConversation?.omni_contact_id ?? activeConversation?.contact_id` therefore resolves to a `client_channel_contacts.id` that is not in `omni_contacts`.
- **Resolution (documented assumption, no DDL):** the ContactSheet tries the spec’s candidate id first; if `get_omni_contact_with_identities` returns null it lazily find-or-creates the `omni_contacts` row via the existing `upsert_omni_contact_identity` RPC (using the conversation’s `channel_type` + the contact’s `external_user_id` from `client_contact_identities`). This is the only functional bridge and uses no new DDL.
- **Limitation (Part 2 summary):** `omni_conversations`/`omni_messages` currently hold the **agency** history only (tenant conversations still live in `client_channel_*`). The summary workflow (per spec, on `omni_*`) therefore summarizes agency-side history; tenant history integration awaits the broader `client_channel_* → omni_*` unification (out of scope here).

## Verification commands (implementer runs; reviewer reads evidence)

- **C8 Control** (cwd `c:/automacoes/C8 Control`): `node ./node_modules/typescript/bin/tsc -b` (type-check; `noEmit`). eslint isn’t installed without `npm install`, so lint is optional.
- **CRM** (cwd `c:/automacoes/CRM`): `node ./node_modules/typescript/bin/tsc -b` (covers `src/types/settings.ts`); plus validate the 4 workflow JSONs parse:
  `node -e "['n8n_whatsapp_agent','n8n_instagram_agent','n8n_facebook_agent','n8n_summary_agent'].forEach(f=>{JSON.parse(require('fs').readFileSync('docs/n8n_workflows/'+f+'.json','utf8')); console.log(f,'ok')})"`
- Note: workflow verification is **JSON validity + structural review**, not an n8n import (n8n isn’t available). JSON must parse and nodes/connections must be structurally consistent.

---

# PART 1 — C8 Control: ContactSheet modal + settings

Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`, `src/hooks/useOmnichannelInbox.ts`, `src/types/settings.ts`.

- [ ] **1. Add `omni_contact_id` to the `Conversation` type (optional) and `omniSummaryWebhookUrl` to `N8nConfig`.**
      In `src/hooks/useOmnichannelInbox.ts`, add `omni_contact_id?: string | null;` to the `Conversation` interface (do NOT add it to the hook’s `.select(...)` — the column doesn’t exist on `client_channel_conversations`; it stays `undefined` so the spec’s `activeConversation?.omni_contact_id` type-checks and falls back to `contact_id`). In `src/types/settings.ts`, inside `N8nConfig`, after `omniTransferWebhookUrl?: string;` add:
      `omniSummaryWebhookUrl?: string; // Workflow de resumo histórico do contato (sob demanda)`
      Files: `src/hooks/useOmnichannelInbox.ts`, `src/types/settings.ts`.
      Verify: `node ./node_modules/typescript/bin/tsc -b` in C8 Control passes.

- [ ] **2. Implement the `ContactSheet` component (in `OmnichannelInboxPage.tsx`) with the 4 sections, using the supabase client (Banco A).**
      Imports to add: `import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter } from "@/components/ui/sheet";`, `import { Label } from "@/components/ui/label";` (Dialog/Button/Input/Textarea/ScrollArea already imported). Component props: `{ contactId: string | null; channelType: string | null; clientId: string | null; organizationId: string | null; authUserId: string | null; open: boolean; onOpenChange: (v: boolean) => void; onContactChanged?: () => void; }`.
      State: `loading`, `contact` (from RPC), `identities` (array), `omniContactId` (resolved), `displayName/phone/email` (form), `clientSearch`/`clientResults`/`linkedClient`, `mergeSearch`/`mergeResults`/`mergeTarget`/`mergeConfirmOpen`.
      **On open (useEffect on [open, contactId]):** resolve + load —
      (a) `candidateId = contactId`; (b) `const { data } = await supabase.rpc('get_omni_contact_with_identities', { p_contact_id: candidateId })`; (c) if `data?.contact` → set `omniContactId = candidateId`, `contact = data.contact`, `identities = data.identities ?? []`, prefill form; (d) **else (gap)** → read the tenant identity: `supabase.from('client_contact_identities').select('external_user_id, display_name').eq('contact_id', candidateId).eq('channel_type', channelType).limit(1)`, then `const { data: oid } = await supabase.rpc('upsert_omni_contact_identity', { p_organization_id: organizationId, p_channel_type: channelType, p_external_user_id: identity.external_user_id, p_display_name: identity.display_name })`; set `omniContactId = oid`; re-run `get_omni_contact_with_identities({ p_contact_id: oid })` to populate. If no identity found either, show an empty editable form (Save will create via `upsert_omni_contact_identity` then UPDATE).
      **Section 1 — Identificação:** `Label`+`Input` for `display_name`, `phone`, `email`. Save button → `supabase.from('omni_contacts').update({ display_name, phone, email }).eq('id', omniContactId)` then toast + reload via onContactChanged. (If `omniContactId` is null because no omni_contact/identity exists, first `upsert_omni_contact_identity` to obtain an id, then UPDATE.)
      **Section 2 — Canais conectados:** list `identities` (each row: channel icon/label + `external_user_id`/`username` + an X button). X → `supabase.from('omni_contact_identities').delete().eq('id', identity.id)` then reload. Show “Nenhum canal identificado” when `identities.length === 0`.
      **Section 3 — Vínculo a cliente:** if `contact.client_id` → fetch `supabase.from('clients').select('name').eq('id', contact.client_id).maybeSingle()` and show the client name + a “Desvincular” button (`supabase.from('omni_contacts').update({ client_id: null }).eq('id', omniContactId)`). Else → an `Input` for search; on change (debounced) `supabase.from('clients').select('id, name').ilike('name', `%${q}%`).limit(10)` and render a results list (buttons, matching the existing transfer-dialog list pattern); on select → `supabase.from('omni_contacts').update({ client_id: selectedId }).eq('id', omniContactId)` then reload.
      **Section 4 — Unificar cadastros:** a yellow warning box (“Esta ação não pode ser desfeita automaticamente.”). An `Input` to search other omni_contacts: `supabase.from('omni_contacts').select('id, display_name, phone').ilike('display_name', `%${q}%`).neq('id', omniContactId).limit(10)`. On select → open a confirm `Dialog`; on confirm → `supabase.rpc('merge_omni_contacts', { p_winner_id: omniContactId, p_loser_id: selectedId, p_merged_by: authUserId })` then toast + reload.
      Wrap all 4 sections in `<Sheet open={open} onOpenChange={onOpenChange}><SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">…</SheetContent></Sheet>`.
      Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`.
      Verify: `node ./node_modules/typescript/bin/tsc -b` in C8 Control passes (no new TS errors).

- [ ] **3. Make the CenterColumn header contact name clickable and render the Sheet.**
      Add props to `CenterColumnProps`/`CenterColumn`: `organizationId?: string | null` and `authUserId?: string | null`. Add `const [contactSheetOpen, setContactSheetOpen] = useState(false)` in `CenterColumn`. In the header, change the contact-name `<span>` into a `<button type="button" onClick={() => setContactSheetOpen(true)} className="text-sm font-semibold text-foreground truncate hover:underline text-left">…</button>` (same children expression `conv.contact_name ?? conv.contact_phone ?? "Desconhecido"`). Render `<ContactSheet contactId={conv.omni_contact_id ?? conv.contact_id} channelType={conv.channel_type} clientId={clientId} organizationId={organizationId} authUserId={authUserId} open={contactSheetOpen} onOpenChange={setContactSheetOpen} onContactChanged={() => setContactSheetOpen(true)} />` inside CenterColumn’s returned fragment (after the transfer Dialog). In `OmnichannelInboxPage`, pass `organizationId={auth?.organization_id ?? null}` and `authUserId={auth?.user?.id ?? null}` to `<CenterColumn>`.
      Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`.
      Verify: `node ./node_modules/typescript/bin/tsc -b` in C8 Control passes.

# PART 2 — CRM: n8n workflow branches + summary workflow + settings

Files: `docs/n8n_workflows/n8n_whatsapp_agent.json`, `n8n_instagram_agent.json`, `n8n_facebook_agent.json`, `docs/n8n_workflows/n8n_summary_agent.json` (new), `src/types/settings.ts`.

Supabase REST pattern (already used throughout): URL `={{$env.SUPABASE_URL}}/rest/v1/<table|rpc/<name>`; headers `Authorization: =Bearer {{$env.SUPABASE_SERVICE_KEY}}`, `apikey: ={{$env.SUPABASE_SERVICE_KEY}}`, `Content-Type: application/json`; RPC = POST with `jsonBody`; table GET = `sendQuery` with `select`, filters (`<col>=eq.{{...}}`), `order`, `limit`. Connections object keys = node names; `main` is an array of output arrays.

- [ ] **4. Add `omniSummaryWebhookUrl` to `N8nConfig` in CRM.**
      In `src/types/settings.ts`, after `omniTransferWebhookUrl?: string;` add:
      `omniSummaryWebhookUrl?: string; // Workflow de resumo histórico do contato (sob demanda)`
      Files: `src/types/settings.ts`.
      Verify: `node ./node_modules/typescript/bin/tsc -b` in CRM passes.

- [ ] **5. For EACH of the 3 channel workflows: extend the “Extrair Campos” node, insert the event_type Switch after it, and add the handoff/outbound/resolved branches.**
      Per-channel extract node + its current successor: WhatsApp `wa-extract` (“Extrair Campos WhatsApp”) → `wa-get-context`; Instagram `ig-extract` (“Extrair Campos Instagram”) → `ig-lookup-connection`; Facebook `fb-extract` (“Extrair Campos Facebook”) → `fb-lookup-connection`.
      (a) **Extend the extract node’s `values.string`** with 4 fields (safe for non-Meta payloads): `event_type` = `={{$json.event_type ?? 'message_inbound'}}`, `conversation_id` = `={{$json.conversation_id ?? ''}}`, `client_id` = `={{$json.client_id ?? ''}}`, `fallback_assign_after_mins` = `={{$json.fallback_assign_after_mins}}`. Also wrap the existing Meta-path expressions with optional chaining + `?? ''` (e.g. WhatsApp `from` → `={{$json.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.from ?? ''}}`) so handoff/outbound/resolved payloads (which have no `entry`) don’t throw.
      (b) **Insert a Switch node** after the extract node: id `<ch>-switch`, name “Rotear por event_type”, type `n8n-nodes-base.switch`. Parameters: `routing` array with 4 outputs (outputIndex 0..3) each comparing `={{$json.event_type}}` `equal` to `message_inbound` / `handoff_requested` / `message_outbound` / `conversation_resolved`; `fallbackOutput` 0. Re-wire: delete the extract→successor edge; add extract→switch; switch output 0 (message_inbound) → existing successor (`wa-get-context`/`ig-lookup-connection`/`fb-lookup-connection`); switch output 1 → `<ch>-hf-wait`; output 2 → `<ch>-out-log`; output 3 → `<ch>-resolved-placeholder`.
      (c) **message_outbound branch:** `<ch>-out-log` Set node, `values.string`: `[{name:"status", value:"outbound_logged"}, {name:"conversation_id", value:"={{$json.conversation_id}}"}]` — no downstream connection (end).
      (d) **conversation_resolved branch:** `<ch>-resolved-placeholder` Set node, `values.string`: `[{name:"status", value:"resolved_placeholder"}]` — no downstream connection.
      Files: `docs/n8n_workflows/n8n_whatsapp_agent.json`, `n8n_instagram_agent.json`, `n8n_facebook_agent.json`.
      Verify: the 4-JSON `node -e` parse command (above) prints `ok` for the 3 modified files.

- [ ] **6. Add the `handoff_requested` branch (6 nodes, prefix `<ch>-hf-*`) to each of the 3 workflows.**
      Use node references to the channel extract node (e.g. `$('wa-extract').first().json.X`) for `conversation_id`/`client_id`/`fallback_assign_after_mins` throughout — `$json` is overwritten by the GET in step 2, so do NOT rely on `$json.client_id`/`$json.conversation_id` after that.
      1. `<ch>-hf-wait` — Wait node (`n8n-nodes-base.wait`), “After time interval”: `amount` = `={{$('wa-extract').first().json.fallback_assign_after_mins ?? 2}}`, `unit` = `minutes`. (Use `$('ig-extract')`/`$('fb-extract')` for the other channels.)
      2. `<ch>-hf-get-conv` — HTTPRequest GET `={{$env.SUPABASE_URL}}/rest/v1/client_channel_conversations`; query `id=eq.{{$('wa-extract').first().json.conversation_id}}`, `select=assigned_agent_id`, `limit=1`; headers Authorization + apikey.
      3. `<ch>-hf-if-assigned` — IF node, condition string `={{$json[0].assigned_agent_id ?? $json.assigned_agent_id}}` `isNotEmpty`. true output → no successor (manually assumed = end). false output → `<ch>-hf-get-online`.
      4. `<ch>-hf-get-online` — HTTPRequest POST `={{$env.SUPABASE_URL}}/rest/v1/rpc/get_online_agents_for_client`; `jsonBody` `={"p_client_id": "{{$('wa-extract').first().json.client_id}}"`; headers Authorization + apikey + Content-Type.
      5. `<ch>-hf-if-online` — IF node, condition `={{$json}}` `isNotEmpty` (or `$json.length > 0`). true → `<ch>-hf-assign`; false → `<ch>-hf-noagent`.
      6a. `<ch>-hf-assign` — HTTPRequest POST `={{$env.SUPABASE_URL}}/rest/v1/rpc/assign_client_conversation`; `jsonBody` `={"p_conversation_id": "{{$('wa-extract').first().json.conversation_id}}", "p_agent_id": "={{$json[0].agent_id}}", "p_from_bot": false}`; headers Authorization + apikey + Content-Type. (No downstream — end.)
      6b. `<ch>-hf-noagent` — Set node, `values.string`: `[{name:"status", value:"no_online_agent"}]`. (No downstream — conversation stays in queue.)
      Connections: `hf-wait`→`hf-get-conv`→`hf-if-assigned`→(false)`hf-get-online`→`hf-if-online`→(true)`hf-assign` / (false)`hf-noagent`.
      Files: the 3 workflow JSONs.
      Verify: 4-JSON parse command prints `ok` for all 3.

- [ ] **7. Create `docs/n8n_workflows/n8n_summary_agent.json` with these 10 nodes (linear chain + parallel ack).**
      1. `summary-webhook` — webhook, `{ path: "omni-summary", httpMethod: "POST", responseMode: "responseNode" }`.
      2. `summary-respond-200` — respondToWebhook, `{ responseCode: 200, responseBody: "{\"ok\":true,\"message\":\"processing\"}" }`.
      3. `summary-fetch-contact` — HTTPRequest POST `={{$env.SUPABASE_URL}}/rest/v1/rpc/get_omni_contact_with_identities`; `jsonBody` `={"p_contact_id": "{{$json.contact_id}}"}`; headers Authorization+apikey+Content-Type.
      4. `summary-fetch-conversations` — HTTPRequest GET `={{$env.SUPABASE_URL}}/rest/v1/omni_conversations`; query `omni_contact_id=eq.{{$('summary-webhook').first().json.contact_id}}`, `select=id,omni_status,last_message_at,created_at`, `order=last_message_at.desc`, `limit=10`; headers Authorization+apikey. (Use the webhook node ref for `contact_id` — `$json` was overwritten by fetch-contact.)
      5. `summary-fetch-messages` — HTTPRequest GET `={{$env.SUPABASE_URL}}/rest/v1/omni_messages`; query `conversation_id=eq.{{$('summary-fetch-conversations').first().json.id}}`, `select=sender_type,content,created_at`, `order=created_at.desc`, `limit=50`; headers Authorization+apikey.
      6. `summary-build-prompt` — Set node; `values.string`: `{ name:"system_prompt", value:"Você é um assistente que resume o histórico de atendimento omnichannel de um contato. Produza um JSON com 'history_summary' (resumo do histórico) e 'last_attendance_summary' (resumo do último atendimento)." }` and `{ name:"user_content", value:"={{JSON.stringify({contact: $('summary-fetch-contact').first().json, conversations: $('summary-fetch-conversations').all().map(c=>c.json), messages: $('summary-fetch-messages').all().map(m=>m.json)})}}" }`.
      7. `summary-openai` — HTTPRequest POST `https://api.openai.com/v1/chat/completions`; headers `Authorization: =Bearer {{$env.OPENAI_API_KEY}}`, `Content-Type: application/json`; `jsonBody` `={"model":"gpt-4o-mini","response_format":{"type":"json_object"},"messages":[{"role":"system","content":"={{$json.system_prompt}}"},{"role":"user","content":"={{$json.user_content}}"}]}`.
      8. `summary-parse` — Set node; `values.string`: `{ name:"last_summary", value:"={{$json.choices[0].message.content}}" }`, `{ name:"contact_id", value:"={{$('summary-webhook').first().json.contact_id}}" }`.
      9. `summary-save` — HTTPRequest PATCH `={{$env.SUPABASE_URL}}/rest/v1/omni_contacts`; query `id=eq.{{$('summary-webhook').first().json.contact_id}}`; headers Authorization+apikey+Content-Type+`Prefer: return=minimal`; `jsonBody` `={"metadata":{"last_summary":"={{$json.last_summary}}","last_summary_at":"={{$now}}"}}`.
      10. `summary-respond-result` — respondToWebhook, `{ responseCode: 200, responseBody: "={{$json.last_summary}}" }`.
      Connections: `summary-webhook` → `[summary-respond-200, summary-fetch-contact]`; `summary-fetch-contact`→`summary-fetch-conversations`→`summary-fetch-messages`→`summary-build-prompt`→`summary-openai`→`summary-parse`→`summary-save`→`summary-respond-result`. Include `"settings": {"executionOrder":"v1"}` and top-level `name`/`description`.
      Note: the spec mandates two respondToWebhook nodes; with `responseMode=responseNode` n8n sends the HTTP response on the first respond that executes (the immediate ack), and `summary-save` persists the result to `omni_contacts.metadata` for later retrieval — tune at deployment if a synchronous result is required.
      Files: `docs/n8n_workflows/n8n_summary_agent.json`.
      Verify: 4-JSON parse command prints `n8n_summary_agent ok`.

## Commits (user authorized push to origin main)

- C8 Control (cwd `c:/automacoes/C8 Control`): `git add src/pages/public-dashboard/OmnichannelInboxPage.tsx src/hooks/useOmnichannelInbox.ts src/types/settings.ts && git commit -m "feat: ContactSheet modal + omniSummaryWebhookUrl" && git push origin main` → report SHA.
- CRM (cwd `c:/automacoes/CRM`): `git add docs/n8n_workflows/ src/types/settings.ts && git commit -m "feat: branches handoff/outbound/resolved nos workflows n8n + workflow de resumo + omniSummaryWebhookUrl" && git push origin main` → report SHA.

## Banco B sync — not triggered

All DDL objects the task references already exist in Banco A (migrations 105/107/141–143 in both repos). No Banco B (per-client) DDL is created or altered, so `migrations/bank_b_full_schema.sql`, `supabase/functions/provision-client-db/index.ts`, and the `schema_migrations` version do NOT need updating for this task.
