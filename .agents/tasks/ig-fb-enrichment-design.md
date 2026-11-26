# Design: Instagram & Facebook Profile Enrichment + Auto-Merge
## C8 Control / Maestr.IA Omnichannel CRM

**Status:** APPROVED (v1.2 — two adjustments applied)  
**Date:** 2025-07  
**Author:** Design subagent (pipeline step)  
**Refs:** `igsid-profile-rpc-investigation.md` (prior investigation)

---

## 1. Executive Summary

This feature adds Meta profile enrichment and automatic contact merging to the C8 Control / Maestr.IA omnichannel CRM. After `meta-webhook-client` creates a contact, n8n calls a new `get-meta-profile` Edge Function (covering both Instagram and Facebook DMs) to retrieve the sender's profile from the Meta Graph API v19.0. n8n then composes a `display_name` string (for Facebook: `first_name + " " + last_name`) and calls extended upsert RPCs to persist `profile_pic_url` and metadata. Instagram comments and Facebook comments receive name-only enrichment (no API call, no photo). A new Postgres function `auto_merge_instagram_contacts` runs inside the IG upsert RPC to unify duplicate contacts across DM and comment identities automatically. Facebook contacts are already unified by the existing PSID-based channel normalization. All DDL is Banco A only; no Banco B changes are required and the `bank-b-schema-sync` rule is not triggered.

---

## 2. Resolved Decisions

### Decision 1 — Unified vs. Separate Edge Functions

**RECOMMENDATION: ONE unified function, `get-meta-profile`**, with a required `channel` parameter (`"instagram"` | `"facebook"`).

**Rationale:**
- Both channels share identical infrastructure: same `meta-credential-provider` call, same `INTERNAL_SECRET` pattern, same Graph v19.0 base URL, same auth block copied from `resolve-igsid`.
- The only difference is the set of requested fields and the Graph endpoint path.
- One function = one deployment, one set of env-var bindings, one place to update when the Graph API changes.

**Function path:** `supabase/functions/get-meta-profile/index.ts`

---

### Decision 2 — Persistence of Enrichment Fields

#### 2a. Existing photo column

No dedicated `profile_pic` column exists on `client_channel_contacts`, `client_contact_identities`, `omni_contacts`, or `omni_contact_identities`. The only existing photo columns are on unrelated tables (`whatsapp_contacts.profile_pic_url`, `profiles.avatar_url`, `client_crm_contacts.avatar_url`).

**Resolution:** Add `profile_pic_url TEXT` to `omni_contacts` and `client_channel_contacts` via Banco A migration 162.

#### 2b. Extra IG fields (follower_count, is_user_follow_business, is_business_follow_user)

These are volatile signals stored in the existing `metadata JSONB` column on both `omni_contacts` and `client_channel_contacts`:

- `metadata->'instagram'->>'follower_count'`
- `metadata->'instagram'->>'is_user_follow_business'`
- `metadata->'instagram'->>'is_business_follow_user'`

#### 2c. Facebook first_name / last_name — APPROVED ADJUSTMENT

**NOT stored as separate DB columns.** The `get-meta-profile` Edge Function returns `first_name` and `last_name` as separate fields in its JSON response so n8n can read them. n8n concatenates them into a single `display_name` string (`first_name + " " + last_name`) before calling the upsert RPCs. The upsert RPCs receive only `p_display_name` as they do today. Migration 163 (which would have added `first_name`/`last_name` identity columns) is dropped entirely.

#### 2d. Field → DB column mapping

| Profile field | Source | DB table | DB column |
|---|---|---|---|
| `name` (IG) | IG DM API | `omni_contacts`, `client_channel_contacts` | `display_name` (via upsert RPC) |
| `username` (IG) | IG DM API, IG comment payload | `omni_contact_identities`, `client_contact_identities` | `username` (already exists) |
| `profile_pic` (IG) | IG DM API | `omni_contacts`, `client_channel_contacts` | `profile_pic_url` (NEW — migration 162) |
| `follower_count` (IG) | IG DM API | `omni_contacts`, `client_channel_contacts` | `metadata->'instagram'->>'follower_count'` |
| `is_user_follow_business` (IG) | IG DM API | same | `metadata->'instagram'->>'is_user_follow_business'` |
| `is_business_follow_user` (IG) | IG DM API | same | `metadata->'instagram'->>'is_business_follow_user'` |
| `first_name + " " + last_name` (FB) | Composed in n8n | `omni_contacts`, `client_channel_contacts` | `display_name` (via upsert RPC `p_display_name`) |
| `profile_pic` (FB) | FB DM API | `omni_contacts`, `client_channel_contacts` | `profile_pic_url` (NEW — migration 162) |
| `name` (FB comment `from.name`) | payload | `omni_contacts`, `client_channel_contacts` | `display_name` (via upsert RPC) |
| IG comment `from.username` | payload | `omni_contact_identities`, `client_contact_identities` | `username` (already exists) |

#### 2e. Frontend component

