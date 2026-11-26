# Investigation: RPC to fetch Instagram profile by IGSID

Goal: design a Supabase Edge Function (RPC) that, given an Instagram Scoped ID (IGSID), fetches the Instagram user profile via Meta's User Profile API, so n8n can register/update the contact in C8 Control's channel conversations and in Maestr.IA. READ-ONLY investigation — nothing implemented.

---

## 0. TL;DR / Recommendation

- **Build a new Edge Function** `get-ig-profile` (sibling of the existing `resolve-igsid`) in the C8 Control function set. n8n calls it over HTTP with the service_role key, passing `connection_id`, `organization_id`, `igsid`. The function resolves the Page Access Token **per-client** via the existing `meta-credential-provider` (never hardcoded), then calls `GET https://graph.facebook.com/{version}/{igsid}?fields=name,username,profile_pic,follower_count,is_user_follow_business,is_business_follow_user&access_token=...`.
- **No new schema is required** for the core ask. The contact-enrichment tables (`client_channel_contacts`, `client_contact_identities`, `omni_contacts`, `omni_contact_identities`) all live in **Banco A** (the CRM/management DB), and the `username` column already exists on both identity tables. n8n can write `name → display_name` and `@username → username` by calling the two existing upsert RPCs: `upsert_client_contact_identity` (C8 Control side) and `upsert_omni_contact_identity` (Maestr.IA/agency side).
- **Consent mapping is the critical constraint.** The User Profile API only works when the person **sent a DM** (or clicked an ice-breaker/persistent menu). Today n8n handles both `instagram_dm` and `instagram_comment`. DMs satisfy consent and lack a username in the payload → **call the RPC**. Comments do NOT satisfy consent (API returns an error) but already carry `from.username` in the webhook payload → **skip the RPC, use the payload username directly**.
- The `bank-b-schema-sync` workspace rule is **NOT triggered** by this feature (no Banco B DDL). An optional enhancement to also persist the IG handle on the per-client Banco B `crm_contacts` table would trigger the rule — see §7.

---

## 1. Repo reality check (important, read first)

The local folder names do **not** match their git origins:

| Local folder | git origin | What it actually is |
|---|---|---|
| `c:\automacoes\C8 Control` | `github.com/tarcisiopsb23-ux/CRM.git` | The C8 Control / CRM **management** project (Banco A host). Has `resolve-igsid`, `meta-credential-provider`, `meta-webhook-client`, `provision-client-db` (inline schema **stale at v3**), 180 migrations, **no** standalone `bank_b_full_schema.sql` file. |
| `c:\automacoes\CRM` | `github.com/tarcisiopsb23-ux/Maestr.IA.git` | The **Maestr.IA** agency CRM. Holds the canonical `migrations/bank_b_full_schema.sql` (**v4**) and the v4 inline `BANK_B_FULL_SCHEMA` in its `provision-client-db`. 179 migrations. |

Both folders ship near-identical `supabase/functions` and `migrations` (mirrored). Implications:

- The standalone `migrations/bank_b_full_schema.sql` referenced by the `bank-b-schema-sync` rule **exists only in the Maestr.IA repo (the "CRM" folder), at v4**. The "C8 Control" folder has only the stale v3 inline copy inside `provision-client-db/index.ts` and is missing the standalone file. This is a pre-existing drift to flag to the team; it does not block this feature because no Banco B change is needed.
- New C8 Control Edge Functions should be added in the **"C8 Control" folder** (where `resolve-igsid`, `meta-credential-provider`, `meta-webhook-client` live and where the workspace rule applies). If Maestr.IA is the canonical deployment source, mirror the function there too. Confirm with the team which repo deploys the management Supabase before implementing.

### Banco A vs Banco B (grounded in code)

- **Banco A** = the central CRM/management Supabase (the project the Edge Functions run in). Tables for this feature: `meta_connections`, `organization_meta_credentials`, `oauth_tokens`, `clients`, `client_channel_contacts`, `client_contact_identities`, `client_channel_conversations`, `client_channel_messages`, `omni_contacts`, `omni_contact_identities`, `organization_integrations`. Defined in `migrations/105_*`, `141_*`, `144_*`, `149_*`, `159_*` (header of `105_channel_conversations_c8control.sql` explicitly labels these "Banco A").
- **Banco B** = each client's own Supabase, provisioned by `provision-client-db` from `bank_b_full_schema.sql`. It contains `crm_contacts`, `crm_users`, `crm_deals`, `ai_settings`, `agency_bot_configs`, etc. It does **not** contain the `client_channel_*` or `omni_*` tables.

