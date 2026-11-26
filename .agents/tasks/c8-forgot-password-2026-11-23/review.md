# Review: c8-forgot-password — 2026-11-23

Commits reviewed: `5a0720a` (C8 Control) · `1a9490c` (CRM)

---

## Checklist results

| # | Item | Result |
|---|------|--------|
| 1 | EF exists in both repos and is identical | ✅ Byte-for-byte identical (git object `45e7369`) |
| 2 | `verify_jwt = false` in both `config.toml` | ✅ Both repos |
| 3 | Dual rate-limit keys `forgot:<IP>` and `forgot_email:<emailNorm>` | ✅ Lines 134–135 of EF |
| 4 | Recovery link only logged via `console.warn` when Resend unavailable | ✅ Lines 338, 358, 371 — only `console.warn` paths |
| 5 | Anonymous callers always get `200 { success: true }` | ✅ Verified — rate-limit hit, no targets, and success paths all return `GENERIC_SUCCESS` without the link |
| 6 | Admin mode returns `sent` count | ✅ Lines 296–299 and 377–381 |
| 7 | Profile 1 uses `getUserById` → `email` (not guessed format) | ✅ Lines 259–267; Profile 2 uses `emailNorm` directly (legit auth.users lookup) |
| 8 | `handleRecovery` in both `PublicDashboardLoginPage.tsx` calls EF | ✅ Both repos |
| 9 | `handleRecovery` in both `C8ControlLoginPage.tsx` calls EF | ✅ Both repos — but see **BLOCKER F-1** |
| 10 | `handleResetPassword` in `CRM/C8ControlTab.tsx` calls EF with admin auth | ✅ Passes `session.access_token` as Bearer |
| 11 | `password_recovery` template in both `useEmailTemplates.ts` with correct slug and variables | ✅ Both repos; `variables: ["client_name", "user_email", "recovery_link", "dashboard_url"]` |
| 12 | `EmailTemplatesTab.tsx` uses `missingSlugs` logic | ✅ Present; `seedDefaults` uses `ignoreDuplicates: true` so idempotent |
| 13 | `RecoverySetPasswordPage.tsx` exists, has validation rules, handles `?code=` and session-in-URL | ✅ 329 lines; 4 rules (len, upper, lower, num); `exchangeCodeForSession` path and fallback `getSession` path |
| 14 | `/redefine-password` route registered in `App.tsx` | ✅ Lazy-loaded route at line +274 |
| 15 | `flowType: "pkce"` added to `src/lib/supabase.ts` | ✅ |
| 16 | TypeScript check passed (pre-existing errors only) | ❌ **BLOCKER F-1** — new error introduced |

---

## Blockers

### F-1 — Missing `supabase` import in `C8 Control / C8ControlLoginPage.tsx`

**File:** `c:\automacoes\C8 Control\src\pages\C8ControlLoginPage.tsx`

**Evidence:** The diff for commit `5a0720a` removes the line:
```
-import { supabase } from "@/lib/supabase";
```
But `supabase` is used at three call sites that remain in the file:
- Line 47: `await supabase.rpc("get_crm_client_by_slug", ...)`
- Line 95: `await supabase.auth.signInWithPassword(...)`
- Line 106: `await supabase.functions.invoke("crm-validate-access", ...)`

The CRM repo's equivalent file correctly retained this import (CRM `C8ControlLoginPage.tsx` line 15: `import { supabase } from "@/lib/supabase"`). The C8 Control version does not.

**Consequence:** TypeScript compile error (`Cannot find name 'supabase'`). The entire login page fails to build, breaking the C8 Control login flow entirely — both normal sign-in and password recovery.

**Correction:** Add back the import:
```ts
import { supabase } from "@/lib/supabase";
```

---

## Non-blocking observations (informational only)

- **Duplicate email scenario:** A CRM user whose real email also exists in `dashboard_users` will receive two recovery emails — one from Profile 2 and one from Profile 1. This is a known design trade-off (user exists in both profiles). Not a new regression introduced by this change.
- **Admin call missing `apikey` header in `C8ControlTab.tsx`:** The admin fetch omits `apikey:` from headers. Supabase Edge Functions running with `verify_jwt = false` do not enforce the anon key, so this does not block the call in production. Not a correctness failure.
- **`missingSlugs` computed but not passed to `seedDefaults.mutate()`:** `seedDefaults` upserts all `DEFAULT_TEMPLATES` with `ignoreDuplicates: true`, so existing slugs are safely skipped. The `missingSlugs` check controls trigger timing only — no data is lost or overwritten.