The contact registration form is `ContactSheet` in `src/pages/public-dashboard/OmnichannelInboxPage.tsx`. It is a right-side Sheet with sections for Dados do contato (nome, telefone, e-mail), Canais identificados, Vínculo ao cliente, and Mesclar cadastros. The `OmniContact` interface drives form state and currently lacks `profile_pic_url`.

**Frontend changes required in `OmnichannelInboxPage.tsx`:**
1. Add `profile_pic_url: string | null` to the `OmniContact` interface.
2. Add `profilePicUrl` state variable.
3. Load it from `rpcData.contact.profile_pic_url` in `loadContact`.
4. Display a read-only avatar at the top of the "Dados do contato" section using the existing `<Avatar>/<AvatarImage>/<AvatarFallback>` components (already used in `ParticipantsList.tsx`, `NewConversationModal.tsx`). Show photo only for `instagram_dm`, `facebook_dm` contacts; show initials fallback for all others.
5. Update `get_omni_contact_with_identities` RPC (in migration 164) to include `profile_pic_url` in its return.

---

### Decision 3 — Facebook Comment Field Reality + Merge Mechanism

#### 3a. What Facebook comment webhooks actually deliver

From `meta-webhook-client` source (`normalizePayload`, `object === "page"`, `change.field === "feed"`, `v.item === "comment"`):

```
sender_id:   v.from?.id      → page-scoped Facebook user ID (PSID)
sender_name: v.from?.name    → full name string (e.g., "João Silva")
```

#### 3b. PSID cross-comment/DM identity

**FINDING:** Facebook's `from.id` in a comment IS the same PSID used in Messenger DMs for the same user on the same Page. Meta generates one PSID per user per Page, used in both Messenger and the page's comment webhook feed.

**Consequence:** The existing channel normalization (migrations 149/159) already maps both `facebook_dm` and `facebook_comment` to canonical `facebook`. Because `external_user_id` = PSID for both, the upsert RPCs already handle FB identity unification via `ON CONFLICT (organization_id, channel_type, external_user_id) DO UPDATE`. **No separate Facebook auto-merge function is needed.** The originally proposed three-field match (first_name, last_name, PSID) is unnecessary.

#### 3c. Instagram auto-merge

Instagram DMs yield an IGSID as `sender_id` (no username initially). Instagram comments yield `from.id` (may differ) and `from.username`. After enrichment, the DM identity gains `username`. A new `auto_merge_instagram_contacts` function then matches across all `instagram` identities in the same org by normalized `@username`.

**Instagram merge key:** normalized `@username` (lowercase, strip leading `@`) within the same `(client_id, organization_id, channel_type='instagram')` scope.

#### 3d. Merge mechanism: Postgres function called from within upsert RPCs

**RECOMMENDATION: Postgres function** (not a DB trigger).

**Rationale:**
- DB triggers fire on every `INSERT/UPDATE`, including migrations and manual fixes — too broad.
- A function called explicitly from the RPC runs only after enrichment sets `username`, with the correct business context.
- Can be unit-tested in isolation with `SELECT auto_merge_instagram_contacts(...)`.
- Atomicity preserved: the merge call runs within the same transaction as the identity upsert.

**`merged_into_id` status:** Already exists on both `client_channel_contacts` and `omni_contacts` (migration 147). The `merge_client_contacts` and `merge_omni_contacts` RPCs also already exist (migration 147).

**Re-point plan for merge loser:**
- `client_contact_identities.contact_id` → UPDATE to winner
- `client_channel_conversations.contact_id` → UPDATE to winner
- `omni_contact_identities.contact_id` → UPDATE to winner
- `omni_conversations.omni_contact_id` → UPDATE to winner
- `omni_conversations.contact_id` → UPDATE to winner (legacy)
- `client_channel_conversations.omni_contact_id` → UPDATE to winner

All of the above are handled inside the existing `merge_omni_contacts` / `merge_client_contacts` RPCs (migration 147). The new auto-merge functions simply call those existing RPCs.

---

### Decision 4 — Repo Deployment Split

- **Banco A migrations and Edge Functions:** `c:\automacoes\C8 Control` repo. This is where `resolve-igsid`, `meta-credential-provider`, `meta-webhook-client` live and where migrations 105–161 reside.
- **n8n workflow JSONs:** `c:\automacoes\CRM\docs\n8n_workflows\` (e.g., `n8n_instagram_agent.json`, `n8n_facebook_agent.json`).
- **Frontend (ContactSheet):** `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx`.
- **Mirror requirement:** Both repos contain mirrored copies of migrations and Edge Functions. Any Banco A migration must be applied to both repos.

**Banco B constraint (`bank-b-schema-sync`):** This design introduces NO Banco B DDL. All new columns (`profile_pic_url`) are on Banco A tables. The rule is NOT triggered. If a future `profile_pic_url` column on Banco B `crm_contacts` is desired, it requires updating `migrations/bank_b_full_schema.sql` (CRM repo, currently v4) + `provision-client-db` inline schema + bumping schema_migrations to `bank_b_full_schema_v5`.

---

### Decision 5 — Graph API Version

**v19.0 confirmed.** The entire codebase standardizes on v19.0. All requested fields are supported from v12.0+. Estimated deprecation: February 2026 (standard 2-year lifecycle from February 2024 release). Version is a single-line constant in each function; bump is trivial.

---

## 3. Artifacts to Produce

### 3a. New Edge Function

**`supabase/functions/get-meta-profile/index.ts`** (C8 Control repo)

**Request:**
```
POST /functions/v1/get-meta-profile
Authorization: Bearer <service_role_key>   (or apikey header)
Content-Type: application/json

