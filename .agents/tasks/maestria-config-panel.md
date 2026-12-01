# Implementation Plan — Maestr.IA Config Panel

## Context summary

- Stack: Vite + React 18 + TypeScript + react-router-dom v6 + @tanstack/react-query + shadcn/ui + Tailwind dark theme
- Auth: `useAuth()` → `profile.role` ∈ `owner | admin | manager | member | viewer`. `ProtectedRoute` accepts `requireRole` prop; `ModuleGuard` checks `useModulePermission`.
- Sidebar: `AppSidebar` in `src/components/layout/AppSidebar.tsx`. navItems array drives rendered links; `collapsible` type creates expandable groups. Module visibility is gated by `canViewByModule[item.module]`.
- Permission system: `baselineFor()` + `applyHardOverrides()` in `usePermissions.ts`. New module keys can be added as `CLIENT_ONLY_MODULES` (frontend-only, no DB enum needed) following the pattern used for `"comercial"`.
- Relevant DB tables (all exist, no migrations needed):
  - **agent_configs** — per-client bot identity, personality, behaviors, handoff, hours (migration 106 + 145)
  - **agent_channel_configs** — per-client+channel overrides (migration 154); RPCs: `get_agent_channel_configs(p_client_id)`, `upsert_agent_channel_config(...)`
  - **client_knowledge_faqs** — FAQ items per client
  - **client_knowledge_policies** — policies per client
  - **client_knowledge_services** — services/products per client
  - **client_knowledge_schedules** — business hours per client
  - **whatsapp_templates** — org-level WhatsApp templates; hook `useWhatsAppTemplates` already exists
  - **client_message_templates** — per-client message templates
  - `chatbot_flows` table does **not** exist in migrations. The Flow Builder section will be built as a visual composer that builds `instructions` text stored in `agent_channel_configs.instructions` (structured free-text prompt building). No new migration needed.
- Existing hooks to reuse: `useClients`, `useWhatsAppTemplates`, `useOrganization`, `useAuth`, `useModulePermission`

---

## Design decisions

1. **Route structure**: `/maestria` as parent with nested sub-routes. The sidebar gets a collapsible "Maestr.IA" group (like "Comercial") with 5 children. Reason: consistent with the existing `Comercial` collapsible group pattern already in `AppSidebar`.

2. **Access control**: Role-based guard using the existing `ProtectedRoute requireRole="manager"` pattern rather than a new DB permission module. Roles `owner`, `admin`, `manager` can access; `member` and `viewer` cannot. This avoids touching the DB enum and matches the existing `settings` / `comercial` gating pattern. The `ROUTE_TO_MODULE` map gets a new entry pointing to a new `"maestria"` CLIENT_ONLY_MODULE so `ModuleGuard` can block lower roles via baseline rules.

3. **Client-selector UX**: The panel is agency-level; each section shows a client picker (reuse existing `useClients` hook → dropdown). When a client is selected, child hooks fetch from that client's data. State is URL-based (`?client=<id>`) so deep links work.

4. **Flow Builder**: No `chatbot_flows` table exists. Implement as a visual step-composer (add/remove/reorder instruction blocks — "Greeting → Ask question → Check FAQ → Handoff") that serialises to a JSON blob stored in `agent_channel_configs.instructions`. This avoids adding a migration while giving the visual UX requested. Render using `@dnd-kit/sortable` (already in package.json).

5. **WhatsApp Templates section**: Renders org-level `whatsapp_templates` using the existing `useWhatsAppTemplates` hook. Shows template list with status badges (approved/pending/rejected) and a create-template dialog.

---

## Implementation Plan

