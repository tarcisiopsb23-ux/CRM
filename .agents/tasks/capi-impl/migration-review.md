# Migration Review — 180_meta_connections_capi.sql

## Verdict: APPROVED

---

## Prior review status

Finding **B1** from the previous pass (missing `client_id` and `use_agency_token` from the recreated view) has been resolved. Both columns are present in the current file at the correct positions (after `organization_id` / before `created_by` / `provider`), and `GRANT SELECT ON public.meta_connections_safe TO authenticated` is included after the view definition.

---

## Requirements check

| # | Requirement | Status |
|---|-------------|--------|
| 1 | Add `pixel_id TEXT`, `capi_token TEXT`, `capi_token_set BOOLEAN NOT NULL DEFAULT false` with `IF NOT EXISTS` | ✅ Pass — lines 15–19 |
| 2 | Recreate `meta_connections_safe` with `pixel_id` and `capi_token_set`, never `capi_token`, preserving all prior columns | ✅ Pass — lines 25–87 |
| 3 | RPC `upsert_meta_connection_capi` as SECURITY DEFINER, encrypts token with pgcrypto AES, sets `capi_token_set = true`, returns `{success: true}` | ✅ Pass — lines 56–91 |
| 4 | Insert into `schema_migrations` with `ON CONFLICT DO NOTHING` | ✅ Pass — lines 135–138 |
| 5 | All instructions idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`, `ON CONFLICT DO NOTHING`) | ✅ Pass |
| 6 | `capi_token` never selected in any view or exposed to callers | ✅ Pass |

---

## Notes

- The function grants `EXECUTE` to `authenticated` and explicitly revokes from `PUBLIC` and `anon`. This is consistent with the design (authenticated users invoke it; `SECURITY DEFINER` escalates to owner for the write). No blocker.
- The view carries `security_invoker = true`, so row-level security on `meta_connections` is evaluated under the calling user's identity. This is correct for the access pattern and consistent with the prior view definition.

---

## Findings

None.
