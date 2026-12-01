# Code Review — C8 Control Users Tab / Password Reset / Security Question

Commits reviewed: `a7c0c52` (main implementation) and `0cc4039` (NFD normalization fix).  
Audit ground truth: `.agents/tasks/c8control-users-tab-audit.md`.

---

## Item-by-Item Findings

### 1. c8-data-proxy `full_name` ✅
`supabase/functions/c8-data-proxy/index.ts` SELECTs `full_name` and maps `name: u.full_name ?? null`. Satisfies requirement.

### 2. Reenviar Convite button in C8TenantDetail ✅
`C8TenantDetail.tsx` lines 192–202: `useEffect` calls `c8-data-proxy` with `action="users"` and service-role (bypasses RLS); derives `primaryUserInvitePending` from `invite_pending === true || last_seen_at === null` (line 200). Button at line 844 is guarded by `canEdit && primaryUserInvitePending === true`. `handleResendInvite` (line 626) sends `user_id` or falls back to `tenant_id`. Satisfies requirement.

### 3. c8-reset-password individual user ✅
`user_id` path (lines 76–86): queries `dashboard_users WHERE auth_user_id = user_id`, returns 404 if not found, then runs the full temp-password flow. `tenant_id` path (lines 87–97) is preserved unchanged. Backward compat confirmed.

### 4. CrmUsersList per-row buttons ✅
"Reset Senha" appears for every row with `auth_user_id ?? user_id` present and `!is_support` (line 160). "Reenviar Convite" appears when additionally `invite_pending === true || last_access_at === null` (line 170). Both have per-user loading state. Satisfies requirement.

### 5. client-dashboard-auth force_password_change ✅
Reads `userMetadata.temp_password_expires_at` and returns 401 if expired (lines ~156–160). Reads `userMetadata.force_password_change` and includes `force_password_change` in the JSON response (line ~163). Satisfies requirement.

### 6. SetPasswordPage Bank A only ✅
No runtime references to `get_client_by_slug`, `createClientSupabase`, `client_supabase_url`, or `client_supabase_anon_key` (the only match in the file is a comment in the JSDoc header, not executable code). Uses `supabase` from `@/lib/supabase`. Includes security question select + answer field. Calls `auth.updateUser` with `secret_question` and `secret_answer_hash`. Satisfies requirement.

### 7. Secret question in recovery flow — PARTIAL ⚠️

**Edge function `secret-question/index.ts` `verify-answer`**: redirects to `/public/dashboard/${slug}/redefine-senha` ✅  
**`PublicDashboardLoginPage.tsx` recovery view**: calls `secret-question get-question`, shows the answer field when a question exists, calls `verify-answer` before sending the recovery email ✅  

However, there is a **correctness blocker** in the `force_password_change` redirect that is part of item 5's implementation but affects the full user journey — described below.

### 8. RecoverySetPasswordPage security question ✅
Includes security question select (using `SECURITY_QUESTIONS` constant) and answer field. `handleSubmit` applies NFD normalization, computes SHA-256 hash, and calls `supabase.auth.updateUser` with `secret_question` and `secret_answer_hash`. Satisfies requirement.

### 9. Migration 177 ✅
`migrations/177_security_question.sql` exists, adds `security_question` and `security_answer_hash` to `dashboard_users` using `ADD COLUMN IF NOT EXISTS`. `provision-client-db/index.ts` and `bank_b_full_schema.sql` show no diff in `HEAD~2..HEAD`.

### 10. Build ✅
Both commit messages report `npm run build -- SUCCESS (3880 modules, no errors)`.

---

## Blockers

### B1 — `navigate` path after `force_password_change` does not match the registered route

**File:** `src/pages/PublicDashboardLoginPage.tsx`, line 195  
**Evidence:**  
```ts
navigate(`/${resolvedSlug}/set-password`, { replace: true });
```
The route is registered at `/public/dashboard/:slug/set-password` (`App.tsx` line 198). There is no `/:slug/set-password` route anywhere in the router.  

**Consequence:** When a client user logs in with a temporary password (triggering `force_password_change = true`), `navigate()` sends them to `/${slug}/set-password`, which matches no route and renders a blank/404 page. The `SetPasswordPage` is never shown. The entire temp-password → force-password-change flow, which was broken before this change and is the core fix for item 5, remains broken in production on the main app domain.  

The `C8ControlDomainRouter` does rewrite `/${slug}/set-password` → `/public/dashboard/${slug}/set-password`, but only when `window.location.hostname === "app.c8control.com.br"`. The login page at `/public/dashboard/:slug/login` is accessible from any domain, so users on the main maestria.com domain hit this bug.  

**Correction:** Change line 195 to:
```ts
navigate(`/public/dashboard/${resolvedSlug}/set-password`, { replace: true });
```
