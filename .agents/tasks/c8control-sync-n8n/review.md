# C8 Control sync/backfill buttons rewired to n8n webhook

The sync and backfill buttons in the C8 Control module previously called the Edge Function `c8-sync-tenants` directly and never touched n8n. This change reroutes all four buttons (Sincronizar todos, Backfill todos, Sincronizar individual, Backfill individual) to the n8n webhook stored in `organization_integrations.config.c8UpdateSchemaWebhookUrl`, read via `useN8nConfig`. All buttons hit the same webhook and are differentiated only by the `action` field (`sync_all`, `sync_client`, `backfill`); scope is hardcoded to `meta_ads_and_demographics`. A new helper `src/lib/c8SyncWebhook.ts` centralizes the POST, mirroring the existing `callClientOps` pattern in `C8TenantDetail`. No migrations or Edge Functions were touched, so the Banco B schema-sync rule does not apply.

**Watch for:** the helper's success check (`!res.ok && !data.success`) fails open when n8n returns HTTP 200 with a non-`success:true` body, so a workflow that handles its own errors and answers `200 {success:false}` will be reported to the user as a successful sync. This is a faithful copy of the `callClientOps` behavior the task asked for, not a regression, but it's the most important thing to know before trusting the success toast.

**Verdict**: APPROVED

## High-level view

The dispatch model is now a single webhook fan-in: one URL serves three actions via a payload field, with `client_id` present or absent to mean "this client" vs "all clients." The CRM no longer interprets results — it fires the webhook, awaits the n8n response, and reports only "disparada no n8n" rather than a count of synced records.

A new helper `callC8SyncWebhook` wraps the fetch and normalizes n8n's array-or-object responses. It's a near-exact clone of the local `callClientOps`, which means the error/success logic now lives in two places. Consolidating `callClientOps` onto the helper would remove the duplication but is out of scope for this task.

The webhook is called with only a JSON content-type header and no auth token, relying on URL secrecy — identical to the more-sensitive reset-password flow that already calls `c8-client-ops`.

There is no test coverage for the new helper or the rewired handlers, consistent with the rest of the module (the repo has vitest/playwright wired up but zero test files exist under `src`).

<details>
<summary>Issues (4)</summary>

1. **Fail-open success detection** — `callC8SyncWebhook` throws only when `!res.ok && !data.success`, so an n8n workflow that catches its own errors and returns `200 {success:false}` (a common defensive shape) is reported as a successful sync. Consider tightening to throw on `!data.success` (or on an explicit `success:false`) regardless of HTTP status; this would also let the `data.error`/`data.message` surface in the toast.
2. **Duplicated webhook call logic** — `callC8SyncWebhook` and the local `callClientOps` now encode the same fetch + normalize + throw logic. Consider routing `callClientOps` through `callC8SyncWebhook` (or a shared core) to keep one copy of the error contract.
3. **No auth on the webhook request** — the sync webhook is invoked with no auth header or signature, relying solely on URL secrecy. Consistent with the existing `c8-client-ops` reset flow, but worth confirming the n8n endpoint isn't reachable by untrusted parties (e.g. it's not a public test instance).
4. **No tests for the new helper/handlers** — `callC8SyncWebhook` is a pure, easily unit-testable fetch wrapper, and nothing exercises the action-routing/payload shape. The codebase has no existing tests, so this is informational rather than a blocker.

</details>

<details><summary>Details</summary>

### Single-webhook fan-in via `action` field

All four buttons resolve `c8UpdateSchemaWebhookUrl` from `useN8nConfig` and POST through `callC8SyncWebhook`, differing only in the body:

- `sync_all` — `{ action, organization_id, scope }` (C8TenantList)
- `backfill` (all) — `{ action: "backfill", organization_id, scope }` (C8TenantList)
- `sync_client` — `{ action, organization_id, client_id, client_name, scope }` (C8TenantDetail)
- `backfill` (one) — `{ action: "backfill", organization_id, client_id, scope }` (C8TenantDetail)

