# Implementation Plan — Omnichannel Agent Webhooks + Per-Channel Config

## Background

- **Errors 409/400** on `ensure_client_agent` / `set_agent_status` are pre-existing FK issues unrelated to this plan.  
- This plan covers: (a) 3 new chat webhook fields in settings, (b) routing in the meta-webhook-client Edge Function, (c) per-channel overrides in `agent_configs`, and (d) a 4-tab rewrite of `ChatbotAgentePage`.

---

- [ ] 1. **Add 3 chat webhook fields to `N8nConfig` in CRM**

  Add `whatsappAgentWebhookUrl`, `instagramAgentWebhookUrl`, `facebookAgentWebhookUrl` as optional `string` fields to the `N8nConfig` interface.

  Files: `c:\automacoes\CRM\src\types\settings.ts`

  Verify: `cd "c:\automacoes\CRM" && npx tsc --noEmit` — no type errors.

---

- [ ] 2. **Add the same 3 fields to `N8nConfig` in C8 Control**

  Mirror the identical field additions. The C8 Control settings type must stay in sync with CRM's so the shared provisioning path compiles.

  Files: `c:\automacoes\C8 Control\src\types\settings.ts`

  Verify: `cd "c:\automacoes\C8 Control" && npx tsc --noEmit` — no type errors.

---

- [ ] 3. **Add a `chat` section to `N8nSection.tsx`**

  Append a new entry `'chat'` to the `FIELD_DEFS` array (or equivalent rendering logic) with three `SettingsInput` rows:
  - label `"WhatsApp Agent Webhook"` → field `whatsappAgentWebhookUrl`
  - label `"Instagram Agent Webhook"` → field `instagramAgentWebhookUrl`
  - label `"Facebook Agent Webhook"` → field `facebookAgentWebhookUrl`

  The section header should read **"Chat / Agente IA"** and follow the same pattern as the existing `'c8'` section (header string + map over fields).

  Files: `c:\automacoes\CRM\src\components\settings\N8nSection.tsx`

  Verify: `cd "c:\automacoes\CRM" && npm run build` — build succeeds, new section renders in the settings page.

---

- [ ] 4. **Route by `channelType` in `meta-webhook-client` Edge Function**

  In the step-8 webhook dispatch block, replace the single `config.metaInboundClientWebhookUrl` call with a switch on `channelType`:
  - `'whatsapp'` → `config.whatsappAgentWebhookUrl`
  - `'instagram_dm'` | `'instagram_comment'` → `config.instagramAgentWebhookUrl`
  - `'facebook_dm'` | `'facebook_comment'` → `config.facebookAgentWebhookUrl`

  Fall back gracefully (log a warning, do not throw) if the resolved URL is empty/undefined so existing deployments without the new fields don't break.

  Files: `c:\automacoes\CRM\supabase\functions\meta-webhook-client\index.ts`

  Verify: `cd "c:\automacoes\CRM" && npx supabase functions deploy meta-webhook-client --dry-run` (or `deno check supabase/functions/meta-webhook-client/index.ts` if Supabase CLI dry-run is unavailable) — no compile errors.

---

