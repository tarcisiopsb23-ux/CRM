# Omnichannel Inbox — 9-Fix Implementation Review

Nine targeted fixes to `OmnichannelInboxPage.tsx` and `useOmnichannelInbox.ts` address HTML validity, accessibility, visual polish, data-source correctness, realtime completeness, and a new contacts tab.

**Watch for:** The contact enrichment in the realtime INSERT handler has a race condition — `setConversations([newConv, ...prev])` runs before the async contact fetch completes, so the new conversation appears in the list briefly with no name/phone. This is confirmed cosmetic, not a data loss risk. No other blocking concerns found.

**Verdict**: APPROVED

## High-level view

The `ConversationItem` root is now a `<div role="button">` with keyboard support, which eliminates the `<button>-inside-<button>` HTML violation. Both `DialogContent` instances gained `<DialogDescription className="sr-only">`, silencing the accessibility warning.

The "Assumir" button moved inline with the contact name using `ml-auto` and the specified small variant classes. Bot status badges (violet `Bot On` / red `Bot Off`) are appended to each conversation's badge row. The `open` status badge is now blue instead of grey.

The `ContactSheet` data layer was rewritten to query `client_channel_contacts` and `client_contact_identities` directly, with no fallback to `omni_contacts`. `handleSave` does an UPDATE against `client_channel_contacts`, merge search queries `client_channel_contacts` filtered by `client_id`, and `handleLinkClient`/`handleUnlinkClient` operate on the same table. `omniContactId` state and its "Salve o contato primeiro" guards are gone.

The "Converter para CRM" section lands between the link-to-client section and the merge section, with both buttons firing `toast.info("Em breve disponível")` as intended.

Both realtime subscriptions exist with cleanup in `useOmnichannelInbox.ts`: conversations channel subscribes to `*` on `client_channel_conversations` filtered by `client_id`; messages channel subscribes to `INSERT` on `client_channel_messages` filtered by `conversation_id`. The INSERT handler for conversations immediately enriches the new conversation record with a point query to `client_channel_contacts`, but the enrichment arrives asynchronously after the conversation is already added to state.

The `LeftColumn` now holds a `viewMode` toggle between "Conversas" and "Contatos". The contacts tab queries `client_channel_contacts` with debounced search, renders avatar initials, channel badge, and phone, and opens `ContactSheet` on click. Props `clientId`, `authUserId`, and `organizationId` are passed at both `LeftColumn` instantiation sites.

<details>
<summary>Issues (1)</summary>

1. **Realtime INSERT race — contact name flash** — `setConversations([newConv, ...prev])` fires before the async `client_channel_contacts` point query resolves, so the new conversation row renders briefly with "Desconhecido" as the contact name. Fix: move `setConversations` into the `.then()` callback so the enriched version is set atomically, or accept the brief flash as a known cosmetic limitation.

</details>

<details>
<summary>Details</summary>

### Fix 1 — `ConversationItem` root element

Confirmed at line ~194: root is `<div role="button" tabIndex={0} onKeyDown>` with `cursor-pointer` added to the class list. The inner `<Button>` "Assumir" is unchanged. The `onKeyDown` guard handles both `Enter` and `Space` with `preventDefault`. No `<button>` nesting remains.

### Fix 2 — `DialogDescription` on both dialogs

`DialogDescription` is imported in the Dialog import block. Two occurrences confirmed: merge confirm dialog at line ~892 and transfer dialog at line ~1524, both with `className="sr-only"` and descriptive text.

### Fix 3 — "Assumir" button placement

Button is inside a `<div className="flex items-center gap-1.5 shrink-0">` that also contains the timestamp span, both sitting in the name-row flex container. `variant="default"`, `h-6 px-2.5 text-[10px] font-semibold` classes match the plan exactly. The old `mt-1` wrapper block is absent.

### Fix 4 — Bot badge

Confirmed in `ConversationItem` after `<StatusBadgeSmall>`: `bot_active ? <span ...violet> : <span ...red>` with the exact class strings from the plan.

### Fix 5 — `open` status badge color

`STATUS_BADGE.open` is `{ label: "Aberta", className: "bg-blue-500/10 text-blue-400 border-blue-500/20" }` — confirmed.

### Fix 6 — ContactSheet data source

`loadContact` queries `client_channel_contacts` then `client_contact_identities` — confirmed, no `omni_contacts` table reference anywhere in the component. `handleSave`, `handleLinkClient`, `handleUnlinkClient`, and the merge search `useEffect` all operate on `client_channel_contacts`. The `merge_omni_contacts` RPC call is intentional (it's a DB-side procedure, not a direct table query).

One note: the enrichment race in the realtime INSERT handler is a confirmed cosmetic issue (see Issues). The `setConversations` call with the raw `newConv` fires first, then the point query updates the same entry. A user watching the list in real time will see "Desconhecido" flash to the real name within a render cycle.

### Fix 7 — "Converter para CRM" section

Section present at line ~821 with both buttons wired to `toast.info("Em breve disponível")`. Positioned after the link-to-client section (Seção 3) and before the merge section (Seção 5).

### Fix 8 — Realtime subscriptions

Both subscriptions confirmed:
- `conversations-${clientId}` channel — event `*`, table `client_channel_conversations`, filter `client_id=eq.${clientId}`. INSERT path adds to head of list and fires point query; UPDATE path merges into existing entry. Cleanup via `return () => supabase.removeChannel(channel)`.
- `messages-${activeConversationId}` channel — event `INSERT`, table `client_channel_messages`, filter `conversation_id=eq.${activeConversationId}`. Deduplication guard prevents double-add on optimistic sends. Cleanup via `return () => supabase.removeChannel(msgChannel)`.

### Fix 9 — Contacts tab in `LeftColumn`

`viewMode` state, `contactsList`, `contactSearch`, `selectedContactId`, `contactSheetOpen` all present. The `useEffect` queries `client_channel_contacts` with a `client_contact_identities` nested select, debounced at 300 ms for search. Empty state shows the `User` icon. Each contact row is a `<div role="button">` with keyboard handler, avatar initials, `ChannelBadge`, and phone. `ContactSheet` is instantiated inside the contacts panel with `contactId={selectedContactId}`. Props `clientId`, `authUserId`, `organizationId` are passed at both `LeftColumn` call sites (~lines 1848–1850 and 1874–1876).

</details>

---

## File map

<details>
<summary>Changed files</summary>

- `src/pages/public-dashboard/OmnichannelInboxPage.tsx` — all 8 UI/data fixes (items 1–7, 9)
- `src/hooks/useOmnichannelInbox.ts` — realtime subscriptions with cleanup and contact enrichment on INSERT (item 8)

Full diff: `git diff main -- src/pages/public-dashboard/OmnichannelInboxPage.tsx src/hooks/useOmnichannelInbox.ts`

</details>
