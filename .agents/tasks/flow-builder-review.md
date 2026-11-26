# Chatbot Flow Builder Navigation — Frontend Feature

The change wires up the Flow Builder feature end-to-end in the frontend. Four things happened: a "Fluxos" item was added to the Chatbot section of the Maestr.IA sidebar; a new placeholder `ChatbotFluxosPage` was created to occupy that route; the existing `ChatbotAgentePage` gained a "Modo do Bot" card that lets the client switch between `padrao` (IA) and `flow` (Flow Builder) and override that setting per-channel; and a parallel admin-side placeholder `/flow-builder` was added to the C8 Control sidebar and routed under `AppLayout`.

**Watch for:** (1) `agentConfigId === null` check is present but the null path is only reached when `maybeSingle()` returns no row — the guard works, but state initialization sets it to `null` and there is no loading skeleton between mount and data arrival, so the null message flashes briefly on every load. (2) Three duplicate "Flow Builder" entries in the admin `navItems` array will render three identical sidebar rows. (3) `saveBotMode` is a separate save path that is independent of the main "Salvar configurações" button — users who change bot mode and click the main save button will lose the change silently.

**Verdict**: NEEDS_CHANGES

---

## High-level view

`ChatbotAgentePage` now fetches `agent_configs.id`, `bot_mode`, and `bot_mode_per_channel` in the same `Promise.all` load that already fetches channel configs, using `supabase` (Banco A). The three fields map cleanly to local state and the per-channel override object is written back via a direct `.update()` call scoped to `agentConfigId`. The null-guard on `agentConfigId` prevents renders when the row is absent, but the component returns `CredentialsErrorState` early before hooks run, which means the null guard on `agentConfigId` displays a flash of "Configure o agente primeiro" on every page load because state is initialized to `null` and data takes at least one tick to arrive.

The "Modo do Bot" save is intentionally separate from the channel config save (`saveBotMode` vs `saveMutation`). This creates two distinct save paths with no coordination. A user who edits both sections and clicks the main "Salvar configurações" button will silently skip the bot mode change.

The admin `AppSidebar` has three copies of the same `{ title: "Flow Builder", url: "/flow-builder" }` entry in the `navItems` array. All three survive the visibility filter because `module: null` short-circuits the guard, so all three render in the sidebar.

The `chatbot/fluxos` route is correctly lazy-imported and placed under the `/:slug` layout. The `/flow-builder` admin route is correctly wrapped in `Suspense`. Both lazy patterns (`import(...).then(m => ({ default: m.ChatbotFluxosPage }))`) match the codebase's existing named-export convention.

---

<details>
<summary>Issues (3)</summary>

1. **Triple "Flow Builder" in admin sidebar** — `navItems` in `AppSidebar.tsx` has three identical entries for `/flow-builder`. All are visible because `module: null` bypasses the permission filter. Remove the two duplicate entries.

2. **Silent loss of bot mode on main save** — `saveBotMode` and `saveMutation` are independent. Clicking "Salvar configurações" saves channel configs and `bot_active` but ignores `botMode` / `botModePerChannel`. Either merge bot mode into `saveMutation` or add a visual hint that the two sections have separate save actions.

3. **Null flash on `agentConfigId`** — `agentConfigId` initializes to `null`, so the "Configure o agente primeiro" fallback renders on every page load for one render cycle before the data arrives. Add a `!loaded` guard around the null branch (e.g. show nothing or a skeleton until loaded is true) so the message only appears after the fetch completes and truly returns no row.

</details>

<details>
<summary>Details</summary>

### Triple "Flow Builder" entry in admin sidebar

`AppSidebar.tsx` `navItems` contains:

```ts
{ type: "item", title: "Flow Builder", url: "/flow-builder", icon: GitBranch, module: null },
{ type: "item", title: "Flow Builder", url: "/flow-builder", icon: GitBranch, module: null },
{ type: "item", title: "Flow Builder", url: "/flow-builder", icon: GitBranch, module: null },
```

The `visibleItems` filter skips the module check when `module === null` (`return !item.module || ...`), so all three pass. The route deduplication in `key={item.url}` would hide this in a `map` call keyed by URL, but the render loop uses `index` via `map((item, index) =>`, so all three render as separate DOM nodes. The result is three identical "Flow Builder" rows in the C8 Control sidebar.

### Silent loss of bot mode on main save

`saveBotMode()` writes `bot_mode` and `bot_mode_per_channel` to `agent_configs`. The main `saveMutation` writes channel configs and `bot_active` to two different tables. There is no coordination between them. The page renders two save buttons — "Salvar modo" and "Salvar configurações" — but nothing communicates to the user that they are independent. A user who changes the mode and then clicks the prominent bottom "Salvar configurações" button gets a success toast while their mode change is dropped.

The cleanest fix is to fold `bot_mode` and `bot_mode_per_channel` into `saveMutation` as a third parallel operation alongside the channel saves and the `bot_active` update. That keeps one save action for the whole page.

### `agentConfigId` null flash

`agentConfigId` is initialized with `useState<string | null>(null)`. The "Modo do Bot" card renders the "Configure o agente primeiro" message when `agentConfigId === null`. Because the load is async, every user with a valid config row sees this message for one render frame before the `useEffect` resolves. The fix is to show a loading skeleton (or nothing) when `!loaded && agentConfigId === null`, and only show the message when `loaded && agentConfigId === null`.

### Lazy import correctness

`ChatbotFluxosPage` is lazy-imported with the named-export pattern:

```ts
const ChatbotFluxosPage = lazy(() =>
  import("@/pages/public-dashboard/ChatbotFluxosPage").then(m => ({ default: m.ChatbotFluxosPage }))
);
```

The component exports as `export function ChatbotFluxosPage()` (named export), which matches. The route is placed under `/:slug` with a `Suspense` fallback inherited from the parent. `FlowBuilderPage` uses a default export matching `lazy(() => import("@/pages/FlowBuilderPage"))`.

### `bot_mode_per_channel` default value when in `flow` mode

When the user switches the global mode to `flow`, the per-channel selects default to `'flow'` via `value={botModePerChannel[ch] ?? 'flow'}`. This is intentional — the per-channel selects show overrides, and defaulting to the global mode is sensible. The written value is whatever the user picks; channels not overridden won't have a key in the object, and the router's `COALESCE(per_channel ->> ch, global_mode, 'padrao')` logic (confirmed in migration 157) handles the missing-key case correctly.

</details>

---

## File map

<details>
<summary>Changed files</summary>

- `src/pages/public-dashboard/PublicDashboardSidebar.tsx` — added "Fluxos" to `CHATBOT_NAV`
- `src/pages/public-dashboard/ChatbotAgentePage.tsx` — added "Modo do Bot" card with `botMode` / `botModePerChannel` state, fetch, and separate save
- `src/pages/public-dashboard/ChatbotFluxosPage.tsx` — new placeholder page for `chatbot/fluxos`
- `src/App.tsx` — added `chatbot/fluxos` route and lazy import for `ChatbotFluxosPage`
- `src/components/layout/AppSidebar.tsx` — added Flow Builder item (three times — duplicate bug)
- `src/pages/FlowBuilderPage.tsx` — new admin placeholder page for `/flow-builder`

Full diff: `git diff main -- src/`

</details>