The success toasts were rewritten from record-count messages (`Sync concluído: X sincronizado(s)`) to "…disparada no n8n." — the CRM now only knows it triggered the workflow, not how many records moved. The old `handleSyncTenant` partial-failure branch (`data?.failed > 0` → warning toast) is gone with it, so users no longer get per-record failure detail; everything collapses to a single success/error toast driven by the n8n response (see the error-handling section for where that can misfire).

### Error handling: fail-open on ambiguous n8n responses

`callC8SyncWebhook` resolves the response and throws only inside `if (!res.ok && !data.success)`. Trace the four combinations:

- n8n `200 {success:true}` → no throw → success toast. Correct.
- n8n `200 {success:false, error:"..."}` → `!res.ok` is false → no throw → **success toast shown despite failure.** Fail-open.
- n8n `200 {}` (no `success` field) → no throw → success toast. Fail-open.
- n8n `500 {success:true}` → `!data.success` is false → no throw → **success toast despite a server error.** Fail-open.
- n8n `500 {error:...}` (no `success`) → throw → error toast. Correct.

With n8n's default behavior (a failing workflow returns 500 with an error object), the error path works. The gap is the middle cases: a well-built n8n workflow that catches its own errors and answers `200 {success:false}` — a recommended pattern for production n8n flows — would be silently reported as success. This is the single most consequential behavior in the diff. It's a verbatim copy of the `callClientOps` contract the task explicitly requested, so it's a deliberate trade-off rather than a regression, and the more-sensitive reset-password flow already relies on the same contract; flagging it so a reviewer can decide whether to tighten `callC8SyncWebhook` independently of `callClientOps`.

### Webhook auth posture

The fetch sends `Content-Type: application/json` and nothing else — no bearer token, no shared secret header, no signature. The webhook URL is the only credential. `N8nConfig` does carry a token concept for agenda webhooks (`agendaWebhookToken`), but the C8 webhooks have no analogous field, and the existing `c8-client-ops` reset flow (which handles password resets) sends no auth either. The practical question is whether `c8UpdateSchemaWebhookUrl` points at an n8n endpoint adequately protected by URL secrecy alone — worth confirming it's not a publicly known test instance, since triggering a sync/backfill is a write-side action against client data.

### Duplication with `callClientOps`

`callClientOps` (local to `C8TenantDetail`, used by reset-password) and the new `callC8SyncWebhook` are the same function modulo signature shape: same fetch, same `Array.isArray(raw) ? raw[0] ?? {} : raw` normalization, same throw condition. The helper takes a full body; `callClientOps` assembles `{action, client_id, ...extra}`. The two could share a core, but consolidating `callClientOps` would touch the reset flow, which is outside this task's scope. Left as-is, the fail-open contract is now duplicated, so any future fix to the error logic needs to land in both spots.

### Test coverage

No tests were added and none exist anywhere under `src` (the repo has `vitest` and `@playwright/test` in devDependencies and a `test` script of `vitest run`, but zero `*.test.ts(x)` files). The helper is the most testable unit here — a few `vi.fn(fetch)` cases covering the array/object normalization and the throw/no-throw matrix above would lock in the behavior the success toast depends on. Not blocking given the codebase's current state, but it's the one piece of this change where a test would pay for itself.

</details>

<details><summary>File map</summary>

- `.agents/tasks/c8control-sync-n8n.md` — new task report describing the reroute, payloads, and verification (tsc clean, Banco B rule N/A).
- `src/lib/c8SyncWebhook.ts` — new helper: POSTs a `C8SyncWebhookBody` to the n8n webhook, normalizes array/object responses, throws on failure.
- `src/components/c8control/C8TenantList.tsx` — drops `supabase` import; `handleSyncAll` now POSTs `sync_all` to the webhook; new `handleBackfillAll` + "Backfill todos" button; webhook from `useN8nConfig`.
- `src/components/c8control/C8TenantDetail.tsx` — imports `History` and the helper; `handleSyncTenant` now POSTs `sync_client`; new `handleBackfillTenant` + "Backfill" button; both Sincronizar/Backfill buttons now actually rendered (previously dead code).

Full diff: `git -C c:\automacoes\CRM diff 021fa8bfc10bbad6f99118f2f81ab2ebd1c21283...HEAD`

</details>