---

## 2. Q1 — n8n Instagram ingestion today

### Webhook entry point
Meta webhooks land in the C8 Control Edge Function `meta-webhook-client` (`c:\automacoes\C8 Control\supabase\functions\meta-webhook-client\index.ts`), which verifies `x-hub-signature-256` with `META_APP_SECRET`, then `normalizePayload()` splits the raw payload into normalized `MetaEvent`s by `object`:

- `object === "instagram"` → two event types:
  - `entry[].messaging[]` with `msg.message` → `event_type: "instagram_dm"`, `sender_id: msg.sender.id`, **no `sender_name`**, `external_event_id: msg.message.mid`.
  - `entry[].changes[]` where `change.field === "comments"` → `event_type: "instagram_comment"`, `sender_id: v.from?.id`, `sender_name: v.from?.username`, `external_event_id: v.id`.
- `whatsapp_business_account` → `whatsapp_message`; `page` → `facebook_dm` / `facebook_comment`.

`toChannelType()` maps `instagram_dm`→`instagram_dm`, `instagram_comment`→`instagram_comment` (the conversation's `channel_type` distinguishes DM vs comment).

### How the event reaches n8n
`meta-webhook-client` does the heavy lifting **before** n8n: it looks up `meta_connections` by `instagram_account_id` (OR `page_id`/`waba_id`/`phone_number_id`), resolves the `client_id` via `clients` (`c8_control_enabled = true`), does idempotency via `client_channel_events`, **creates the contact + identity + conversation + message** (see §3), then fires-and-forgets an HTTP POST to the client's n8n webhook.

The n8n webhook URL is read from `organization_integrations.config`:
- `instagram_dm` / `instagram_comment` → `cfg.instagramAgentWebhookUrl`.

The dispatched n8n payload already includes everything the new RPC needs:
```
client_id, organization_id, meta_connection_id, conversation_id, contact_id,
event_type, channel_type, external_event_id, sender_id, sender_phone,
sender_name, content, media_url, media_type, message_type, timestamp
```
So n8n already holds the IGSID (`sender_id` for DMs) **and** the `meta_connection_id` + `organization_id` needed to resolve the token.

### n8n Instagram workflow
`c:\automacoes\CRM\docs\n8n_workflows\n8n_instagram_agent.json` ("Instagram Agent — C8 Control", v1.2.0) and the dispatcher `meta_inbound_client.json` (routes `instagram` → `Executar Workflow Instagram`). The agent workflow nodes: `ig-webhook` → `Extrair Campos Instagram` (`ig-extract`) → `Buscar Contexto do Agente (Instagram)` (HTTP to `rpc/get_agent_context_by_instagram_id`) → `ig-build-prompt` → AI → `Enviar Resposta DM Instagram` (`ig-send-dm-reply`) → a queue node.

Grep across all workflow JSONs for `resolve-igsid|get-ig-profile|profile_pic|upsert_client_contact|upsert_omni_contact` returned **no matches** — n8n does **not** currently fetch the IG profile nor call any contact upsert RPC. Contact creation is done entirely inside `meta-webhook-client`; n8n only does AI reply + queue. So the enrichment step is net-new in n8n.

### Consent → event type mapping (the key constraint)
- `instagram_dm`: `sender_name` is **absent** from the payload, so the contact is created with `display_name` = the IGSID (a long numeric id) and no username. The person **sent a DM** → consent satisfied → the User Profile API **works**. This is the case that needs the RPC.
- `instagram_comment`: the payload already contains `from.username` (`sender_name`). No DM occurred → consent **not** satisfied → the User Profile API returns a permission/consent error. Use the payload's `from.username` directly; **do not** call the profile RPC for comments (or call it and gracefully fall back).

Note: for comments, `from.id` is not the messaging IGSID — that is exactly what the existing `resolve-igsid` function bridges (comment `from.id` → messaging IGSID via `/{ig_account_id}/conversations`). But even with the correct IGSID, comments still fail the consent gate, so profile enrichment via the API is DM-only in practice.

---

## 3. Q2 — Contact / lead creation today

### C8 Control side (channel conversations) — Banco A
Created inside `meta-webhook-client` (lines ~190–250), per normalized event:

1. `external_user_id = sender_phone ?? sender_id` (for IG DM, that's the IGSID).
2. Lookup `client_contact_identities` by `(client_id, channel_type, external_user_id)`. If found, reuse `contact_id`; else insert a `client_channel_contacts` row (`display_name = sender_name ?? externalUserId`, `phone = sender_phone`) and a `client_contact_identities` row (`external_user_id`, `display_name = sender_name`). **The `username` column is left NULL for DMs** (no username in payload) — this is the gap the user wants to close.
3. Find/create an active `client_channel_conversations` row; bump `last_message_at`.
4. Insert `client_channel_messages`.
5. Fire-and-forget `upsert_omni_contact_identity(organization_id, channel_type, external_user_id, display_name = sender_name ?? null, username = sender_name ?? null)` and `link_conversation_omni_contact`.

Tables (migration `105_channel_conversations_c8control.sql`):
- `client_channel_contacts(id, client_id, organization_id, display_name, phone, email, tags, notes, metadata JSONB, crm_contact_id, lead_id, is_blocked, ...)`.
- `client_contact_identities(id, client_id, organization_id, contact_id, channel_type, external_user_id, display_name, username, metadata, ...)` — `username` comment: "@username (Instagram)". Migration `159` later widened `channel_type` to accept canonical `'instagram'` (plus the `_dm`/`_comment` variants).
- `client_channel_conversations`, `client_channel_messages`, `client_channel_events`.

There is already a n8n-callable upsert RPC for this side:
- `upsert_client_contact_identity(p_client_id, p_organization_id, p_channel_type, p_external_user_id, p_display_name, p_username)` → `RETURNS JSONB` (`migrations/159_upsert_client_contact_identity.sql`). It normalizes the channel to canonical `'instagram'`, creates the contact if missing, and upserts the identity with `ON CONFLICT ... DO UPDATE SET display_name = COALESCE(EXCLUDED.display_name, ...), username = COALESCE(EXCLUDED.username, ...)`. **It already accepts `p_username`.** Granted to `authenticated, anon, service_role`.

### Maestr.IA side (agency CRM) — Banco A
The unified agency omnichannel contact lives in `omni_contacts` / `omni_contact_identities` (migration `141_omni_contacts_unified.sql`):
- `omni_contacts(id, organization_id, client_id, lead_id, display_name, phone, email, tags, notes, metadata JSONB, merged_into_id, ...)`.
- `omni_contact_identities(id, organization_id, contact_id, channel_type, external_user_id, display_name, username, metadata, ...)` — `channel_type` includes `instagram_dm`, `instagram_comment`. **`username` column already exists.**

The upsert RPC (n8n-callable):
- `upsert_omni_contact_identity(p_organization_id, p_channel_type, p_external_user_id, p_display_name, p_username)` — originally `RETURNS UUID` (migration 141), changed to **`RETURNS JSONB {contact_id, identity_id, ...}`** in migration `149_omni_contact_channel_type_simplify.sql` for n8n parse-safety. Granted to `authenticated, anon, service_role`. The `ON CONFLICT ... DO UPDATE` likewise preserves existing `display_name`/`username` via `COALESCE`.

`omni_contacts` can link to a Maestr.IA `lead` (`lead_id` FK). Maestr.IA's classic lead-creation path is WhatsApp-only: `process_incoming_whatsapp_message(...)` in `supabase/migrations/00015_whatsapp_n8n_integration.sql` (creates a `leads` row with `source='WhatsApp'`, `etapa_kanban='leads_recebidos'`, then a `whatsapp_contacts` row). **There is no Instagram equivalent in Maestr.IA today** — IG contacts enter through `omni_contacts` via `upsert_omni_contact_identity`, not via the `leads`/`whatsapp_contacts` tables. So "registering the contact in Maestr.IA" = calling `upsert_omni_contact_identity` with the IG identity (and optionally linking a lead later).

### Relationship C8 Control ↔ Maestr.IA
Per migration `00134_crm_tenant_id_and_provisioning.sql`: "O tenant_id do C8 Control é IGUAL ao client_id do Maestr.IA" — same UUID. `omni_contacts.client_id` FKs to `clients(id)`; `client_channel_*` are scoped by `client_id`. `link_conversation_omni_contact(conversation_id, omni_contact_id)` (migration `144`) ties a C8 Control conversation to its Maestr.IA omni_contact.

---

## 4. Q3 — Meta/Instagram integration & tokens today

Existing `graph.facebook.com` callers (version noted):
- `meta-credential-provider/index.ts` — `v19.0` (`debug_token` for validation).
- `resolve-igsid/index.ts` — `v19.0` (`/{ig_account_id}/conversations`, `/{from_id}?fields=id,username,name`).
- `meta-review-proxy/index.ts` — `v21.0` (reviews).
- `whatsapp-template-service/index.ts`, `send-message/index.ts`, `track-conversion/index.ts`, `oauth-meta-ads/index.ts`, `oauth-exchange/index.ts`, `meta-manual-validate/index.ts`, `meta-ads-metrics/index.ts` — `v19.0`.
- n8n marketing workflow `n8n_workflow_marketing.json` — `v19.0` ads insights/campaigns.

There is **no** existing call to the Instagram User Profile endpoint with the full field set (`name,username,profile_pic,follower_count,is_user_follow_business,is_business_follow_user`). The closest is `resolve-igsid`'s "direct" strategy which fetches only `id,username,name`.

### Token storage (per-client, never hardcoded)
`meta-credential-provider` is the unified token resolver (`c:\automacoes\C8 Control\supabase\functions\meta-credential-provider\index.ts`). It reads a `meta_connections` row by `connection_id` + `organization_id` and resolves the token three ways:

1. `connection.use_agency_token = true` → decrypts `organization_meta_credentials.access_token_encrypted` (agency **System User Token**, AES-GCM with `CRYPTO_SECRET`).
2. `connection.connection_method = 'manual'` (own token) → decrypts `connection.access_token_encrypted` (AES-GCM, `CRYPTO_SECRET`).
3. `connection.connection_method = 'oauth'` → reads `oauth_tokens.access_token` by `oauth_token_id` or `(tenant_id=organization_id, provider='meta')`.

It is **internal-only** (requires header `X-Internal-Secret = INTERNAL_SECRET`) and exposes `action: get_token | validate | get_assets | get_agency_token`. Returns `{ access_token, token_type, expires_at, source }`. `connection` also carries `instagram_account_id`, `instagram_username`, `facebook_page_id`, `waba_id`, etc. (the assets n8n needs).

Secrets involved (Edge Function env): `INTERNAL_SECRET`, `CRYPTO_SECRET`, `META_APP_ID`, `META_APP_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. n8n itself stores `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `OPENAI_API_KEY`, `META_VERIFY_TOKEN` (per `N8N_AGENT_WORKFLOWS.md`) — **n8n does not hold the Meta Page Access Token**; it is resolved server-side by the Edge Function. This is the correct pattern to reuse.

### OAuth flow
`oauth-exchange` (provider `"meta"`) exchanges the auth code for a short-lived token, then calls `fb_exchange_token` for a long-lived (~60 day) token, fetches `me?id`, and stores in `oauth_tokens`. `meta-deauth` handles revocation. `meta-manual-connect` / `meta-manual-validate` handle manual token entry + validation. All paths converge on `meta_connections` + `meta-credential-provider`.

### Permissions
The Page Access Token used by `resolve-igsid`/`get_agency_bot_context` flows requires a Page user with `MODERATE` role and scopes including `instagram_basic, instagram_manage_messages, pages_manage_metadata, pages_read_engagement, pages_show_list` (matches the brief). The existing connection setup already provisions these.

---

## 5. Q4 — Edge Function pattern in C8 Control

Reference: `resolve-igsid/index.ts` and `meta-credential-provider/index.ts`. Common pattern:

- **Runtime**: Deno, `Deno.serve`. Imports Supabase client from `esm.sh/@supabase/supabase-js@2`.
- **CORS**: a `corsHeaders` object (`Access-Control-Allow-Origin: *`, allow methods/headers); `OPTIONS` → `new Response("ok", { headers: corsHeaders })`.
- **Helper**: `json(body, status)` returns `Response` with `Content-Type: application/json` + corsHeaders.
- **Auth for n8n-facing functions** (e.g. `resolve-igsid`): accept `Authorization: Bearer <token>` or `apikey` header; allow `service_role` or `anon` JWTs (decoded base64 payload, check `payload.role`); if not a static JWT, validate the user via `anonClient.auth.getUser()` with the token. So n8n can call with the **service_role key**.
- **Internal-only functions** (e.g. `meta-credential-provider`): require `X-Internal-Secret === Deno.env.get("INTERNAL_SECRET")`; return 403 otherwise.
- **Token resolution**: call `meta-credential-provider` over `fetch(`${SUPABASE_URL}/functions/v1/meta-credential-provider`, { POST, headers: { "X-Internal-Secret": INTERNAL_SECRET }, body: { connection_id, organization_id, action: "get_token" } })`.
- **Graph calls**: build a `URL`, `searchParams.set("access_token", token)` + `fields`, `fetch`, parse JSON, branch on `res.ok`.
- **Error handling**: return `json({ error: "..." }, 4xx)` with a readable code prefix (`token_resolution_failed:`, `connection_not_active:...`). The `resolve-igsid` style returns **200 with an `error` field** for soft failures and a `source`/`resolved` indicator so the caller can branch without throwing.
- **Idempotency**: not relevant for a pure GET profile (stateless).
- **Graph version**: each function defines its own `const GRAPH = "https://graph.facebook.com/v19.0";` (meta-review-proxy uses v21.0).

---

## 6. Q5 — RPC placement recommendation

**Where it lives:** a new C8 Control Edge Function, e.g. `supabase/functions/get-ig-profile/index.ts`, as a sibling of `resolve-igsid` and `meta-credential-provider`. Rationale: the token source (`meta_connections` in Banco A) and the credential provider are already here; `resolve-igsid` already demonstrates the exact auth + token-resolution + Graph-call pattern this RPC needs (it even already fetches `id,username,name` in its "direct" branch). It does **not** belong in Maestr.IA because Maestr.IA has no `meta_connections`/`meta-credential-provider` of its own in this flow, and n8n already has `meta_connection_id` + `organization_id` from the `meta-webhook-client` dispatch.

**How n8n invokes it and receives the profile:** an HTTP Request node:
```
POST {SUPABASE_URL}/functions/v1/get-ig-profile
Headers: Authorization: Bearer {{ $env.SUPABASE_SERVICE_KEY }}
Body: { connection_id, organization_id, igsid }
```
Returns JSON (proposed contract):
```
200 OK:
{ igsid, name, username, profile_pic, follower_count,
  is_user_follow_business, is_business_follow_user, source: "profile_api" }

soft-failure (e.g. comment without consent) — recommend 200 with an error field so n8n can branch:
{ error: "consent_required" | "not_found" | "token_error",
  message, source: "profile_api", igsid }
```
(Use `meta-credential-provider`'s `action: "get_token"` to obtain the token; never log or return the token.)

**Token source for the RPC:** per-client, resolved from `meta_connections` via `meta-credential-provider` (oauth / manual / agency System User Token, AES-GCM at rest). The `connection_id` + `organization_id` come straight from the n8n payload that `meta-webhook-client` already dispatches. No global token, no n8n-held secret.

### Proposed n8n data flow (both targets)

Add to the Instagram agent workflow (after `ig-extract`, in parallel with / before `ig-get-context`), **for DM events only** (`is_comment === false`):

1. **Fetch profile** → `get-ig-profile` with `{ connection_id, organization_id, igsid: sender_id }`.
2. **C8 Control registration/enrichment** → `rpc/upsert_client_contact_identity` with `{ p_client_id, p_organization_id, p_channel_type: "instagram", p_external_user_id: igsid, p_display_name: profile.name, p_username: profile.username }`. This updates the existing identity's `username` and the contact's `display_name` (COALESCE preserves prior values).
3. **Maestr.IA registration/enrichment** → `rpc/upsert_omni_contact_identity` with `{ p_organization_id, p_channel_type: "instagram_dm", p_external_user_id: igsid, p_display_name: profile.name, p_username: profile.username }`. This sets `omni_contact_identities.username` + `omni_contacts.display_name`.
4. (Optional) store `profile_pic` / `follower_count` on the contact's `metadata` JSONB — see §7.

For **comment events** (`is_comment === true`): skip step 1; run steps 2–3 with `p_display_name = sender_name` and `p_username = sender_name` (the `from.username` already in the payload). Optionally call `resolve-igsid` first if a true messaging IGSID is needed for outbound DM, but profile enrichment via the API is not available for comments.

A cleaner alternative (mention only): move the profile fetch + enrichment **inside** `meta-webhook-client` right after contact creation, so enrichment is guaranteed server-side and n8n stays dumb. This contradicts the user's stated model ("o evento chega no n8n e será para o cadastro"), so the n8n-driven design above is the recommendation; the in-EF variant is a fallback if n8n reliability is a concern.

---

## 7. Q6 — Schema impact

**Core feature: NO Banco B schema change.** All enrichment targets are Banco A tables, and the `username` column already exists on both `client_contact_identities` (migration 105) and `omni_contact_identities` (migration 141). `name` maps to `display_name`; `@username` maps to `username`. The existing `upsert_client_contact_identity` / `upsert_omni_contact_identity` RPCs handle it with no DDL.

**Profile picture / follower count:** the upsert RPCs do not currently set `metadata`. Zero-schema-change options:
- Have n8n do a Supabase `PATCH` on `client_channel_contacts.metadata` and `omni_contacts.metadata` (both already `JSONB DEFAULT '{}'`), e.g. `{ profile_pic, follower_count, is_user_follow_business, is_business_follow_user, fetched_at }`. No DDL.
- Or extend the two upsert RPCs with an optional `p_metadata JSONB` param (a small **Banco A** migration, not Banco B). Cleaner than raw n8n updates; optional.

**Optional enhancement — persist the IG handle on the per-client Banco B `crm_contacts`** (the tenant's own CRM contact list, `bank_b_full_schema.sql` §2): `crm_contacts(id, client_id, name, phone, email, source, tags, notes, metadata JSONB, ...)`. Storing `profile_pic` needs either the `metadata` JSONB (no DDL) or a dedicated column. If the team wants a dedicated column, that **triggers the `bank-b-schema-sync` rule**. Idempotent DDL for that case:

```sql
-- migrations/bank_b_add_crm_contacts_ig_profile.sql  (complementary, for existing banks)
ALTER TABLE public.crm_contacts
  ADD COLUMN IF NOT EXISTS instagram_username TEXT,
  ADD COLUMN IF NOT EXISTS instagram_igsid     TEXT,
  ADD COLUMN IF NOT EXISTS profile_pic_url     TEXT;

CREATE INDEX IF NOT EXISTS idx_crm_contacts_ig_igsid
  ON public.crm_contacts(client_id, instagram_igsid) WHERE instagram_igsid IS NOT NULL;
```

And the same block must be added to `bank_b_full_schema.sql` (§2 `crm_contacts`), mirrored into the inline `BANK_B_FULL_SCHEMA` in `provision-client-db/index.ts`, with the version bumped:
```sql
INSERT INTO public.schema_migrations (version)
VALUES ('bank_b_full_schema_v5')
ON CONFLICT (version) DO NOTHING;
```
**Caveat:** the canonical `bank_b_full_schema.sql` (v4) and the v4 inline schema live in the **Maestr.IA repo ("CRM" folder)**; the "C8 Control" folder has only the stale v3 inline copy and no standalone file. If this optional Banco B change is pursued, update the Maestr.IA-repo copies (the source of truth) and reconcile the C8 Control folder's drift in the same operation. **Recommendation: do not pursue the Banco B column add for this feature** — use the Banco A identity tables + `metadata` JSONB instead, which keeps the `bank-b-schema-sync` rule untriggered.

---

## 8. Proposed RPC contract (concrete)

```
POST /functions/v1/get-ig-profile
Headers: Authorization: Bearer <service_role_key>   (same auth as resolve-igsid)
Body:
{
  "connection_id":   "<meta_connections.id>",   // from n8n payload meta_connection_id
  "organization_id": "<org UUID>",              // from n8n payload organization_id
  "igsid":           "<Instagram scoped user id>" // n8n payload sender_id (DM)
}

Success (200):
{
  "igsid": "...",
  "name": "...", "username": "...", "profile_pic": "...",
  "follower_count": 123, "is_user_follow_business": false,
  "is_business_follow_user": true,
  "source": "profile_api"
}

Soft failure (200, branchable — match resolve-igsid style):
{ "error": "consent_required" | "not_found" | "token_resolution_failed",
  "message": "...", "igsid": "...", "source": "profile_api" }

Hard failure (4xx): malformed body / unauthorized (mirrors resolve-igsid).
```

Implementation notes for the coder:
- Reuse `resolve-igsid`'s auth block (Bearer/apikey; allow service_role/anon JWT or `auth.getUser`).
- Reuse its `resolveToken(connection_id, org_id, supabaseUrl)` helper (calls `meta-credential-provider` with `X-Internal-Secret`).
- Graph URL: `new URL(\`${GRAPH}/${igsid}\`)` with `fields=name,username,profile_pic,follower_count,is_user_follow_business,is_business_follow_user` and `access_token`.
- **Version decision:** the brief cites `v27.0`, but the entire codebase standardizes on `v19.0` (one function uses `v21.0`) and `v27.0` is not a shipped Graph API version. Recommend using the codebase constant pattern `const GRAPH = "https://graph.facebook.com/v19.0";` (or bump to v21.0 to match `meta-review-proxy`) — the requested fields are supported on the Instagram Messaging User Profile API from v12.0+. Flag to the team before pinning a version.
- Map Meta error codes: a consent/permission failure (e.g. OAuth exception code 10 / "permission error" / "does not have permission") → return `error: "consent_required"` so n8n falls back to the payload username.
- Never echo the access token in responses or logs.

---

## 9. Risks / open items

- **Consent boundary**: comments cannot be enriched via the API. The n8n branch must treat `instagram_comment` with the payload `from.username` and only call `get-ig-profile` for `instagram_dm`. Document this in the workflow.
- **Token expiry / `needs_reauthentication`**: `meta-credential-provider` throws `connection_not_active:...`; the RPC should surface this as `token_resolution_failed` so n8n can still proceed with the IGSID as a fallback display_name (matching current behavior) rather than failing the whole workflow.
- **Repo drift (bank-b-schema-sync)**: the "C8 Control" folder's `provision-client-db` inline schema is at v3 while the Maestr.IA repo is at v4 and has the standalone `bank_b_full_schema.sql`. Not caused by this feature, but worth flagging to the team; if any Banco B change is ever needed, the source of truth is the Maestr.IA repo.
- **`get_agent_context_by_instagram_id` is marked TODO** in `N8N_AGENT_WORKFLOWS.md` (currently a direct `meta_connections` query). Unrelated to this feature, but the IG agent flow has known loose ends.
- **Maestr.IA "lead" creation for Instagram**: today IG contacts land only in `omni_contacts`, not in the `leads` Kanban. If the business wants IG-originated leads in the Maestr.IA funnel, that is a separate enhancement (mirror `process_incoming_whatsapp_message` for IG, or auto-create a `leads` row from the omni_contact). Out of scope for the profile-fetch RPC.

---

## 10. Files referenced

Edge Functions (C8 Control / "C8 Control" folder):
- `supabase/functions/resolve-igsid/index.ts` — IGSID resolver + token pattern + partial profile fetch.
- `supabase/functions/meta-credential-provider/index.ts` — per-client token resolution (oauth/manual/agency), AES-GCM.
- `supabase/functions/meta-webhook-client/index.ts` — webhook entry, contact/identity/conversation creation, n8n dispatch.
- `supabase/functions/provision-client-db/index.ts` — inline `BANK_B_FULL_SCHEMA` (stale v3 here; v4 in Maestr.IA repo).

Migrations (Banco A — both folders mirror these):
- `migrations/105_channel_conversations_c8control.sql` — `client_channel_*`, `client_contact_identities` (has `username`).
- `migrations/141_omni_contacts_unified.sql` — `omni_contacts`, `omni_contact_identities` (has `username`), `upsert_omni_contact_identity`.
- `migrations/149_omni_contact_channel_type_simplify.sql` — changes `upsert_omni_contact_identity` return to JSONB.
- `migrations/144_client_channel_omni_contact_id.sql` — `link_conversation_omni_contact`, `omni_contact_id` on conversations.
- `migrations/159_upsert_client_contact_identity.sql` — `upsert_client_contact_identity(...,p_username)`.

Migrations (Banco B):
- `migrations/bank_b_full_schema.sql` (Maestr.IA repo only, v4) — `crm_contacts` (no IG columns; has `metadata` JSONB).

Maestr.IA:
- `supabase/migrations/00015_whatsapp_n8n_integration.sql` — `process_incoming_whatsapp_message` (WhatsApp-only lead creation).
- `supabase/migrations/00134_crm_tenant_id_and_provisioning.sql` — tenant_id == client_id equivalence.

n8n workflows (docs):
- `docs/n8n_workflows/n8n_instagram_agent.json`, `meta_inbound_client.json`.
- `docs/N8N_AGENT_WORKFLOWS.md`, `docs/N8N_INTEGRATION_DESIGN.md`.
