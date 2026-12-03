# Edge Function Review — meta-credential-provider/index.ts

## Verdict: APPROVED

---

## Requirements check

| # | Requirement | Evidence | Status |
|---|-------------|----------|--------|
| 1 | `get_capi_token` action fetches and decrypts `capi_token`, returns `{ capi_token: string }` | Action branch present (~line 240). Calls `decrypt(connection.capi_token, cryptoSecret)`, returns `json({ capi_token: decryptedToken })`. | ✅ |
| 2 | Returns error `capi_token_not_configured` (400) when token not set | Guard: `if (!connection.capi_token_set \|\| !connection.capi_token)` → `json({ error: "capi_token_not_configured" }, 400)`. | ✅ |
| 3 | Uses the existing AES-GCM `decrypt()` helper | Calls the same `decrypt()` function at top of file (PBKDF2, salt `meta_connections_v1`, AES-GCM 256-bit) used by `get_token` and `get_agency_token`. | ✅ |
| 4 | `MetaConnection` interface includes `pixel_id`, `capi_token`, `capi_token_set` | Interface declares `pixel_id: string \| null`, `capi_token: string \| null`, `capi_token_set: boolean`. | ✅ |
| 5 | `get_assets` response includes `pixel_id` but NOT `capi_token` | `get_assets` object contains `pixel_id: connection.pixel_id`. Neither `capi_token` nor `capi_token_set` appears in that response. | ✅ |
| 6 | `capi_token` plaintext never logged or leaked in error messages | `decryptedToken` is returned only on success. The `catch` branch returns only `e.message` (a Web Crypto API error string, not containing token data). No `console.log` of the decrypted value. | ✅ |

---

## Encryption consistency

`decrypt()` uses PBKDF2 (salt `meta_connections_v1`, 100,000 iterations, SHA-256) → AES-GCM 256-bit.

`store_capi_token` calls `encrypt()` (same `deriveKey()`, same parameters) to produce the ciphertext, then passes it as `p_capi_token_enc` to the `upsert_meta_connection_capi` RPC.

The RPC (`180_meta_connections_capi.sql`, lines 56–91) stores the value directly:

```sql
capi_token = p_capi_token_enc,
```

No pgcrypto wrapping occurs. The stored blob is a single AES-GCM ciphertext, and `decrypt()` recovers the plaintext in one pass. Encryption chain is consistent end-to-end.

---

## Findings

None.