- [ ] 1. Register the `"maestria"` frontend-only permission module and add `ROUTE_TO_MODULE` entries.
      In `src/hooks/usePermissions.ts`:
      - Add `"maestria" as PermissionModule` to `CLIENT_ONLY_MODULES` set.
      - Add `{ id: "maestria" as PermissionModule, label: "Maestr.IA" }` to the `MODULES` array.
      - Add `baselineFor` case for `"maestria"`: `manager|admin|owner → canView:true`; `member|viewer → false`.
      - Add `applyHardOverrides` case for `"maestria"`: block anyone below `manager`.
      - Add ROUTE_TO_MODULE entries: `"/maestria"`, `"/maestria/bot"`, `"/maestria/knowledge"`, `"/maestria/flow"`, `"/maestria/templates"`, `"/maestria/quick-replies"` → `"maestria" as PermissionModule`.
      Files: `src/hooks/usePermissions.ts`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no new type errors.

- [ ] 2. Add the Maestr.IA collapsible group to the sidebar.
      In `src/components/layout/AppSidebar.tsx`:
      - Import `Bot` icon from lucide-react.
      - Add `useModulePermission("maestria" as any)` alongside the other permission checks; store result as `canViewMaestria`.
      - Add `"maestria" as any: canViewMaestria` to `canViewByModule`.
      - Append a new `collapsible` entry after "Conversas":
        ```
        { type: "collapsible", label: "Maestr.IA", icon: Bot, children: [
          { title: "Config. do Bot",   url: "/maestria/bot",          icon: Settings2,     module: "maestria" },
          { title: "Base de Conhecimento", url: "/maestria/knowledge", icon: BookOpen,      module: "maestria" },
          { title: "Flow Builder",    url: "/maestria/flow",          icon: GitBranch,     module: "maestria" },
          { title: "Templates WhatsApp", url: "/maestria/templates",  icon: MessageSquare, module: "maestria" },
          { title: "Respostas Rápidas",  url: "/maestria/quick-replies", icon: Zap,        module: "maestria" },
        ]}
        ```
      - Add a separate `expanded` state for the Maestr.IA group (do NOT reuse `comercialExpanded`; add `const [maestriaExpanded, setMaestriaExpanded] = useState(false)`).
      - Update the collapsible rendering block to handle the second group correctly (currently the component has one hardcoded `comercialExpanded` state; generalise the toggle handler to look up by `item.label` or use two named state vars).
      Files: `src/components/layout/AppSidebar.tsx`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no new errors.

- [ ] 3. Create the page skeleton and register routes.
      Create `src/pages/maestria/MaestriaLayout.tsx` — shared layout wrapping child routes: page title, client-picker breadcrumb, `<Outlet />`.
      Create `src/pages/maestria/BotConfigPage.tsx` — placeholder export (renders "Bot Config").
      Create `src/pages/maestria/KnowledgeBasePage.tsx` — placeholder export.
      Create `src/pages/maestria/FlowBuilderPage.tsx` — placeholder export.
      Create `src/pages/maestria/WhatsAppTemplatesPage.tsx` — placeholder export.
      Create `src/pages/maestria/QuickRepliesPage.tsx` — placeholder export.
      In `src/App.tsx`:
      - Import the layout and the five page components (all lazy via `lazy(() => import(...))`).
      - Inside the `<ModuleGuard />` outlet add:
        ```tsx
        <Route path="/maestria" element={<Suspense fallback={<PageLoader />}><MaestriaLayout /></Suspense>}>
          <Route index element={<Navigate to="/maestria/bot" replace />} />
          <Route path="bot"          element={<Suspense fallback={<PageLoader />}><BotConfigPage /></Suspense>} />
          <Route path="knowledge"    element={<Suspense fallback={<PageLoader />}><KnowledgeBasePage /></Suspense>} />
          <Route path="flow"         element={<Suspense fallback={<PageLoader />}><FlowBuilderPage /></Suspense>} />
          <Route path="templates"    element={<Suspense fallback={<PageLoader />}><WhatsAppTemplatesPage /></Suspense>} />
          <Route path="quick-replies" element={<Suspense fallback={<PageLoader />}><QuickRepliesPage /></Suspense>} />
        </Route>
        ```
      Files: `src/App.tsx`, `src/pages/maestria/MaestriaLayout.tsx`, `src/pages/maestria/BotConfigPage.tsx`, `src/pages/maestria/KnowledgeBasePage.tsx`, `src/pages/maestria/FlowBuilderPage.tsx`, `src/pages/maestria/WhatsAppTemplatesPage.tsx`, `src/pages/maestria/QuickRepliesPage.tsx`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors; sidebar shows "Maestr.IA" group for owner/admin/manager.