{
  "connection_id":   "<meta_connections.id>",
  "organization_id": "<org UUID>",
  "channel":         "instagram" | "facebook",
  "user_id":         "<IGSID for IG DM, or PSID for FB DM>"
}
```

**Success response (200):**
```json
// Instagram
{
  "channel": "instagram",
  "user_id": "2566872223833503",
  "name": "Cliente Exemplo",
  "username": "clienteexemplo",
  "profile_pic": "https://...",
  "follower_count": 850,
  "is_user_follow_business": true,
  "is_business_follow_user": false
}

// Facebook — note: first_name + last_name returned separately so n8n can compose display_name
{
  "channel": "facebook",
  "user_id": "987654321",
  "first_name": "João",
  "last_name": "Silva",
  "profile_pic": "https://..."
}
```

**Soft-failure response (200, branchable — mirrors resolve-igsid pattern):**
```json
{
  "error": "consent_required" | "not_found" | "token_resolution_failed" | "channel_not_supported" | "graph_fetch_failed",
  "message": "<detail>",
  "channel": "instagram",
  "user_id": "<id>"
}
```

**Hard failures:** 400 (missing/invalid body), 401 (unauthorized), 405 (wrong method).

**Graph API calls:**
- Instagram: `GET /{user_id}?fields=name,username,profile_pic,follower_count,is_user_follow_business,is_business_follow_user&access_token=...`
- Facebook: `GET /{user_id}?fields=first_name,last_name,profile_pic&access_token=...`

**Error handling table:**

| Failure | Recoverable? | What caller receives | Logged |
|---|---|---|---|
| Missing body fields | No | 400 + `error: "missing_fields"` | No |
| `channel` not instagram/facebook | No | 400 + `error: "channel_not_supported"` | No |
| Unauthorized (bad token) | No | 401 | No |
| `meta-credential-provider` error / inactive connection | No (this call) | 200 + `{ error: "token_resolution_failed" }` | `console.warn` |
| Graph API permission error (code 10, OAuthException) | No (this call) | 200 + `{ error: "consent_required" }` | `console.warn` |
| Graph API 404 / code 803 | No (this call) | 200 + `{ error: "not_found" }` | `console.warn` |
| Network error fetching Graph | No (this call) | 200 + `{ error: "graph_fetch_failed" }` | `console.error` |

**Security:** Never log or return `access_token`. Copy auth block and `resolveToken()` verbatim from `resolve-igsid/index.ts`.

---

### 3b. Banco A Migrations

Next available numbers: **162, 163** (163 was the dropped FB name columns; this slot is skipped/unused), **164, 165**.

> Migration 163 is intentionally skipped — the first_name/last_name identity columns decision was reverted per approval.

#### Migration 162: `162_contact_profile_pic.sql`

Add `profile_pic_url TEXT` to `client_channel_contacts` and `omni_contacts`.

```sql
-- Migration 162: profile_pic_url on channel contact tables
ALTER TABLE public.client_channel_contacts
  ADD COLUMN IF NOT EXISTS profile_pic_url TEXT;

ALTER TABLE public.omni_contacts
  ADD COLUMN IF NOT EXISTS profile_pic_url TEXT;

