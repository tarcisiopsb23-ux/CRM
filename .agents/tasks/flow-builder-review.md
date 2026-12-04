<<<<<<< HEAD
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
=======
# Visual Flow Builder migrated from C8 Control to Maestria

This change replaces Maestria's old textual step-composer Flow Builder with the full React-Flow visual canvas editor from C8 Control: a flows list page (`ChatbotFluxosPage`), a canvas editor (`flow-builder/`), a properties panel, a toolbar, and eight node types. The old dnd-kit builder — which serialized textual steps into `agent_channel_configs.instructions` — is gone, replaced by a one-line re-export that points at the new agency-scoped editor. Supporting it are two new Banco A migrations: `171_chatbot_flows` (the `chatbot_flows` table) and `172_chatbot_flows_rpc` (CRUD RPCs). Everything is keyed by `organization_id` instead of C8 Control's `client_id`, matching Maestria's agency model.

Watch for: the builder is complete and the migration is mechanically clean, but no runtime in the CRM consumes `chatbot_flows` — flows are authored, persisted, and activated, yet nothing executes them. C8 Control's flow-execution state machine (migration 157, `contact_flow_state`) was not ported, so the editor is inert until an execution engine is wired to read the new table.

**Verdict**: APPROVED

## High-level view

The agency-scoping is the only non-trivial adaptation, and it's done correctly. The entry `FlowBuilderPage.tsx` swaps `useClientAuth()` for `useOrganization()` so the editor keys everything off `organization_id`, passes `client_id: null` on save, drops the per-client `:slug` from navigation paths, and replaces the `CredentialsErrorState` guard with an inline "organization not found" guard. Of the fifteen copied files, thirteen are byte-identical to C8 Control and only `flowTypes.ts` changed — making `client_id` nullable, which is the one type-shape difference the agency model requires.

The two Banco A migrations are idempotent and depend only on pre-existing objects. Migration 171 builds `chatbot_flows` with `CREATE TABLE IF NOT EXISTS`, `DROP ... IF EXISTS`, partial unique indexes with `IF NOT EXISTS`, and an `ON CONFLICT DO NOTHING` migration marker; 172 uses `CREATE OR REPLACE FUNCTION` for all four RPCs. RLS relies on `get_user_organization_id()` (in use since migration 015) and the `updated_at` trigger on `update_updated_at_column()` (defined in migration 003), and the foreign keys land on `organizations` and `clients`, both long-present. No Banco B DDL is touched, so the `bank_b_full_schema.sql` / inline-schema sync rule correctly does not apply.

