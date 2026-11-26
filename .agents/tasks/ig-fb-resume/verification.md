# Verification Report — Instagram & Facebook Profile Enrichment Resume

Step: integration-and-fix (VERIFICATION pass — `review.json` did NOT exist).
Workflow: `wf_791bc9447b741bfe`.
Scope: only the two files the implementation steps changed —
`c:\automacoes\CRM\docs\n8n_workflows\n8n_facebook_agent.json` and
`c:\automacoes\C8 Control\src\pages\public-dashboard\OmnichannelInboxPage.tsx` —
plus cross-cutting checks that no Banco B files were touched.

Outcome: **ALL CHECKS PASS. No fixes were required. Nothing new to commit.**
Both target files are already committed: C8 Control `b9a5ec6`, CRM `ced243d`.

---

## Check 1 — Migration files exist in BOTH repos

Files expected under both `c:\automacoes\C8 Control\migrations\` and
`c:\automacoes\CRM\migrations\`:
`162_contact_profile_pic.sql`, `164_upsert_with_profile_pic.sql`,
`165_auto_merge_instagram_contacts.sql`.

Command:
```powershell
$c8="c:\automacoes\C8 Control\migrations"; $crm="c:\automacoes\CRM\migrations"
Get-ChildItem $c8 -Filter "16*.sql" | Where-Object { $_.Name -match "162_contact_profile_pic|164_upsert_with_profile_pic|165_auto_merge_instagram_contacts" } | Select Name,Length
# (same for $crm)
```

Result: PASS. All three exist in both repos with matching sizes:
- `162_contact_profile_pic.sql` — 443 bytes (both)
- `164_upsert_with_profile_pic.sql` — 9787 bytes (both)
- `165_auto_merge_instagram_contacts.sql` — 6783 bytes (both)

## Check 2 — `get-meta-profile` Edge Function exists in both repos

Command:
```powershell
Test-Path "c:\automacoes\C8 Control\supabase\functions\get-meta-profile\index.ts"
Test-Path "c:\automacoes\CRM\supabase\functions\get-meta-profile\index.ts"
```

Result: PASS. Both exist. C8 Control copy = 9172 bytes; CRM mirrors it.
Mirror confirmation (identical):
```powershell
Compare-Object (Get-Content "...\C8 Control\supabase\functions\get-meta-profile\index.ts") `
               (Get-Content "...\CRM\supabase\functions\get-meta-profile\index.ts")
```
Result: IDENTICAL (no differences).

## Check 3 — Both n8n workflow JSONs exist

```powershell
Test-Path "...\CRM\docs\n8n_workflows\n8n_facebook_agent.json"   # EXISTS (33647 bytes)
Test-Path "...\CRM\docs\n8n_workflows\n8n_instagram_agent.json"  # EXISTS (35665 bytes)
```
Result: PASS.

## Check 4 — NO Banco B files were modified by this work

(a) `--stat` of every commit from this work:

C8 Control:
```powershell
git -C "c:\automacoes\C8 Control" show --stat --oneline 935c092  # migrations 162,164,165 only
git -C "c:\automacoes\C8 Control" show --stat --oneline 9c6aca0  # get-meta-profile/index.ts only
git -C "c:\automacoes\C8 Control" show --stat --oneline b9a5ec6  # OmnichannelInboxPage.tsx only (+23)
```
CRM:
```powershell
git -C "c:\automacoes\CRM" show --stat --oneline 09ee24d  # migrations 162,164,165 only
git -C "c:\automacoes\CRM" show --stat --oneline b11030d  # get-meta-profile/index.ts only
git -C "c:\automacoes\CRM" show --stat --oneline 800a07c  # n8n_instagram_agent.json only
git -C "c:\automacoes\CRM" show --stat --oneline ced243d  # n8n_facebook_agent.json only (+159/-5)
```
Result: every commit touched ONLY its expected file(s). No commit touched
`migrations/bank_b_full_schema.sql` or `supabase/functions/provision-client-db/index.ts`.

(b) Explicit grep of the three new migrations for Banco B references:
```powershell
Select-String -Path "<both repos>\migrations\{162,164,165}.sql" -Pattern "bank_b","provision-client-db" -SimpleMatch
```
Result: PASS — no matches (exit code 0, empty). The new migrations are Banco A only
(tables `client_channel_contacts`, `omni_contacts`, and Postgres functions).

(c) Working-tree status of the two Banco B files:
```powershell
git -C "c:\automacoes\C8 Control" status --short -- migrations/bank_b_full_schema.sql supabase/functions/provision-client-db/index.ts
git -C "c:\automacoes\CRM" status --short -- migrations/bank_b_full_schema.sql supabase/functions/provision-client-db/index.ts
```
Result: PASS — empty output in both repos. `bank_b_full_schema.sql` and the
`provision-client-db` inline `BANK_B_FULL_SCHEMA` are untouched. The
`bank-b-schema-sync` rule is NOT triggered.

(Note: the broad `bank_b` grep across all migrations returns matches, but only
inside pre-existing files — `065_*`, `073_*`, `074_*`, `075_*`, `082_*`,
`149_*/150_*/151_*/152_*` schema-migration version stamps, and the `bank_b_*`
files themselves — never inside 162/164/165.)