INSERT INTO public.schema_migrations (version)
VALUES ('162_contact_profile_pic')
ON CONFLICT (version) DO NOTHING;
```

#### Migration 164: `164_upsert_with_profile_pic.sql`

Extend both upsert RPCs to accept `p_profile_pic_url` and `p_metadata_extra`. Update `get_omni_contact_with_identities` to return `profile_pic_url`.

New param set for both RPCs (all new params have `DEFAULT NULL` — fully backward-compatible):
- `p_profile_pic_url TEXT DEFAULT NULL`
- `p_metadata_extra JSONB DEFAULT NULL`

Behavior added:
- After identity upsert, if `p_profile_pic_url IS NOT NULL`:  
  `UPDATE contact SET profile_pic_url = p_profile_pic_url WHERE id = v_contact_id`  
  (**Always overwrites** — Meta CDN URLs expire; every fresh DM enrichment brings a fresh URL, so the stored link must be replaced unconditionally.)
- `display_name` and `username` on the identity row continue to use `COALESCE(EXCLUDED.value, existing.value)` — richer existing values are preserved.
- If `p_metadata_extra IS NOT NULL`:  
  `UPDATE contact SET metadata = metadata || p_metadata_extra WHERE id = v_contact_id`  
  (Shallow merge — does not destroy existing metadata keys.)
- After identity upsert for `channel_type = 'instagram'` AND `p_username IS NOT NULL`:  
  Call `auto_merge_instagram_contacts(v_contact_id, p_organization_id)` (omni side)  
  Call `auto_merge_instagram_client_contacts(v_contact_id, p_client_id, p_organization_id)` (client side, `upsert_client_contact_identity` only)

#### Migration 165: `165_auto_merge_instagram_contacts.sql`

Create `auto_merge_instagram_contacts` and `auto_merge_instagram_client_contacts` functions. See §5 for pseudocode.

---

### 3c. Modified Upsert RPC Signatures

**`upsert_omni_contact_identity` — Before (migration 149):**
```sql
FUNCTION public.upsert_omni_contact_identity(
  p_organization_id  UUID,
  p_channel_type     TEXT,
  p_external_user_id TEXT,
  p_display_name     TEXT  DEFAULT NULL,
  p_username         TEXT  DEFAULT NULL
) RETURNS JSONB
```

**After (migration 164):**
```sql
FUNCTION public.upsert_omni_contact_identity(
  p_organization_id  UUID,
  p_channel_type     TEXT,
  p_external_user_id TEXT,
  p_display_name     TEXT  DEFAULT NULL,
  p_username         TEXT  DEFAULT NULL,
  p_profile_pic_url  TEXT  DEFAULT NULL,   -- NEW
  p_metadata_extra   JSONB DEFAULT NULL    -- NEW
) RETURNS JSONB
```

**`upsert_client_contact_identity` — Before (migration 159):**
```sql
FUNCTION public.upsert_client_contact_identity(
  p_client_id        UUID,
  p_organization_id  UUID,
  p_channel_type     TEXT,
  p_external_user_id TEXT,
  p_display_name     TEXT  DEFAULT NULL,
  p_username         TEXT  DEFAULT NULL
) RETURNS JSONB
```

**After (migration 164):**
```sql
FUNCTION public.upsert_client_contact_identity(
  p_client_id        UUID,
  p_organization_id  UUID,
  p_channel_type     TEXT,
  p_external_user_id TEXT,
  p_display_name     TEXT  DEFAULT NULL,
  p_username         TEXT  DEFAULT NULL,
  p_profile_pic_url  TEXT  DEFAULT NULL,   -- NEW
  p_metadata_extra   JSONB DEFAULT NULL    -- NEW
) RETURNS JSONB
```

**`get_omni_contact_with_identities` (updated in migration 164):**
Add `profile_pic_url` to the `row_to_json(c.*)` selection so the ContactSheet can read it without a separate query. (This function currently uses `row_to_json(c.*)` which will automatically include the new column once migration 162 adds it — no code change required beyond verifying the column is present.)

---

### 3d. n8n Workflow Changes

#### `n8n_instagram_agent.json` (CRM repo — `c:\automacoes\CRM\docs\n8n_workflows\`)

Add enrichment sub-flow **for DM events only** (`is_comment === false`), inserted after `ig-extract`, before `ig-build-prompt`:

**Nodes to add:**

1. **`ig-if-dm`** — IF node: `{{ $json.channel_type === 'instagram_dm' }}` → true branch continues to profile fetch; false branch (comments) goes to comment-enrich.

2. **`ig-fetch-profile`** — HTTP Request (POST):
   ```
   URL:  {{ $env.SUPABASE_URL }}/functions/v1/get-meta-profile
   Auth: Bearer {{ $env.SUPABASE_SERVICE_KEY }}
   Body: {
     "connection_id":   "{{ $('ig-extract').first().json.meta_connection_id }}",
     "organization_id": "{{ $('ig-extract').first().json.organization_id }}",
     "channel":         "instagram",
     "user_id":         "{{ $('ig-extract').first().json.sender_id }}"
   }
   ```
   On HTTP error: continue (error branch merges back).

3. **`ig-if-profile-ok`** — IF: `{{ !$json.error && $json.username }}` → true: enrich; false: skip enrichment (merge with next node).

4. **`ig-enrich-client-contact`** — HTTP Request (POST):
   ```
   URL:  {{ $env.SUPABASE_URL }}/rest/v1/rpc/upsert_client_contact_identity
   Body: {
     "p_client_id":        "{{ $('ig-extract').first().json.client_id }}",
     "p_organization_id":  "{{ $('ig-extract').first().json.organization_id }}",
     "p_channel_type":     "instagram",
     "p_external_user_id": "{{ $('ig-extract').first().json.sender_id }}",
     "p_display_name":     "{{ $('ig-fetch-profile').first().json.name }}",
     "p_username":         "{{ $('ig-fetch-profile').first().json.username }}",
     "p_profile_pic_url":  "{{ $('ig-fetch-profile').first().json.profile_pic }}",
     "p_metadata_extra":   {
       "instagram": {
         "follower_count":           "{{ $('ig-fetch-profile').first().json.follower_count }}",
         "is_user_follow_business":  "{{ $('ig-fetch-profile').first().json.is_user_follow_business }}",
         "is_business_follow_user":  "{{ $('ig-fetch-profile').first().json.is_business_follow_user }}"
       }
     }
   }
   ```

5. **`ig-enrich-omni-contact`** — HTTP Request (POST):
   ```
   URL:  {{ $env.SUPABASE_URL }}/rest/v1/rpc/upsert_omni_contact_identity
   Body: same as above, without p_client_id
   ```

**Comment path** (`is_comment === true`): Skip profile fetch. Call both upsert RPCs with only `p_display_name: sender_name` and `p_username: sender_name` (the `from.username` from the payload). No `p_profile_pic_url`.

#### `n8n_facebook_agent.json` (CRM repo)

Add enrichment sub-flow **for DM events only** (`is_comment === false`), after `fb-extract`:

1. **`fb-if-dm`** — IF: `{{ !$json.is_comment }}`

2. **`fb-fetch-profile`** — HTTP Request (POST):
   ```
   URL:  {{ $env.SUPABASE_URL }}/functions/v1/get-meta-profile
   Body: {
     "connection_id":   "{{ $('fb-extract').first().json.meta_connection_id }}",
     "organization_id": "{{ $('fb-extract').first().json.organization_id }}",
     "channel":         "facebook",
     "user_id":         "{{ $('fb-extract').first().json.sender_psid }}"
   }
   ```

3. **`fb-if-profile-ok`** — IF: `{{ !$json.error && $json.first_name }}`

4. **`fb-compose-display-name`** — Set node:
   ```
   fb_display_name = {{ $json.first_name + ' ' + $json.last_name }}
   fb_profile_pic  = {{ $json.profile_pic }}
   ```

5. **`fb-enrich-client-contact`** — HTTP Request (POST): `rpc/upsert_client_contact_identity`
   ```json
   {
     "p_client_id":        "{{ $('fb-extract').first().json.client_id }}",
     "p_organization_id":  "{{ $('fb-extract').first().json.organization_id }}",
     "p_channel_type":     "facebook",
     "p_external_user_id": "{{ $('fb-extract').first().json.sender_psid }}",
     "p_display_name":     "{{ $('fb-compose-display-name').first().json.fb_display_name }}",
     "p_profile_pic_url":  "{{ $('fb-compose-display-name').first().json.fb_profile_pic }}"
   }
   ```

6. **`fb-enrich-omni-contact`** — same without `p_client_id`.

**Comment path**: Call upsert RPCs with `p_display_name: sender_name` only (the `from.name` full name from the payload). No photo.

#### `meta_inbound_client.json` — No changes needed.

---

### 3e. Frontend Changes

**File:** `c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx`

**Change 1 — `OmniContact` interface (add field):**
```ts
interface OmniContact {
  id: string;
  display_name: string | null;
  phone: string | null;
  email: string | null;
  client_id: string | null;
  profile_pic_url: string | null;  // NEW
}
```

**Change 2 — State:**
```ts
const [profilePicUrl, setProfilePicUrl] = useState<string | null>(null);
```

**Change 3 — `loadContact` (set state from RPC data):**
```ts
setProfilePicUrl((rpcData.contact as OmniContact).profile_pic_url ?? null);
```

**Change 4 — Avatar display (add to top of "Dados do contato" section):**
```tsx
{/* Profile photo — read-only, synced from channel enrichment */}
<div className="flex items-center gap-3 mb-3">
  <Avatar className="h-12 w-12 shrink-0">
    {profilePicUrl &&
     (channelType?.startsWith("instagram") || channelType?.startsWith("facebook")) && (
      <AvatarImage src={profilePicUrl} alt="Foto do contato" />
    )}
    <AvatarFallback className="text-sm bg-muted">
      {displayName ? displayName.slice(0, 2).toUpperCase() : "?"}
    </AvatarFallback>
  </Avatar>
  {profilePicUrl && (
    <span className="text-[10px] text-muted-foreground italic leading-tight">
      Foto sincronizada<br />pelo canal
    </span>
  )}