- [ ] 4. Create the `useMaestriaAgentConfig` data hook.
      Create `src/hooks/useMaestriaAgentConfig.ts`.
      - Fetches `agent_configs` row for a given `clientId` via `supabase.rpc('get_agent_config_for_client', { p_client_id })`.
      - Fetches `agent_channel_configs` for same client via `supabase.rpc('get_agent_channel_configs', { p_client_id })` (returns keyed JSONB).
      - Upsert via `supabase.rpc('upsert_agent_config', {...})` for the base config, and `supabase.rpc('upsert_agent_channel_config', {...})` for channel overrides.
      - Exported: `{ agentConfig, channelConfigs, isLoading, save, saveChannel }`.
      Files: `src/hooks/useMaestriaAgentConfig.ts`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors.

- [ ] 5. Create the `useMaestriaKnowledge` data hook.
      Create `src/hooks/useMaestriaKnowledge.ts`.
      - Queries `client_knowledge_faqs`, `client_knowledge_policies`, `client_knowledge_services`, `client_knowledge_schedules` filtered by `client_id` and `organization_id`.
      - Exports mutation helpers: `addFaq`, `updateFaq`, `deleteFaq`, `addPolicy`, `updatePolicy`, `deletePolicy`, `addService`, `updateService`, `deleteService`, `saveSchedules`.
      Files: `src/hooks/useMaestriaKnowledge.ts`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors.

- [ ] 6. Build the `MaestriaLayout` with shared client picker.
      Replace the placeholder in `src/pages/maestria/MaestriaLayout.tsx` with the real layout:
      - Header row: "Maestr.IA" title + `<ClientPicker>` component (shadcn `Select` backed by `useClients(organizationId)` — lists all agency clients by name). Selected `clientId` stored in `useSearchParams` under key `client`.
      - Role guard: if `profile.role` is neither `owner`, `admin`, nor `manager`, render an "Acesso negado" card (reuse pattern from `ModuleGuard.tsx`).
      - Sub-nav tabs using shadcn `Tabs` with `TabsList` showing the five section labels; `onValueChange` navigates to the matching sub-route using `useNavigate`.
      - `<Outlet context={{ clientId, organizationId }} />` passes selected ids to child pages.
      Files: `src/pages/maestria/MaestriaLayout.tsx`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors; navigating to `/maestria/bot` renders the header and client picker.

- [ ] 7. Build `BotConfigPage` — Bot Configuration section.
      Replace placeholder in `src/pages/maestria/BotConfigPage.tsx`.
      Uses `useMaestriaAgentConfig(clientId)` from `useOutletContext`.
      Structure (using `SettingsSection` card pattern from `src/components/settings/SettingsSection.tsx`):
      - **Identidade**: agent_name (Input), agent_role (Input), agent_description (Textarea).
      - **Personalidade**: tone (Select: amigavel/profissional/descontraido/tecnico), formality (Slider 1-5), use_emojis (Switch), response_length (Select: curto/medio/longo).
      - **Objetivo**: objective (Select), instructions (Textarea — system prompt).
      - **Canais ativos**: handles_whatsapp / handles_instagram / handles_facebook / handles_comments (Switch row each).
      - **Bot ativo**: is_active (Switch, prominent, top of page).
      - **Handoff**: handoff_keywords (tag input), handoff_after_mins (Input number).
      - **Horário humano**: respond_outside_hours (Switch), outside_hours_message (Textarea), human_hours_start/end (time inputs), human_days (checkbox group).
      Save button calls `save(formValues)`. Shows sonner toast on success/error.
      Files: `src/pages/maestria/BotConfigPage.tsx`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors.

