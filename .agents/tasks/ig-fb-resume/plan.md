# Resume Plan — Instagram & Facebook Profile Enrichment + Auto-Merge

Source of truth: `c:\automacoes\C8 Control\.agents\tasks\ig-fb-enrichment-design.md` (APPROVED v1.2).
Investigation: `c:\automacoes\C8 Control\.agents\tasks\igsid-profile-rpc-investigation.md`.

## State confirmed during exploration (do NOT redo)

- **Migrations exist in BOTH repos** (`c:\automacoes\C8 Control\migrations\` and `c:\automacoes\CRM\migrations\`):
  `162_contact_profile_pic.sql`, `164_upsert_with_profile_pic.sql`, `165_auto_merge_instagram_contacts.sql`.
- **Edge Function exists in BOTH repos**: `supabase\functions\get-meta-profile\index.ts`. It returns for Facebook
  `{ channel, user_id, first_name, last_name, name (= first_name + " " + last_name, composed server-side), profile_pic }`,
  and for Instagram `{ channel, user_id, name, username, profile_pic, follower_count, is_user_follow_business, is_business_follow_user }`.
  Soft failures return 200 with an `error` field.
- **Instagram n8n workflow** `c:\automacoes\CRM\docs\n8n_workflows\n8n_instagram_agent.json` is VALID JSON and already
  contains the full enrichment sub-flow (committed, 800a07c). It is the reference pattern. Its wiring:
  `ig-get-ai-settings → ig-montar-contexto → ig-if-dm →(DM) ig-fetch-profile → ig-if-profile-ok →(ok) ig-enrich-client-contact → ig-enrich-omni-contact → ig-if-bot-active; (comment) ig-enrich-client-contact-comment → ig-enrich-omni-contact-comment → ig-if-bot-active`.
- **Facebook n8n workflow** `c:\automacoes\CRM\docs\n8n_workflows\n8n_facebook_agent.json` EXISTS but is **INVALID JSON**
  (`ConvertFrom-Json` fails at char 4790). Root cause: the `fb-get-ai-settings` node object is missing its opening
  `{`, `"id": "fb-get-ai-settings"`, and `"name"` (the node starts directly with `"type": "n8n-nodes-base.httpRequest"`
  after `fb-get-context`'s closing `},`). Additionally the `connections` block references a `fb-lookup-connection` node
  that is NOT defined in the `nodes` array — a pre-existing latent defect identical to the Instagram agent's
  `ig-lookup-connection` (also referenced-but-undefined). This file must be reconstructed as valid JSON before
  enrichment can be appended.
- **meta-webhook-client** (`supabase\functions\meta-webhook-client\index.ts`, identical in both repos) dispatches to the
  n8n webhook a **flat** payload: `client_id, organization_id, meta_connection_id, conversation_id, contact_id,
  event_type, channel_type, external_event_id, sender_id, sender_phone, sender_name, content, media_url, media_type,
  message_type, timestamp`. It does **NOT** forward the raw Meta `entry` array. Therefore `$json.entry?.[0]…`
  expressions in `fb-extract` resolve to empty on the client path; the enrichment must source the flat forwarded fields.
- **Frontend**: `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx` is currently unmodified
  (clean in git). `OmniContact` interface = `{ id, display_name, phone, email, client_id }` (no `profile_pic_url`).
  Avatar component exists at `src\components\ui\avatar.tsx` (Radix `@radix-ui/react-avatar`), already imported in
  `EditCollaboratorPage.tsx` / `MyProfilePage.tsx` as `Avatar, AvatarFallback, AvatarImage`.
  Frontend = Vite + TS 5.8.3; verify with `npx tsc --noEmit` from the repo root.
- **Banco B**: migrations 162/164/165 contain NO `bank_b`/`provision-client-db` references (Banco A only — touch
  `client_channel_contacts`, `omni_contacts`, and Postgres functions). The `bank-b-schema-sync` rule is NOT triggered.

## Design decisions made during planning (recorded)

1. **Use the Edge Function's server-composed `name` for Facebook, not a n8n compose node.** The design doc §3d listed a
   `fb-compose-display-name` Set node to concatenate `first_name + " " + last_name` in n8n, but the committed Edge
   Function already returns `name` composed that way. The step instruction explicitly says use `name` and "Do NOT send
   `p_first_name`/`p_last_name`". So `fb-enrich-*` bodies use `$('fb-fetch-profile').first().json.name` directly and
   `$('fb-fetch-profile').first().json.profile_pic`. No `fb-compose-display-name` node is added (simpler, matches the
   committed Edge Function and the step instruction).
2. **Make `fb-extract` reliable on the client path.** The enrichment needs a real PSID and a real `is_comment`. The
   existing entry-based `sender_psid` and `is_comment` are empty/wrong because `entry` is not forwarded. Update those
   two derivations to prefer the flat forwarded fields (`$json.sender_id`, `$json.event_type`) and ADD
   `organization_id`, `meta_connection_id`, `sender_name`. All other existing `fb-extract` fields are preserved
   verbatim. This also repairs the pre-existing breakage of `fb-if-is-comment` / `fb-get-history` for those two fields.
3. **Insert the enrichment in the `message_inbound` branch between `fb-get-ai-settings` and `fb-if-bot-active`**,
   mirroring the Instagram agent exactly (Instagram inserts between `ig-get-ai-settings`/`ig-montar-contexto` and
   `ig-if-bot-active`). This re-points the existing `fb-get-ai-settings → fb-if-bot-active` edge through the new
   `fb-if-dm` and enrichment chain. `fb-if-dm` reads `is_comment` from `$('fb-extract')` (no `fb-montar-contexto` node is
   needed for Facebook — the design doc has none, and `fb-if-dm` can cross-reference `fb-extract` directly).
4. **Do NOT define `fb-lookup-connection`.** It is referenced-but-undefined exactly like Instagram's
   `ig-lookup-connection`. Defining it (inventing a `meta_connections` query) is out of scope for "add enrichment" and
   would diverge from the committed reference. Preserve the existing `fb-lookup-connection` connection references
   verbatim. (The pre-existing bot-flow breakage from this undefined node is independent of the enrichment and out of
   scope.)
5. **Repair the malformed `fb-get-ai-settings` node** because the file cannot be valid JSON — and therefore cannot be
   appended to — without it. This is forced, not optional.

---

# Implementation Plan

- [ ] 1. Repair `n8n_facebook_agent.json` to valid JSON and extend `fb-extract` with the fields the enrichment needs.
      The file is currently INVALID JSON (`ConvertFrom-Json` fails at char 4790). Two surgical edits make it valid:
      (a) Restore the broken `fb-get-ai-settings` node: the fragment that currently reads
      `},\n      "type": "n8n-nodes-base.httpRequest",\n      "parameters": {\n        "method": "GET",\n        "url": "={{$env.SUPABASE_URL}}/rest/v1/client_ai_settings",`
      (immediately after `fb-get-context` closes) must become a complete node object:
      `},\n    {\n      "id": "fb-get-ai-settings",\n      "name": "Buscar Configurações IA",\n      "type": "n8n-nodes-base.httpRequest",\n      "parameters": {\n        "method": "GET",\n        "url": "={{$env.SUPABASE_URL}}/rest/v1/client_ai_settings",`
      (the rest of that node — headers, query params, `position` — is already present and correct).
      (b) In `fb-extract`, change `sender_psid` to `={{$json.sender_id ?? $json.entry?.[0]?.messaging?.[0]?.sender?.id ?? ''}}`
      and change the boolean `is_comment` to `={{($json.event_type === 'facebook_comment') || ($json.entry?.[0]?.changes?.[0]?.value?.item === 'comment')}}`.
      ADD three new string fields to the same `values.string` array: `organization_id` = `={{$json.organization_id ?? ''}}`,
      `meta_connection_id` = `={{$json.meta_connection_id ?? ''}}`, `sender_name` = `={{$json.sender_name ?? $json.entry?.[0]?.messaging?.[0]?.sender?.name ?? $json.entry?.[0]?.changes?.[0]?.value?.from?.name ?? 'Contato'}}`.
      Leave all other existing `fb-extract` fields (`page_id`, `message_text`, `comment_id`, `post_id`, `event_type`,
      `conversation_id`, `client_id`, `fallback_assign_after_mins`, `source`) unchanged.
      Files: `c:\automacoes\CRM\docs\n8n_workflows\n8n_facebook_agent.json`
      Verify: in PowerShell run
      `Get-Content "c:\automacoes\CRM\docs\n8n_workflows\n8n_facebook_agent.json" -Raw | ConvertFrom-Json`
      and confirm it succeeds (no parse error). Then confirm the restored node id is present and `fb-extract` has the
      new fields:
      `((Get-Content ... -Raw | ConvertFrom-Json).nodes | Where-Object id -eq 'fb-get-ai-settings').id` returns `fb-get-ai-settings`.

- [ ] 2. Add the Facebook enrichment sub-flow (7 new nodes) and rewire connections, mirroring the Instagram agent.
      Add these nodes to the `nodes` array (unique ids, n8n `position` arrays in the ~1960–2400 / 600 range to keep
      them clear of existing nodes):
      - `fb-if-dm` (n8n-nodes-base.if): conditions.boolean `[{ value1: "={{!$('fb-extract').first().json.is_comment}}", value2: true }]`.
        true output = DM, false output = comment.
      - `fb-fetch-profile` (n8n-nodes-base.httpRequest, POST): url `={{$env.SUPABASE_URL}}/functions/v1/get-meta-profile`;
        headers Authorization `=Bearer {{$env.SUPABASE_SERVICE_KEY}}`, Content-Type `application/json` (mirror
        `ig-fetch-profile`); `bodyContentType: json`, `jsonBody` =
        `={{ JSON.stringify({ connection_id: $('fb-extract').first().json.meta_connection_id, organization_id: $('fb-extract').first().json.organization_id, channel: 'facebook', user_id: $('fb-extract').first().json.sender_psid }) }}`.
      - `fb-if-profile-ok` (n8n-nodes-base.if): conditions.string `[{ value1: "={{$json.error ?? ''}}", operation: "isEmpty" }, { value1: "={{$json.first_name ?? ''}}", operation: "isNotEmpty" }]`, `combineOperation: "all".
      - `fb-enrich-client-contact` (n8n-nodes-base.httpRequest, POST): url `={{$env.SUPABASE_URL}}/rest/v1/rpc/upsert_client_contact_identity`;
        headers Authorization/apikey/Content-Type (mirror `ig-enrich-client-contact`); `jsonBody` =
        `={{ JSON.stringify({ p_client_id: $('fb-extract').first().json.client_id, p_organization_id: $('fb-extract').first().json.organization_id, p_channel_type: 'facebook', p_external_user_id: $('fb-extract').first().json.sender_psid, p_display_name: $('fb-fetch-profile').first().json.name, p_profile_pic_url: $('fb-fetch-profile').first().json.profile_pic }) }}`.
        Do NOT send `p_first_name`/`p_last_name` (the Edge Function composes `name`).
      - `fb-enrich-omni-contact` (n8n-nodes-base.httpRequest, POST): url `={{$env.SUPABASE_URL}}/rest/v1/rpc/upsert_omni_contact_identity`;
        same headers; `jsonBody` =
        `={{ JSON.stringify({ p_organization_id: $('fb-extract').first().json.organization_id, p_channel_type: 'facebook', p_external_user_id: $('fb-extract').first().json.sender_psid, p_display_name: $('fb-fetch-profile').first().json.name, p_profile_pic_url: $('fb-fetch-profile').first().json.profile_pic }) }}`.
      - `fb-enrich-client-contact-comment` (n8n-nodes-base.httpRequest, POST): url `.../rpc/upsert_client_contact_identity`;
        `jsonBody` =
        `={{ JSON.stringify({ p_client_id: $('fb-extract').first().json.client_id, p_organization_id: $('fb-extract').first().json.organization_id, p_channel_type: 'facebook', p_external_user_id: $('fb-extract').first().json.sender_psid, p_display_name: $('fb-extract').first().json.sender_name }) }}`.
        NO `p_profile_pic_url` (comments get name only, no photo).
      - `fb-enrich-omni-contact-comment` (n8n-nodes-base.httpRequest, POST): url `.../rpc/upsert_omni_contact_identity`;
        `jsonBody` =
        `={{ JSON.stringify({ p_organization_id: $('fb-extract').first().json.organization_id, p_channel_type: 'facebook', p_external_user_id: $('fb-extract').first().json.sender_psid, p_display_name: $('fb-extract').first().json.sender_name }) }}`.
        NO `p_profile_pic_url`.
      Connections to ADD/CHANGE (preserve every other existing connection exactly, including the
      `fb-lookup-connection` references):
      - Replace the existing edge `fb-get-ai-settings → fb-if-bot-active` with `fb-get-ai-settings → fb-if-dm`.
      - `fb-if-dm` true → `fb-fetch-profile`; `fb-if-dm` false → `fb-enrich-client-contact-comment`.
      - `fb-fetch-profile → fb-if-profile-ok`.
      - `fb-if-profile-ok` true → `fb-enrich-client-contact`; `fb-if-profile-ok` false → `fb-if-bot-active`.
      - `fb-enrich-client-contact → fb-enrich-omni-contact → fb-if-bot-active`.
      - `fb-enrich-client-contact-comment → fb-enrich-omni-contact-comment → fb-if-bot-active`.
      Bump the workflow `version` to `"1.3.0"` to match the Instagram agent.
      Files: `c:\automacoes\CRM\docs\n8n_workflows\n8n_facebook_agent.json`
      Verify: parse with `Get-Content ... -Raw | ConvertFrom-Json` (must succeed). Confirm node ids are unique and the
      7 new ids exist:
      `($j.nodes.id | Select-Object -Unique).Count -eq $j.nodes.Count` (no duplicates) and
      `'fb-if-dm','fb-fetch-profile','fb-if-profile-ok','fb-enrich-client-contact','fb-enrich-omni-contact','fb-enrich-client-contact-comment','fb-enrich-omni-contact-comment' | ForEach-Object { $j.nodes.id -contains $_ }`
      (all True). Confirm every original node id (fb-webhook, fb-respond-200, fb-extract, fb-source-router, fb-switch,
      fb-get-context, fb-get-ai-settings, fb-if-bot-active, fb-if-is-comment, fb-get-history, fb-build-prompt,
      fb-openai, fb-if-handoff, fb-send-dm-reply, fb-send-comment-reply, fb-get-agent, fb-if-agent-found,
      fb-assign-conv, fb-add-queue, fb-send-wait-msg, fb-if-auto-assign, fb-noop, fb-hf-wait, fb-hf-get-conv,
      fb-hf-if-assigned, fb-hf-get-online, fb-hf-if-online, fb-hf-assign, fb-hf-noagent, fb-out-log,
      fb-resolved-placeholder) is still present. Confirm `fb-get-ai-settings` connects to `fb-if-dm` (not to
      `fb-if-bot-active`) and the enrichment chain reaches `fb-if-bot-active`.

- [ ] 3. Add the profile avatar to `ContactSheet` in the frontend.
      In `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx`:
      (a) Add import `import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";` near the other
      `@/components/ui/*` imports.
      (b) Extend the `OmniContact` interface with `profile_pic_url: string | null;`.
      (c) Add state `const [profilePicUrl, setProfilePicUrl] = useState<string | null>(null);` next to the other
      ContactSheet state.
      (d) In `loadContact`, after `setContact(rpcData.contact as OmniContact)`, add
      `setProfilePicUrl((rpcData.contact as OmniContact).profile_pic_url ?? null);`. In the fallback branch (the
      `rpcData2?.contact` block) add `setProfilePicUrl((rpcData2.contact as OmniContact).profile_pic_url ?? null);`.
      In the final `else` branch (empty form) add `setProfilePicUrl(null);`.
      (e) In the "Dados do contato" `<section className="space-y-3">`, immediately after the `<p …>Dados do
      contato</p>` label and before the `<div className="space-y-2">` inputs, insert a read-only avatar block:
      ```tsx
      <div className="flex items-center gap-3 mb-1">
        <Avatar className="h-12 w-12 shrink-0">
          {profilePicUrl &&
           (channelType?.startsWith("instagram") || channelType?.startsWith("facebook")) && (
            <AvatarImage src={profilePicUrl} alt="Foto do contato" />
          )}
          <AvatarFallback className="text-sm bg-muted">
            {displayName ? displayName.slice(0, 2).toUpperCase() : "?"}
          </AvatarFallback>
        </Avatar>
        {profilePicUrl &&
         (channelType?.startsWith("instagram") || channelType?.startsWith("facebook")) && (
          <span className="text-[10px] text-muted-foreground italic leading-tight">
            Foto sincronizada pelo canal
          </span>
        )}
      </div>
      ```
      `profile_pic_url` is read-only (no edit field; not part of the `handleSave` payload). It loads from the
      `get_omni_contact_with_identities` RPC response (`contact.profile_pic_url`), which migration 164 already returns
      via `row_to_json(c.*)` on the column added in migration 162.
      Files: `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx`
      Verify: from `c:\automacoes\C8 Control` run `npx tsc --noEmit` (if it needs an explicit project, use
      `npx tsc --noEmit -p tsconfig.app.json`). Confirm zero errors referencing `OmnichannelInboxPage.tsx` /
      `ContactSheet` / `Avatar` / `profile_pic_url`. If any appear, fix them and re-run until clean.

- [ ] 4. Final verification (cross-cutting, depends on items 1–3).
      (a) Confirm artifacts exist in BOTH repos — run once:
      `162_contact_profile_pic.sql`, `164_upsert_with_profile_pic.sql`, `165_auto_merge_instagram_contacts.sql` under
      `c:\automacoes\C8 Control\migrations` and `c:\automacoes\CRM\migrations`; `supabase\functions\get-meta-profile\index.ts`
      in both repos; `n8n_instagram_agent.json` and `n8n_facebook_agent.json` under
      `c:\automacoes\CRM\docs\n8n_workflows`. All must exist.
      (b) Confirm the two `get-meta-profile\index.ts` copies are identical (mirror requirement):
      `Compare-Object (Get-Content "c:\automacoes\C8 Control\supabase\functions\get-meta-profile\index.ts") (Get-Content "c:\automacoes\CRM\supabase\functions\get-meta-profile\index.ts")`
      (expect no differences; if any, align CRM to match C8 Control).
      (c) Confirm NO Banco B files were modified. Grep both migrations directories for Banco B references and check the
      two Banco B files are untouched:
      `Select-String -Path "c:\automacoes\C8 Control\migrations\*.sql","c:\automacoes\CRM\migrations\*.sql" -Pattern "bank_b|provision-client-db" -SimpleMatch`
      (expect matches ONLY inside `bank_b_*` files themselves, none inside 162/164/165). Then run
      `git -C "c:\automacoes\CRM" status --short -- migrations/bank_b_full_schema.sql supabase/functions/provision-client-db/index.ts`
      (expect empty output — those files are unchanged). The `bank-b-schema-sync` rule is NOT triggered: this feature
      added no Banco B DDL, so `bank_b_full_schema.sql` and the `provision-client-db` inline `BANK_B_FULL_SCHEMA` must
      stay exactly as they are.
      (d) Confirm both n8n JSONs are valid JSON:
      `Get-Content "c:\automacoes\CRM\docs\n8n_workflows\n8n_facebook_agent.json" -Raw | ConvertFrom-Json` and the same
      for `n8n_instagram_agent.json` (both must parse).
      (e) Confirm the frontend compiles: `npx tsc --noEmit` in `c:\automacoes\C8 Control` — clean.
      (f) Edge Function syntax check: run `deno --version`; if Deno is on PATH run
      `deno check "c:\automacoes\C8 Control\supabase\functions\get-meta-profile\index.ts"`. If Deno is NOT available,
      manually confirm imports/syntax by comparing against the working
      `c:\automacoes\C8 Control\supabase\functions\resolve-igsid\index.ts` (same `createClient` esm import, same
      `Deno.serve` shape, balanced braces) — no code change needed; this is a read-only confirmation that the already-
      committed function is syntactically sound.
      Files: read-only verification across both repos.
      Verify: all sub-checks above pass (artifacts present, JSON valid, tsc clean, no Banco B changes, Deno check or
      manual syntax confirmation done). No new files created in this step.