</div>
```

**Change 5 — Import `Avatar, AvatarImage, AvatarFallback`** from `@/components/ui/avatar` (add to existing import list if not present).

---

## 4. Data-Flow Diagrams

### Instagram DM
```
Meta Webhook
    │
    ▼
meta-webhook-client (Edge Fn)
  ├─ event_type="instagram_dm", sender_id=IGSID, sender_name=null
  ├─ creates client_channel_contacts (display_name=IGSID, profile_pic_url=null)
  ├─ upsert_omni_contact_identity (display_name=null, username=null)
  └─ fire-and-forget → n8n instagramAgentWebhookUrl
          │
          ▼
       n8n Instagram Agent
          ├─ ig-extract  (sender_id=IGSID, is_comment=false)
          ├─ ig-fetch-profile → POST /get-meta-profile
          │       { channel:"instagram", user_id:IGSID, connection_id, org_id }
          │    └─ get-meta-profile (Edge Fn)
          │         ├─ resolve token via meta-credential-provider (X-Internal-Secret)
          │         ├─ GET graph.facebook.com/v19.0/{IGSID}
          │         │     ?fields=name,username,profile_pic,follower_count,...
          │         └─ returns { name, username, profile_pic, follower_count, ... }
          ├─ ig-enrich-client-contact
          │    └─ rpc/upsert_client_contact_identity
          │         { display_name, username, profile_pic_url, metadata_extra }
          │         → sets profile_pic_url on client_channel_contacts
          │         → auto_merge_instagram_client_contacts() fires if username match
          ├─ ig-enrich-omni-contact
          │    └─ rpc/upsert_omni_contact_identity
          │         → sets profile_pic_url on omni_contacts
          │         → auto_merge_instagram_contacts() fires if username match
          └─ ig-build-prompt → AI → ig-send-dm-reply