- [ ] 8. Build `KnowledgeBasePage` — Base de Conhecimento section.
      Replace placeholder in `src/pages/maestria/KnowledgeBasePage.tsx`.
      Uses `useMaestriaKnowledge(clientId)` hook from `useOutletContext`.
      Uses shadcn `Tabs` internally with four tabs: **FAQ**, **Políticas**, **Serviços/Produtos**, **Horários**.
      - **FAQ tab**: table listing question + category + priority + active toggle; "+ Adicionar" opens a Dialog with form (question, answer, category, keywords tag-input, priority number). Edit/delete per row.
      - **Políticas tab**: list of title + policy_type + active toggle; Dialog with form (title, content Textarea, policy_type Select).
      - **Serviços/Produtos tab**: list of name + category + active toggle; Dialog with form (name, description, price_info, duration_info, availability, category, keywords).
      - **Horários tab**: 7-row grid (Dom→Sáb) with is_closed Switch + opens_at/closes_at time inputs + notes input. Single save for all rows.
      Files: `src/pages/maestria/KnowledgeBasePage.tsx`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors.

- [ ] 9. Build `FlowBuilderPage` — visual instruction composer.
      Replace placeholder in `src/pages/maestria/FlowBuilderPage.tsx`.
      Visual flow composer using `@dnd-kit/sortable` (already installed).
      Each flow step is a block with a `type` (greeting | collect_data | check_faq | check_policy | send_message | handoff | condition) and a `content` text field.
      State: `FlowStep[]` array maintained in React state; serialises to JSON on save.
      Save: stringifies the JSON and calls `saveChannel(channelType, { instructions: JSON.stringify(steps) })` for the selected channel (whatsapp / instagram_dm / etc.).
      Load: on client/channel change, parses `channelConfigs[channelType]?.instructions` — if valid JSON array, loads as steps; else treats as plain text legacy and wraps in a single step.
      Add step button inserts at bottom; drag handle for reorder; delete button per step.
      Files: `src/pages/maestria/FlowBuilderPage.tsx`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors.

- [ ] 10. Build `WhatsAppTemplatesPage` — Templates WhatsApp section.
      Replace placeholder in `src/pages/maestria/WhatsAppTemplatesPage.tsx`.
      Reuses the existing `useWhatsAppTemplates(connectionId)` hook (at `src/hooks/useWhatsAppTemplates.ts`).
      Connection picker: Select backed by `supabase.from('meta_connections').select('*').eq('organization_id', orgId)` to pick the WABA connection.
      Template list: table with columns name | category | language | status badge (using `statusColor`/`statusLabel` helpers from the hook) | actions (sync status / delete).
      "Sync com Meta" button calls `listFromMeta.mutate()`.
      "+ Novo Template" opens a Dialog:
        - name (Input), category (Select: UTILITY/MARKETING/AUTHENTICATION), language (Input default pt_BR)
        - Components builder: header (optional, Select type TEXT/IMAGE), body (Textarea with `{{1}}` variable syntax hint), footer (optional Input)
        - variable_mapping (key-value pairs, e.g. `1 → customer.name`), variable_examples
      Files: `src/pages/maestria/WhatsAppTemplatesPage.tsx`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors.

- [ ] 11. Build `QuickRepliesPage` — Respostas Rápidas section.
      Replace placeholder in `src/pages/maestria/QuickRepliesPage.tsx`.
      Reads `client_quick_replies` via direct Supabase query (no existing hook — inline query with `useQuery`).
      Table: shortcut | content | category | active toggle.
      "+ Adicionar" Dialog: shortcut (Input, must start with `/`), content (Textarea), category (Input optional).
      Edit via row button (same Dialog pre-filled). Delete with confirmation.
      Files: `src/pages/maestria/QuickRepliesPage.tsx`
      Verify: `node ./node_modules/typescript/bin/tsc -b` — no errors.

- [ ] 12. Final integration and type-check pass.
      - Ensure `src/pages/maestria/index.ts` barrel file exports all six components.
      - Run full build to confirm no remaining TypeScript or import errors.
      Files: `src/pages/maestria/index.ts`
      Verify: `npm run build` exits 0.
