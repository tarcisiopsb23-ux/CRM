# Maestr.IA → Chatbot rename with Canais and Atendimento modules

The change renames the "Maestr.IA" navigation section to "Chatbot", moves its routes from `/maestria/*` to `/chatbot/*` with backward-compatible redirects, adds two new sub-pages (`ChatbotCanaisPage` and `ChatbotAtendimentoPage`), and relocates the `ChatAttendanceSection` component from SettingsPage into the Chatbot module. The `BotConfigPage` gains a `?conn=` query param so the Canais page can deep-link directly to a connection's bot config.

Watch for: **(confirmed)** two `"Maestr.IA"` string literals survive in the branch — `DynamicTitle.tsx` (browser tab title) and the fallback org name in `AppSidebar.tsx`. Neither is a runtime crash but both are visible to end users. **(confirmed)** `ChatbotCanaisPage` filters agency connections in JavaScript after fetching all non-disconnected connections for the org; when `externalClientId` is not passed to `useMetaConnections`, the query returns every non-disconnected connection regardless of `client_id`, so client-owned connections will appear in the list until the JS filter strips them — the data is correct but a client with many connections will see unnecessary network traffic.

**Verdict**: NEEDS_CHANGES

---

## High-level view

All `"Maestr.IA"` occurrences inside `navItems` and component logic in `AppSidebar.tsx` were updated, but the fallback org-name string (`{orgData?.name || "Maestr.IA"}`) was not part of the diff and remains unchanged on the branch. `DynamicTitle.tsx` also retains `"Maestr.IA"` as the browser tab suffix — neither file was touched in this PR.

The redirect strategy is correct: all five legacy `/maestria/*` routes are flat siblings of `/chatbot`, not children of it, so they won't accidentally render inside `MaestriaLayout` during the redirect. The `<Route path="/maestria" ...>` catch-all covers the root. Bookmark and back-button compat is intact.

`ChatbotCanaisPage` uses `useMetaConnections()` with no `externalClientId`, which means the Supabase query returns all non-disconnected connections for the organization — including client-owned ones. The JS filter `c.client_id === null` then removes them client-side. The behavior is correct, but the over-fetch is unnecessary; a query-level filter would be cleaner and cheaper.



---

<details>
<summary>Issues (2)</summary>

1. **Surviving "Maestr.IA" strings** — `DynamicTitle.tsx` still sets `document.title` to `"… - Maestr.IA"` and `AppSidebar.tsx` still shows `"Maestr.IA"` as the fallback org name. Both are user-visible. Update both strings to `"Chatbot"` (or the product's new canonical name) in the same branch.

2. **Over-fetch in ChatbotCanaisPage** — `useMetaConnections()` without `externalClientId` fetches all non-disconnected connections (including client-owned ones) and then filters in JS. Pass a sentinel or add a query-level `client_id IS NULL` filter to avoid sending unnecessary rows over the wire when the org has many client connections.

</details>

---

<details>
<summary>Details</summary>

### Surviving "Maestr.IA" user-visible strings

Two files outside the diff still contain `"Maestr.IA"` as rendered text:

- `src/components/layout/DynamicTitle.tsx` line 11: `document.title = \`${organization.name} - Maestr.IA\`;` — sets the browser tab title for every authenticated page.
- `src/components/layout/AppSidebar.tsx` line 191 (on the branch): `{orgData?.name || "Maestr.IA"}` — the fallback name shown in the sidebar header when `orgData` hasn't loaded or is missing.

The diff updated every `"Maestr.IA"` inside `navItems` and the collapsible-toggle logic, but skipped these two. Both are confirmed present on the feature branch via `git show`.

### Client-side filter over a full org fetch

`ChatbotCanaisPage` calls `useMetaConnections()` with no arguments. The hook's query path with no `externalClientId` runs:

```sql
SELECT * FROM meta_connections_safe
WHERE organization_id = $1
  AND status NOT IN ('disconnected','revoked')
ORDER BY created_at DESC
```

No `client_id IS NULL` predicate. The JS filter `connections.filter(c => c.client_id === null)` then discards client-owned rows. The displayed data is correct, but for an agency with many client connections the full set crosses the wire unnecessarily. This is a performance concern, not a correctness bug. (confirmed)



</details>

---

<details>
<summary>Files changed</summary>

| File | What changed |
|---|---|
| `src/App.tsx` | Added `/chatbot/*` route tree with `MaestriaLayout`; all `/maestria/*` routes now redirect to `/chatbot/*` counterparts; two new lazy imports |
| `src/components/layout/AppSidebar.tsx` | Nav label "Maestr.IA" → "Chatbot"; all child URLs updated to `/chatbot/*`; collapsible toggle string updated; two new icon imports |
| `src/pages/SettingsPage.tsx` | Removed `ChatAttendanceSection` import and usage |
| `src/pages/maestria/BotConfigPage.tsx` | Reads `?conn=` from `useSearchParams` and seeds initial connection picker state |
| `src/pages/maestria/ChatbotCanaisPage.tsx` | New page — agency-only Meta connection manager with manual-only creation dialog |
| `src/pages/maestria/ChatbotAtendimentoPage.tsx` | New page — thin wrapper around `ChatAttendanceSection` |
| `src/pages/maestria/MaestriaLayout.tsx` | Nav items updated to `/chatbot/*` URLs; heading and subtitle updated to "Chatbot" |
| `src/pages/maestria/index.ts` | Added exports for `ChatbotCanaisPage` and `ChatbotAtendimentoPage` |
| `.agents/tasks/chatbot-rename-run/result.md` | Coder's own task result log (not production code) |

Full diff: `git -C c:\automacoes\CRM diff main..refactor/maestria-to-chatbot`

</details>