```

### Instagram Comment
```
Meta Webhook
    │
    ▼
meta-webhook-client
  ├─ event_type="instagram_comment"
  │   sender_id=from.id, sender_name=from.username
  └─ fire-and-forget → n8n
          │
          ▼
       n8n Instagram Agent
          ├─ ig-extract (is_comment=true, sender_name="clienteexemplo")
          ├─ [NO profile API call — comments don't satisfy consent gate]
          ├─ ig-enrich-client-contact
          │    └─ rpc/upsert_client_contact_identity
          │         { p_display_name: sender_name, p_username: sender_name }
          │         no profile_pic_url (null → not overwritten)
          │         → auto_merge fires if username matches DM contact
          └─ ig-enrich-omni-contact
               └─ rpc/upsert_omni_contact_identity (same)
```

### Facebook DM
```
Meta Webhook
    │
    ▼
meta-webhook-client
  ├─ event_type="facebook_dm", sender_id=PSID, sender_name=null
  └─ fire-and-forget → n8n facebookAgentWebhookUrl
          │
          ▼
       n8n Facebook Agent
          ├─ fb-extract (is_comment=false, sender_psid=PSID)
          ├─ fb-fetch-profile → POST /get-meta-profile
          │       { channel:"facebook", user_id:PSID, connection_id, org_id }
          │    └─ get-meta-profile (Edge Fn)
          │         ├─ resolve token via meta-credential-provider
          │         ├─ GET graph.facebook.com/v19.0/{PSID}
          │         │     ?fields=first_name,last_name,profile_pic
          │         └─ returns { first_name:"João", last_name:"Silva", profile_pic }
          ├─ fb-compose-display-name
          │    └─ n8n Set node: display_name = "João Silva"
          ├─ fb-enrich-client-contact
          │    └─ rpc/upsert_client_contact_identity
          │         { p_display_name:"João Silva", p_profile_pic_url }
          │         [PSID normalization already unifies facebook_dm + facebook_comment]
          └─ fb-enrich-omni-contact → rpc/upsert_omni_contact_identity (same)
```

### Facebook Comment
```
Meta Webhook
    │
    ▼
meta-webhook-client
  ├─ event_type="facebook_comment"
  │   sender_id=from.id (=PSID), sender_name=from.name (full name "João Silva")
  └─ fire-and-forget → n8n
          │
          ▼
       n8n Facebook Agent
          ├─ fb-extract (is_comment=true, sender_name="João Silva")
          ├─ [NO profile API call — no photo for FB comments]
          ├─ fb-enrich-client-contact
          │    └─ rpc/upsert_client_contact_identity
          │         { p_display_name: "João Silva" }
          │         [same PSID → same contact as FB DM if DM exists]
          └─ fb-enrich-omni-contact → rpc/upsert_omni_contact_identity (same)
```

### WhatsApp
```
[NO CHANGE — WhatsApp flow unaffected by this feature]
```

---

## 5. Auto-Merge SQL Pseudocode

### Instagram Auto-Merge (omni_contacts side)

Called from within `upsert_omni_contact_identity` (migration 164) when `channel='instagram'` AND `p_username IS NOT NULL`.

```sql
-- Migration 165
CREATE OR REPLACE FUNCTION public.auto_merge_instagram_contacts(
  p_contact_id      UUID,   -- the just-upserted contact (DM or comment)
  p_organization_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_norm_username   TEXT;
  v_other_id        UUID;
  v_winner_id       UUID;
  v_loser_id        UUID;
  v_winner_pic      TEXT;
  v_other_pic       TEXT;
  v_winner_created  TIMESTAMPTZ;
  v_other_created   TIMESTAMPTZ;
  v_merge_result    JSONB;
BEGIN
  -- 1. Get normalized username of the just-upserted contact
  SELECT LOWER(TRIM(LEADING '@' FROM COALESCE(i.username, '')))
  INTO v_norm_username
  FROM public.omni_contact_identities i
  WHERE i.contact_id      = p_contact_id
    AND i.organization_id = p_organization_id
    AND i.channel_type    = 'instagram'
    AND i.username IS NOT NULL
  LIMIT 1;

  IF v_norm_username IS NULL OR v_norm_username = '' THEN
    RETURN jsonb_build_object('merged', false, 'reason', 'no_username');
  END IF;

  -- 2. Find another instagram identity with the same normalized username,
  --    different contact_id, not already merged
  SELECT i.contact_id INTO v_other_id
  FROM public.omni_contact_identities i
  JOIN public.omni_contacts c ON c.id = i.contact_id
  WHERE i.organization_id = p_organization_id
    AND i.channel_type    = 'instagram'
    AND LOWER(TRIM(LEADING '@' FROM COALESCE(i.username, ''))) = v_norm_username
    AND i.contact_id     <> p_contact_id
    AND c.merged_into_id IS NULL
  LIMIT 1;

  IF v_other_id IS NULL THEN
    RETURN jsonb_build_object('merged', false, 'reason', 'no_match');
  END IF;

  -- 3. Survivor rule:
  --    a) Contact with profile_pic_url wins
  --    b) Tie → earlier created_at wins
  SELECT c1.profile_pic_url, c1.created_at,
         c2.profile_pic_url, c2.created_at
  INTO v_winner_pic, v_winner_created, v_other_pic, v_other_created
  FROM public.omni_contacts c1
  CROSS JOIN public.omni_contacts c2
  WHERE c1.id = p_contact_id AND c2.id = v_other_id;

  IF v_winner_pic IS NOT NULL AND v_other_pic IS NULL THEN
    v_winner_id := p_contact_id; v_loser_id := v_other_id;
  ELSIF v_other_pic IS NOT NULL AND v_winner_pic IS NULL THEN
    v_winner_id := v_other_id;   v_loser_id := p_contact_id;
  ELSIF v_winner_created <= v_other_created THEN
    v_winner_id := p_contact_id; v_loser_id := v_other_id;
  ELSE
    v_winner_id := v_other_id;   v_loser_id := p_contact_id;
  END IF;

  -- 4. Execute merge (reuses existing migration-147 function)
  SELECT public.merge_omni_contacts(v_winner_id, v_loser_id, NULL)
  INTO v_merge_result;

  RETURN jsonb_build_object(
    'merged',      true,
    'winner_id',   v_winner_id,
    'loser_id',    v_loser_id,
    'username',    v_norm_username,
    'merge_result', v_merge_result
  );