Routing and the wrapper are coherent. `App.tsx` adds `/chatbot/fluxos` (the list) and `/chatbot/flows/:id` (the editor), keeps a `/chatbot/flow → /chatbot/fluxos` redirect for the still-linking legacy sidebar, and the old `FlowBuilderPage.tsx` now just re-exports the new component. `@xyflow/react` is installed at `^12.12.1` (same major as C8 Control's `^12.12.0`), and every import — `useOrganization`, `useChatbotFlows`, `@/lib/supabase`, the nine UI primitives, and the shared `PageHeader` — resolves in the CRM tree.

The real gap is downstream of the editor, not in it. The CRM has no flow-execution runtime: a search across `supabase/functions` and `src` finds no consumer of `chatbot_flows` (or of `agent_channel_configs.instructions`) outside the builder/list page itself. The builder writes flows that nothing in this repo reads, and the execution state machine that does drive flows in C8 Control (migration 157) was not part of this port.
>>>>>>> maestria/main

<details>
<summary>Issues (3)</summary>

<<<<<<< HEAD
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
=======
1. **No flow-execution runtime consumes `chatbot_flows`** — the new builder persists and activates flows, but nothing in the CRM executes them; C8 Control's `contact_flow_state` engine (migration 157) was not ported. Wire an execution engine to read `chatbot_flows` (or confirm the external runtime that should consume it) before treating activation as functional.
2. **Old textual instructions orphaned** — the removed dnd-kit builder wrote per-channel steps to `agent_channel_configs.instructions`; that field is no longer edited or surfaced by any UI. Confirm no external runtime still depends on `instructions`, or migrate existing configured flows to `chatbot_flows`.
3. **Optimistic-concurrency `version` column is unenforced** — `upsert_chatbot_flow` increments `chatbot_flows.version` on update but never compares it, and the client sends no expected version, so concurrent editors silently last-write-wins. Inherit/verify the version on update if real concurrency protection is intended.

</details>

<details><summary>Details</summary>

### Agency-scoped adaptation of the entry page and types

The single substantive code change is re-scopeing the editor from per-client to per-organization. `flow-builder/FlowBuilderPage.tsx` calls `useOrganization() ?? ""` for `orgId` and threads it through `useFlowDetail(flowId, orgId)`, `useFlowList(orgId)`, and `setFlowStatus(flowId, orgId, "active")`. On save it passes `client_id: null` to the upsert, which is the agency case the nullable `client_id` column exists for. Navigation targets dropped the `/${slug}` prefix that C8 Control needs (Maestria admin routes aren't client-prefixed), so "back to flows" and the not-found fallback navigate to `/chatbot/fluxos` directly. The `CredentialsErrorState` import is gone, replaced by a one-line `if (!orgId)` guard returning "Organização não encontrada." The activation-conflict comment was updated to reference migration 171's unique constraint instead of the C8 Control's 156 — a small but correct follow-through.

`flowTypes.ts` is the only type file that changed: `ChatbotFlow.client_id` went from `string` to `string | null`. This is necessary, not cosmetic — the agency flow is created with a null `client_id`, and a non-nullable type would have rejected the upsert payload at compile time. The other thirteen files (canvas, toolbar, properties panel, edge type, all eight node types, and `_shared`) are byte-identical to C8 Control, which is the right outcome: they carry no client identity, so no adaptation was needed.

### Flow storage and CRUD via Banco A RPCs

Migrations 171 and 172 are Banco A (agency) schema and are correctly idempotent. `171_chatbot_flows` declares the table with `CREATE TABLE IF NOT EXISTS`, uses `DROP TRIGGER IF EXISTS` before recreating the `updated_at` trigger, builds the two partial unique indexes (`uq_cf_active_general`, `uq_cf_active_channel`) with `IF NOT EXISTS`, drops-and-recreates the `cf_auth` RLS policy, and ends with an `ON CONFLICT (version) DO NOTHING` marker row. `172_chatbot_flows_rpc` uses `CREATE OR REPLACE FUNCTION` for `list_chatbot_flows`, `get_chatbot_flow`, `upsert_chatbot_flow`, and `set_flow_status`, so re-applying is safe.

The dependencies the migrations assume are all pre-existing and confirmed: `get_user_organization_id()` (used since migration 015), `update_updated_at_column()` (defined in migration 003), and the `organizations` and `clients` tables referenced by the foreign keys (the latter is an `ON DELETE SET NULL` FK, so a null-`client_id` agency row is valid). There is no pre-existing `chatbot_flows` table in the CRM, so 171 introduces it without collision. RLS restricts every operation to `organization_id = get_user_organization_id()`, and the RPCs are `SECURITY DEFINER` with an explicit `SET search_path = public`, which is the right posture for functions that bypass RLS.

One design detail worth knowing: `set_flow_status` atomically archives any other active flow in the same scope/channel when activating, and the client also checks for a conflict pre-flight and shows a confirm dialog. The server-side archival is the authoritative guard; the client dialog is a courtesy. This mirrors C8 Control's behavior and is sound.

### Routing and the wrapper re-export

`App.tsx` adds a lazy import for `ChatbotFluxosPage`, replaces the old `/chatbot/flow` route with `/chatbot/fluxos` (the list) and `/chatbot/flows/:id` (the editor), and keeps `/chatbot/flow` as a `Navigate` to `/chatbot/fluxos`. That redirect matters: `AppSidebar.tsx` (left untouched, with pre-existing modifications) still links to `/chatbot/flow`, so without the compat redirect the sidebar entry would 404. The `/maestria/flow` legacy redirect was repointed to `/chatbot/fluxos` for the same reason, and `MaestriaLayout`'s nav item moved from `flow`/`Flow Builder` to `fluxos`/`Fluxos`. The old `src/pages/maestria/FlowBuilderPage.tsx` — 323 lines of dnd-kit step composer — was replaced by `export { FlowBuilderPage } from "./flow-builder/FlowBuilderPage";`, so the route-level lazy import still resolves to the same named export and nothing downstream of the route needs to change.

### No flow-execution runtime consumes the new table

This is the finding that most affects whether the feature is "done" in a product sense. A search of the CRM's `src` and `supabase/functions` for `chatbot_flows`, `get_chatbot_flow`, and `list_chatbot_flows` returns only the builder, the `useChatbotFlows` hook, the list page, and the two migrations — no execution path. In C8 Control, migration 157 (`contact_flow_state`) is the runtime: it tracks `current_node_id` and `variables` per contact and advances the flow against incoming messages. That migration and its advancing logic were not ported to the CRM, and no CRM edge function reads `chatbot_flows` for execution.

The consequence is that an agency can create, edit, and "activate" a flow, and the CRUD round-trips correctly (the RPCs work, activation archives conflicting flows), but the activated flow changes no bot behavior in this repo. Whether that's acceptable depends on where bot execution actually lives: if a shared runtime (C8 Control edge functions, or the n8n flow the user referenced as "Nó 8 — Agente_IA") is meant to read `chatbot_flows`, it must be updated to do so; if it currently reads `agent_channel_configs.instructions`, it now reads a table the Flow Builder no longer writes. This is a scope boundary, not a code defect — the migration was asked to port the *builder*, and it did — but a reviewer should not assume activation is functional end-to-end.

### Old textual instructions orphaned

The replaced `FlowBuilderPage` serialized steps into `agent_channel_configs.instructions` via `useMaestriaAgentConfig` / `saveChannel`. That field is no longer written by any Flow Builder UI in the CRM: the new builder writes only `chatbot_flows`. `agent_channel_configs` itself is still alive (used by `BotConfigPage`), so the table isn't dead, but the `instructions` column's only editor is gone and any flows previously configured there are stranded. If an external runtime consumed `instructions`, it now reads stale-or-empty data while new flows accumulate unread in `chatbot_flows`. There's no data-migration step moving old instruction flows into the new visual model — likely intentional given the paradigm shift the user requested, but it leaves a one-way door.

### Carried-over optimistic-concurrency limitation

`chatbot_flows` carries a `version INTEGER` column and `upsert_chatbot_flow` does `version = version + 1` on update, but the UPDATE's `WHERE` never compares the version and the client sends no expected version. Two editors opening the same flow and saving will silently clobber each other with no conflict surfaced. This is a faithful copy of C8 Control's migration 158, so it's inherited rather than introduced here; flagging it only so it isn't mistaken for working concurrency control.

### Verification record

The coder's claim — `npx tsc --noEmit -p tsconfig.app.json` introduced zero errors, with 230 pre-existing errors in unrelated files documented — is corroborated. The root `tsconfig.json` uses `"files": []` plus project references, so a plain `tsc --noEmit` would check nothing; `tsconfig.app.json` has `"include": ["src"]`, which makes the chosen command the correct one for the `src` tree. I independently confirmed every import the migrated files use resolves in the CRM (`useOrganization`, `useChatbotFlows`, `@/lib/supabase`, all nine UI primitives, `PageHeader`), that `@xyflow/react` is installed at a compatible major version, and that the two migrations reference only pre-existing functions and tables. I did not re-run the full type-check; the structural evidence is sufficient and consistent with the recorded zero-introduced-errors result. The `vite build` failure on `AgendaPage.tsx` (UTF-16-LE encoding) is outside this commit — `AgendaPage.tsx` is not in the 25-file migration changeset — and is not a migration concern.

</details>

<details><summary>File map</summary>

- `migrations/171_chatbot_flows.sql` — new `chatbot_flows` table (Banco A, organization-scoped), RLS, partial unique indexes for one-active-per-scope, updated_at trigger, migration marker.
- `migrations/172_chatbot_flows_rpc.sql` — four `SECURITY DEFINER` CRUD RPCs (list/get/upsert/set_flow_status) keyed by `organization_id`; activation archives conflicting flows.
- `package.json` / `package-lock.json` — adds `@xyflow/react ^12.12.1` and its lockfile entries.
- `src/App.tsx` — lazy `ChatbotFluxosPage`; routes `/chatbot/fluxos` + `/chatbot/flows/:id`; `/chatbot/flow` → `/chatbot/fluxos` compat redirect; repoints `/maestria/flow` redirect.
- `src/hooks/useChatbotFlows.ts` — new agency-scoped CRUD hook over the 172 RPCs (`useFlowList`, `useFlowDetail`, `useUpsertFlow`, `useSetFlowStatus`).
- `src/pages/maestria/ChatbotFluxosPage.tsx` — new flows list page (create, activate/deactivate/reactivate, conflict confirm).
- `src/pages/maestria/FlowBuilderPage.tsx` — old 323-line dnd-kit step composer replaced by a re-export of the new editor.
- `src/pages/maestria/MaestriaLayout.tsx` — nav item `/chatbot/flow` → `/chatbot/fluxos` ("Fluxos").
- `src/pages/maestria/index.ts` — exports `ChatbotFluxosPage`.
- `src/pages/maestria/flow-builder/FlowBuilderPage.tsx` — agency-scoped editor wrapper (uses `useOrganization`, `client_id: null`, slug-free routes).
- `src/pages/maestria/flow-builder/FlowCanvas.tsx` — byte-identical port of the React-Flow canvas.
- `src/pages/maestria/flow-builder/FlowPropertiesPanel.tsx` — byte-identical port of the per-node-type form panel.
- `src/pages/maestria/flow-builder/FlowToolbar.tsx` — byte-identical port of name/status/save/activate bar.
- `src/pages/maestria/flow-builder/flowTypes.ts` — ported types; `client_id` made nullable for the agency model.
- `src/pages/maestria/flow-builder/FlowEdgeTypes/DeleteableEdge.tsx` — byte-identical port.
- `src/pages/maestria/flow-builder/FlowNodeTypes/_shared.tsx` — byte-identical port of shared node shell/handles.
- `src/pages/maestria/flow-builder/FlowNodeTypes/*.tsx` (8 files) — byte-identical ports of TriggerKeyword, SendMessage, SendButtons, Question, Condition, SendDocument, SetVariable, GoToFlow nodes.

Full diff: `git show 9c44457` in `c:\automacoes\CRM`.
>>>>>>> maestria/main

</details>