- [ ] 5. **Migration 137: add per-channel override columns + `upsert_agent_config_v2` RPC**

  ### 5a. Migration file (Banco A — CRM)

  Create `c:\automacoes\CRM\migrations\137_agent_configs_channel_overrides.sql`.

  Add 12 nullable columns to `public.agent_configs` (all `IF NOT EXISTS` style via `DO $$ BEGIN … END $$`):

  | Column | Type | Description |
  |---|---|---|
  | `wa_tone` | TEXT | WhatsApp tone override |
  | `wa_formality` | INTEGER | WhatsApp formality override |
  | `wa_response_length` | TEXT | WhatsApp response_length override |
  | `wa_instructions` | TEXT | WhatsApp channel-specific instructions |
  | `ig_tone` | TEXT | Instagram tone override |
  | `ig_formality` | INTEGER | Instagram formality override |
  | `ig_response_length` | TEXT | Instagram response_length override |
  | `ig_instructions` | TEXT | Instagram channel-specific instructions |
  | `fb_tone` | TEXT | Facebook tone override |
  | `fb_formality` | INTEGER | Facebook formality override |
  | `fb_response_length` | TEXT | Facebook response_length override |
  | `fb_instructions` | TEXT | Facebook channel-specific instructions |

  Then create `upsert_agent_config_v2` as a new function (do **not** drop `upsert_agent_config` — keep backward compat). It takes the original 25 params plus 12 channel-override params (all nullable) and upserts all 37 columns. Include `DROP FUNCTION IF EXISTS upsert_agent_config_v2(…)` before `CREATE OR REPLACE` to handle signature changes safely. Grant EXECUTE to `authenticated, anon, service_role`. Register version `137_agent_configs_channel_overrides`.

  Files: `c:\automacoes\CRM\migrations\137_agent_configs_channel_overrides.sql`

  ### 5b. Mirror migration in C8 Control

  Create the identical file in C8 Control migrations (same SQL, same idempotency guards). The `agent_configs` table in Bank A (CRM) is the authoritative store, but the C8 Control DB also has this table (migration 106 exists in both), so both need the ALTER.

  Files: `c:\automacoes\C8 Control\migrations\137_agent_configs_channel_overrides.sql`

  ### 5c. Update `bank_b_full_schema.sql` and `provision-client-db` inline schema

  The `agent_configs` table is part of the Banco B schema (present in migration 106 for both repos). Add the 12 new columns to the `CREATE TABLE IF NOT EXISTS public.agent_configs` block in `bank_b_full_schema.sql`, and increment the schema version to the next `bank_b_full_schema_vN`. Mirror the same column additions inside the `BANK_B_FULL_SCHEMA` variable in `provision-client-db/index.ts`.

  Files:
  - `c:\automacoes\CRM\migrations\bank_b_full_schema.sql`
  - `c:\automacoes\CRM\supabase\functions\provision-client-db\index.ts`

  Verify: `cd "c:\automacoes\CRM" && npx tsc --noEmit` — no errors. Manually inspect that all 12 columns appear in the migration, the full schema, and the inline schema.

---

- [ ] 6. **Rewrite `ChatbotAgentePage.tsx` with 4 tabs**

  Restructure the page around a tab bar with these tabs: **Geral**, **WhatsApp**, **Instagram**, **Facebook**.

  ### Tab: Geral
  All current fields remain exactly as-is (agent_name, agent_role, agent_description, tone, formality, use_emojis, response_length, objective, instructions, behavior_*, handoff_*, respond_outside_hours, outside_hours_message, handles_* toggles, bot_active). This tab saves using `upsert_agent_config_v2` with the channel-override params passed as `null`.

  ### Tabs: WhatsApp / Instagram / Facebook
  Each channel tab contains:
  - **Tom** (tone) select — override for this channel; shows placeholder "Igual ao padrão" when null
  - **Formalidade** (formality) slider — override; null means use default
  - **Tamanho da resposta** (response_length) select — override; null means use default
  - **Instruções específicas** textarea — additional instructions appended to the base prompt for this channel only

  A read-only **Preview do System Prompt** section at the bottom of each channel tab assembles and displays how the merged prompt would look (default fields + this channel's overrides), giving the user immediate feedback. This can be a simple `<pre>` block, no server call needed.

  ### State shape
  Extend `AgentForm` with 12 nullable fields: `wa_tone`, `wa_formality`, `wa_response_length`, `wa_instructions`, `ig_tone`, `ig_formality`, `ig_response_length`, `ig_instructions`, `fb_tone`, `fb_formality`, `fb_response_length`, `fb_instructions`.

  ### Save
  On submit, call `supabase.rpc('upsert_agent_config_v2', { …all 37 params })`. Load via `get_agent_config_for_client` — the RPC already returns the full row including new columns.

  Files: `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotAgentePage.tsx`

  Verify: `cd "c:\automacoes\C8 Control" && npm run build` — build succeeds; open the page and confirm the 4 tabs render, channel overrides save and reload correctly.

---

## Dependency order

Steps 1 and 2 are independent of each other and can be done in parallel, but both must finish before step 6 (which uses the new type fields). Step 5 must finish before step 6 (page calls `upsert_agent_config_v2`). Steps 3 and 4 are independent of steps 5 and 6.
