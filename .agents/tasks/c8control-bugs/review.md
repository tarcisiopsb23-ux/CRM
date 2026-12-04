# Five-bug patch: C8 Control backfill, UTF-8, user fallback, password reset resilience (v2)

This is a second-pass review. The prior pass (2025-01-31-review.md) raised three blocking concerns: wrong-user reset for secondary users, `listUsers()` pagination miss, and an ambiguous invite-button condition. The second commit (`6213f03`) addresses all three. This pass verifies those fixes and checks whether any new concerns were introduced.

**Watch for:** confirmed — the email-only fallback path in `CrmUsersList` creates a new user in `auth.users` during a reset, then immediately overwrites that newly created user's password again in the same request. The temp password used for creation and the temp password sent to the user are different values. The email sent to the user is correct (the second one), but the first creation call sets a password that is immediately discarded — wasted operation, not a security hole.

**Verdict**: APPROVED

---

## High-level view

The wrong-user reset is now fixed: when `body.email` is present, the tenant-path query adds `.eq("real_email", body.email)`, so secondary users target the correct `dashboard_users` row instead of falling through to the primary user by creation order.

The `listUsers()` pagination issue is resolved with a targeted query on `auth.users` via `.schema('auth').from('users').select('id').or(...).maybeSingle()`. No JS-side scan, no 50-result limit, no duplicate-creation risk.

The invite-button condition in `CrmUsersList` now uses named boolean variables (`hasNoAuthId`, `emailOnlyUser`, `hasAuthId`, `neverLoggedIn`) inside an IIFE. The intent is explicit and consistent with the same logic in `C8TenantDetail`.

The edge function's create-then-reset sequence has a minor double-write: when no matching auth user is found, `createUser` sets one temp password and `updateUserById` sets a different one moments later. The user receives the second; the first is never sent. Not a security issue, but the creation call could omit the intermediate password entirely since the update immediately supersedes it.

---

<details>
<summary>Issues (1)</summary>

1. **Double temp-password on new-user creation** — When no existing auth user is found, `createUser` is called with a random temp password, then `updateUserById` is called with a different temp password milliseconds later. The user receives the second password. The first is discarded without being sent anywhere. Not a security hole, but the `createUser` call could pass an empty/throwaway credential and let the `updateUserById` call set the definitive password, removing the dead credential.

</details>

<details>
<summary>Details</summary>

## Double temp-password on new-user creation

In the null-`auth_user_id` create branch:

```typescript
const tempPassword = crypto.randomUUID().replace(/-/g, '').slice(0, 16) + 'Aa1!';
const { data: newUser, error: createErr } = await adminClient.auth.admin.createUser({
  email: internalEmail,
  password: tempPassword,   // ← first password, never sent
  email_confirm: true,
  ...
});
// ...
const tempPassword = generateTempPassword();  // ← second password, different variable scoped above
const { error: updateErr } = await adminClient.auth.admin.updateUserById(dashboardUser!.auth_user_id!, {
  password: tempPassword,   // ← second password, this is what the user receives
  ...
});
```

The `generateTempPassword()` call that produces the user-facing temp password is scoped further down and is a different value from the creation password. The user receives the correct credential. The creation password is never stored, logged, or sent — it is a dead write. The simplest fix is to omit the `password` field from `createUser` (since the account is immediately updated) or to use the same `generateTempPassword()` value for both calls.

</details>

---

<details>
<summary>Files changed</summary>

| File | Change |
|------|--------|
| `migrations/178_dashboard_users_backfill.sql` | New migration 178: INSERT backfill from `crm_client_plans` into `dashboard_users`; `last_seen_at` backfill from `auth.users` |
| `src/components/c8control/C8TenantDetail.tsx` | UTF-8 fixed (3 strings); invite button condition widened; label text conditional on `invite_pending` state |
| `src/components/clients/CrmUsersList.tsx` | Action buttons for users with no `auth_user_id`; email as fallback identifier; named booleans for invite condition |
| `src/hooks/useCrmClientUsers.ts` | `full_name` and `email_fallback` added to interface; fallback query maps both |
| `supabase/functions/c8-reset-password/index.ts` | Tenant-path filtered by `real_email` when `body.email` present; `auth.users` lookup via targeted query; null-`auth_user_id` provisioning path |

Full diff: `git -C c:/automacoes/CRM/.worktrees/c8control-bugs diff main...HEAD`

</details>