END; $$;

GRANT EXECUTE ON FUNCTION public.auto_merge_instagram_contacts(UUID, UUID)
  TO authenticated, anon, service_role;
```

The `auto_merge_instagram_client_contacts(p_contact_id, p_client_id, p_organization_id)` function follows the same logic but operates on `client_contact_identities` + `client_channel_contacts` and calls `merge_client_contacts`.

### Facebook Merge

**No new auto-merge function needed.** The existing channel normalization (migrations 149/159) maps both `facebook_dm` and `facebook_comment` to canonical `facebook`. Because `external_user_id` = PSID for both event types (PSID is consistent per user per Page), the upsert RPCs already handle identity unification via:

```sql
ON CONFLICT (organization_id, channel_type, external_user_id)
DO UPDATE SET display_name = COALESCE(EXCLUDED.display_name, ...),
              username     = COALESCE(EXCLUDED.username, ...)
```

A DM from PSID-X and a comment from the same user (also PSID-X, same Page) will always resolve to the same `omni_contact_identities` row at upsert time — no extra merge step required.

---

## 6. Verification Plan

### Build / Typecheck
```bash
# C8 Control repo — frontend
cd "c:\automacoes\C8 Control"
npx tsc --noEmit

# Edge Function (Deno)
deno check supabase/functions/get-meta-profile/index.ts
```

### SQL Scenarios

1. **IG DM enrichment:** Upsert an `instagram` identity with no username → call `upsert_omni_contact_identity` with `p_username='testuser', p_profile_pic_url='https://cdn.example.com/pic.jpg', p_metadata_extra='{"instagram":{"follower_count":100}}'` → verify `omni_contacts.profile_pic_url` is set, `omni_contact_identities.username='testuser'`, `omni_contacts.metadata->'instagram'->>'follower_count' = '100'`.

2. **`profile_pic_url` always updated:** Call again with a different URL → verify the new URL replaces the old one (unconditional overwrite when `p_profile_pic_url IS NOT NULL`).

3. **IG auto-merge (DM + comment):** Create two contacts — DM identity (IGSID-A, username=null) and comment identity (from.id-B, username='testuser'). Enrich DM contact with `p_username='testuser'` → verify `merge_omni_contacts` was called, both identities point to winner, loser has `merged_into_id` set, conversations re-pointed.

4. **IG auto-merge — concurrent safety:** Two simultaneous upserts for same org/channel/user_id → `ON CONFLICT` ensures no duplicate contact; second auto-merge call finds `loser_already_merged` → returns gracefully.

5. **FB DM + comment PSID unification:** Upsert `facebook` identity with PSID-X (from DM). Then upsert comment with same PSID-X → verify single contact row, no duplicate, `display_name` preserved via COALESCE.

6. **FB profile enrichment via n8n compose:** Simulate n8n composing `display_name = "João Silva"` → upsert with `p_display_name="João Silva", p_profile_pic_url='https://...'` → verify `display_name` and `profile_pic_url` set on contact.

7. **Survivor rule (IG merge):** Contact A has `profile_pic_url` (DM-enriched), Contact B does not (comment-only) → merge triggered → verify A is winner regardless of created_at order.

8. **WhatsApp unchanged:** Upsert WhatsApp identity → verify no merge logic fires, no error, `profile_pic_url` stays null.

### Form Display

- Open ContactSheet for an enriched IG DM contact → photo renders at top of sheet.
- Open ContactSheet for an IG comment contact (no photo) → initials fallback renders.
- Open ContactSheet for a WhatsApp contact → no avatar section rendered (channelType guard).
- TypeScript: `OmniContact.profile_pic_url` required field resolves cleanly (no `never` or type error).

---

## 7. Risk Register

| Risk | Severity | Likelihood | Mitigation |
|---|---|---|---|
| **FB `from.id` ≠ PSID on some page configurations** (e.g., comments from Instagram DMs routed through Business Suite) | High | Low | PSID normalization already handles standard case. Monitor for duplicate FB contacts with same display_name post-launch; existing manual merge UI is the fallback. |
| **IG profile API consent failure (DM not fully established)** | Medium | Medium | `get-meta-profile` returns `{ error: "consent_required" }` (200); n8n skips enrichment, workflow continues. No regression from current behavior. |
| **Token exposure** | Critical | Low | `access_token` never logged or returned. `resolveToken()` pattern verified in `resolve-igsid`. Function code review required before deploy. |
| **IG auto-merge false positive** | Medium | Low | Instagram usernames are globally unique; scope is per-org. Risk is negligible in practice. Loser contact is marked `merged_into_id`, not deleted — recoverable if wrong. |
| **Merge race condition (concurrent upserts)** | Medium | Low | `merge_omni_contacts` checks `merged_into_id IS NULL` before merging. Second concurrent call returns `loser_already_merged` → no double-merge. |
| **Meta CDN photo URL expiry** | Low | High | **Mitigated:** upsert RPC always overwrites `profile_pic_url` unconditionally when a new value arrives — every new DM event triggers a fresh enrichment call that replaces the stored URL. No stale URL concern for active contacts. |
| **Banco B accidental DDL** | Critical | Low | Design confirmed: no `crm_contacts` or other Banco B changes. Implementer must not add Banco B columns without following `bank-b-schema-sync` rule. Enforced by this document and the workspace rule. |
| **`profile_pic_url` stale after long inactivity** | Low | Low | Contacts who haven't sent a new DM in days/weeks may have an expired URL. Acceptable trade-off; a future "Refresh profile" button in ContactSheet can force re-enrichment on demand. |
| **Graph API v19.0 deprecation (est. Feb 2026)** | Medium | Certain | Single-line fix (`const GRAPH = ...`). Set calendar reminder Q4 2025. |

---

## 8. Assumptions & Open Notes

1. n8n receives `meta_connection_id` and `organization_id` in the webhook payload — confirmed in `meta-webhook-client` source.
2. Facebook `from.id` in comments equals the Messenger PSID for the same Page — consistent with Meta platform behavior; if proven wrong in production, manual merge remains available.
3. `get_omni_contact_with_identities` uses `row_to_json(c.*)` — the new `profile_pic_url` column will automatically appear in the output once migration 162 adds it. No SQL code change needed in the RPC itself, only in the TypeScript interface.
4. `Avatar/AvatarImage/AvatarFallback` from `@/components/ui/avatar` are already in the project — confirmed via `ParticipantsList.tsx` and `NewConversationModal.tsx` imports.
5. Migration 163 slot is intentionally skipped. The implementer should not create a file named `163_*.sql` for this feature, to avoid numbering confusion.

---

## 9. Response to Approval Adjustments

### Adjustment 1 (sign-off): Drop first_name/last_name DB columns

**Applied:** Migration 163 dropped. `p_first_name`/`p_last_name` params removed from migration 164 RPC signatures. `get-meta-profile` still returns them as separate JSON fields for n8n to compose. n8n Facebook workflow includes `fb-compose-display-name` Set node.

### Adjustment 2 (in-flight): profile_pic_url always overwrites

**Applied:** Removed the `WHERE profile_pic_url IS NULL` guard from migration 164 upsert behavior. The update is now unconditional when `p_profile_pic_url IS NOT NULL`:

```sql
-- profile_pic_url: always replace (Meta CDN URLs expire; fresh DM = fresh URL)
UPDATE public.omni_contacts
SET profile_pic_url = p_profile_pic_url
WHERE id = v_contact_id
  AND p_profile_pic_url IS NOT NULL;

-- display_name and username: COALESCE-preserving (richer existing values kept)
-- handled by ON CONFLICT DO UPDATE SET
--   display_name = COALESCE(EXCLUDED.display_name, omni_contact_identities.display_name),
--   username     = COALESCE(EXCLUDED.username, omni_contact_identities.username)
```

**Rationale incorporated:** Every new DM triggers a fresh `get-meta-profile` call that returns a fresh Meta CDN URL. Always storing the latest URL means the displayed photo stays valid for active contacts without any additional cache layer. Inactive contacts (no new DMs) may eventually show a broken image — documented as acceptable trade-off in the risk register.

Risk register updated: removed "First wins photo guard" and "stale after username change" rows; replaced "Meta CDN expiry" row with the mitigated version.

---

*End of design document. Version 1.2 — approved with two adjustments applied.*