## Check 5 — Facebook n8n JSON is syntactically valid

```powershell
Get-Content "...\CRM\docs\n8n_workflows\n8n_facebook_agent.json" -Raw | ConvertFrom-Json
```
Result: PASS. Parses cleanly. 38 nodes, version `1.3.0`.
- Node ids unique: total=38, unique=38 (NO_DUPLICATE_IDS).
- The previously-broken `fb-get-ai-settings` node is restored and present.
- All 7 new enrichment nodes present:
  `fb-if-dm`, `fb-fetch-profile`, `fb-if-profile-ok`,
  `fb-enrich-client-contact`, `fb-enrich-omni-contact`,
  `fb-enrich-client-contact-comment`, `fb-enrich-omni-contact-comment`.
- Connection wiring verified correct (matches plan exactly):
  - `fb-get-ai-settings → fb-if-dm` (NOT → fb-if-bot-active).
  - `fb-if-dm` [true=DM] → `fb-fetch-profile`; [false=comment] → `fb-enrich-client-contact-comment`.
  - `fb-fetch-profile → fb-if-profile-ok`.
  - `fb-if-profile-ok` [true] → `fb-enrich-client-contact`; [false] → `fb-if-bot-active`.
  - `fb-enrich-client-contact → fb-enrich-omni-contact → fb-if-bot-active`.
  - `fb-enrich-client-contact-comment → fb-enrich-omni-contact-comment → fb-if-bot-active`.
  - All other original connection edges preserved (incl. the pre-existing
    referenced-but-undefined `fb-lookup-connection` references, left verbatim,
    matching the Instagram reference agent's `ig-lookup-connection` pattern).

Instagram reference JSON also validated: parses OK, 40 nodes, version `1.3.0`,
enrichment nodes present, `ig-get-ai-settings → ig-montar-contexto`.

## Check 6 — Frontend TypeScript check

```powershell
cd "c:\automacoes\C8 Control"; npx tsc --noEmit
```
Result: PASS — `TSC_EXIT=0`, no type errors.

Confirmed the `ContactSheet` change in `OmnichannelInboxPage.tsx` matches the
plan exactly:
- L38: `import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";`
- L347–353: `OmniContact` interface extended with `profile_pic_url: string | null;`
- L395: `const [profilePicUrl, setProfilePicUrl] = useState<string | null>(null);`
- L433: contact branch sets `setProfilePicUrl((rpcData.contact as OmniContact).profile_pic_url ?? null);`
- L467: `rpcData2` fallback branch sets it from the fallback contact.
- L482: empty-form `else` branch calls `setProfilePicUrl(null);`
- L686–704: read-only avatar block inserted right after the "Dados do contato"
  label and before the inputs — `<Avatar>` with `AvatarImage` (guarded by
  `channelType?.startsWith("instagram") || channelType?.startsWith("facebook")`)
  and `AvatarFallback` showing `displayName.slice(0,2).toUpperCase()`, plus the
  "Foto sincronizada pelo canal" caption. `profile_pic_url` is read-only (no edit
  field, not in the `handleSave` payload).

## Check 7 — Edge Function syntax (Deno not on PATH → manual verification)

```powershell
Get-Command deno -ErrorAction SilentlyContinue  # => DENO_NOT_ON_PATH
```
Deno is not installed, so `deno check` could not run. Instead the function was
read and compared against the working `resolve-igsid/index.ts`.

Result: PASS (manual). `get-meta-profile/index.ts` is syntactically sound and
follows the identical, proven patterns of `resolve-igsid`:
- Same esm import: `import { createClient } from "https://esm.sh/@supabase/supabase-js@2";`
- Same `const GRAPH = "https://graph.facebook.com/v19.0";`
- Same `corsHeaders` + `json()` helper.
- Same `resolveToken()` via `meta-credential-provider` with `X-Internal-Secret`.
- Same `Deno.serve(async (req) => { ... })` shape with the same JWT-split +
  anon-`getUser` auth fallback.
- Braces balanced (opening `Deno.serve(async (req) => {` … closing `});`).
- Response shapes match the plan and the user's expected payload:
  - Instagram: `{ channel, user_id, name, username, profile_pic, follower_count, is_user_follow_business, is_business_follow_user }`.
  - Facebook: `{ channel, user_id, first_name, last_name, name (= first_name + " " + last_name, composed server-side), profile_pic }`.
  - Soft failures return 200 with an `error` field; hard failures 400/401/405.

---

## Commit state

- C8 Control HEAD: `b9a5ec6` (feat: exibir foto do perfil no cadastro do contato).
- CRM HEAD: `ced243d` (feat: add Facebook profile enrichment sub-flow to n8n workflow).
- Both target files are committed and not in the modified-files list.
- Each repo has pre-existing unrelated uncommitted changes (other work-in-progress,
  `supabase/.temp/*`, unrelated migrations/components); these are out of scope and
  were left untouched.
- No fixes were required by this verification pass, so no new commits were made.
