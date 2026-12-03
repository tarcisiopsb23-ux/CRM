<<<<<<< HEAD
# Implementation Plan — Painel de Configuração Maestr.IA

> **Status de exploração**: O projeto já possui implementações completas de todas as quatro seções
> pedidas (Agente, Conhecimento, Fluxos, Templates). As páginas, rotas e sidebar já existem sob o
> grupo "Chatbot". O trabalho real consiste em:
> 1. Renomear o grupo "Chatbot" para "Maestr.IA" no sidebar
> 2. Adicionar Templates WhatsApp ao grupo Maestr.IA no sidebar
> 3. Criar hooks extraídos (`useMaestriaConfig`, `useKnowledgeBase`) para as páginas que os têm inline
> 4. Adicionar controle de acesso por role para as rotas `/chatbot/*` no `PublicDashboardLayout.tsx`
> 5. Corrigir `useWhatsAppTemplates` para funcionar no contexto do dashboard público (usa `useOrganization` do CRM em vez de `useClientAuth`)

---

## Schema das tabelas relevantes

### `agent_configs` (Banco A)
| Coluna | Tipo | Descrição |
|---|---|---|
| id | UUID PK | |
| client_id | UUID | UNIQUE — 1 config por cliente |
| organization_id | UUID | |
| is_active | BOOLEAN | Toggle global do bot |
| agent_name | TEXT | Nome do agente |
| agent_role | TEXT | Função |
| agent_description | TEXT | Contexto adicional |
| tone | TEXT | `amigavel\|profissional\|descontraido\|tecnico` |
| formality | INTEGER | 1–5 |
| use_emojis | BOOLEAN | |
| response_length | TEXT | `curto\|medio\|longo` |
| objective | TEXT | `atendimento\|qualificacao\|vendas\|agendamento\|suporte\|personalizado` |
| instructions | TEXT | Instruções livres |
| behavior_* | BOOLEAN | use_knowledge, collect_data, update_crm, create_deal, handoff |
| handoff_keywords | TEXT[] | |
| handoff_after_mins | INTEGER | |
| respond_outside_hours | BOOLEAN | |
| outside_hours_message | TEXT | |
| handles_whatsapp / handles_instagram / handles_facebook / handles_comments | BOOLEAN | |
| bot_mode | TEXT | `padrao\|flow` (adicionado por migration posterior) |
| bot_mode_per_channel | JSONB | Record<channel, 'padrao'\|'flow'> |
| whatsapp_tone / formality / response_length / instructions | TEXT/INT | Overrides por canal (migration 137) |
| instagram_tone / formality / response_length / instructions | TEXT/INT | |
| facebook_tone / formality / response_length / instructions | TEXT/INT | |

### `agent_channel_configs` (Banco A — per-channel, migration 106+)
Armazenada separadamente; acessada via RPCs `get_agent_channel_configs` / `upsert_agent_channel_config`.

### `client_knowledge_faqs` (Banco A)
id, client_id, organization_id, question, answer, keywords TEXT[], category, priority, active

### `client_knowledge_policies` (Banco A)
id, client_id, organization_id, title, content, policy_type, active

### `client_knowledge_services` (Banco A)
id, client_id, organization_id, name, description, price_info, duration_info, category, keywords TEXT[], active

### `chatbot_flows` (Banco A)
id, organization_id, client_id, name, description, scope (`general|channel`), channel_type, definition JSONB, version, status (`draft|active|archived`), default_timeout_hours

### `whatsapp_templates` (Banco A)
id, organization_id, meta_template_id, waba_id, connection_id, name, category, language, status, components JSONB, variable_mapping JSONB, variable_examples JSONB

---

## RPCs disponíveis

| RPC | Parâmetros principais | Retorno |
|---|---|---|
| `get_agent_channel_configs(p_client_id)` | client_id | Record<channel, config> |
| `upsert_agent_channel_config(p_client_id, p_organization_id, p_channel_type, ...)` | vários | VOID |
| `get_agent_config_for_client(p_client_id)` | client_id | SETOF agent_configs |
| `set_bot_mode(p_client_id, p_bot_mode, p_bot_mode_per_channel)` | | VOID |
| `get_knowledge_faqs_for_client(p_client_id)` | | SETOF client_knowledge_faqs |
| `insert_knowledge_faq(...)` | | VOID |
| `update_knowledge_faq(...)` | | VOID |
| `delete_knowledge_faq(p_id)` | | VOID |
| `get_knowledge_policies_for_client(p_client_id)` | | SETOF |
| `insert/update/delete_knowledge_policy(...)` | | VOID |
| `get_knowledge_services_for_client(p_client_id)` | | SETOF |
| `insert/update/delete_knowledge_service(...)` | | VOID |
| `list_chatbot_flows(p_client_id)` | | SETOF chatbot_flows |
| `get_chatbot_flow(p_flow_id, p_client_id)` | | SETOF chatbot_flows |
| `upsert_chatbot_flow(...)` | | UUID |
| `set_flow_status(p_flow_id, p_client_id, p_status)` | | VOID |
| `upsert_agent_config_v2(p_client_id, p_organization_id, ...)` | vários | VOID |
| `get_agent_channel_config(p_client_id)` | | SETOF |
| `upsert_client_attendance_config(...)` | | VOID |
| `get_client_attendance_config(p_client_id)` | | SETOF |

---

## Estrutura de arquivos

### Arquivos a criar

```
src/hooks/useMaestriaConfig.ts          — hook para agent_configs (CRUD por client)
src/hooks/useKnowledgeBase.ts           — hook para FAQ, políticas, serviços (lê do Banco A via RPCs)
```

### Arquivos a modificar

| Arquivo | O que mudar |
|---|---|
| `src/pages/public-dashboard/PublicDashboardSidebar.tsx` | Renomear label "Chatbot" → "Maestr.IA"; adicionar Templates WhatsApp ao `CHATBOT_NAV` |
| `src/pages/public-dashboard/PublicDashboardLayout.tsx` | Adicionar entradas de role guard para `/chatbot/*` em `ROUTE_ROLE_MAP` |
| `src/hooks/useWhatsAppTemplates.ts` | Aceitar `clientId` e `organizationId` externos como props opcionais, sem depender de `useOrganization` do CRM |

---

## Controle de acesso

### Estratégia de roles para chatbot pages
- `chatbot/canais` — `member` (visualizar status de canais)
- `chatbot/agente` — `manager` (editar configuração do agente)
- `chatbot/conhecimento` — `manager` (editar base de conhecimento)
- `chatbot/fluxos` — `manager` (gerenciar fluxos)
- `chatbot/flows/:id` — `manager` (editar flow builder)
- `mensagens/templates` — `manager` (gerenciar templates)

Adicionar ao `ROUTE_ROLE_MAP` em `PublicDashboardLayout.tsx`:
```ts
"/chatbot/agente":       "manager",
"/chatbot/conhecimento": "manager",
"/chatbot/fluxos":       "manager",
"/chatbot/flows":        "manager",
```

O sidebar já filtra itens por role via `userRole`; adicionar filtro ao `CHATBOT_NAV` no sidebar semelhante ao `CONFIG_NAV`.

---

## Rotas existentes (não precisa criar)

```
/:slug/chatbot/canais          → ChatbotCanaisPage
/:slug/chatbot/agente          → ChatbotAgentePage
/:slug/chatbot/conhecimento    → ChatbotConhecimentoPage
/:slug/chatbot/fluxos          → ChatbotFluxosPage
/:slug/chatbot/flows/:id       → ChatbotFlowBuilderPage
/:slug/mensagens/templates     → WhatsAppTemplatesPage
```

---

## Plano de implementação

- [ ] 1. Criar `src/hooks/useMaestriaConfig.ts`

  Hook que centraliza leitura/escrita de `agent_configs` e `agent_channel_configs` para o contexto do dashboard público (usa `useClientAuth` e `supabase` do Banco A). Expõe:
  - `configs: Record<ChannelType, ChannelConfig>` — configs por canal
  - `botActive: boolean`
  - `botMode: 'padrao' | 'flow'`
  - `botModePerChannel: Record<string, 'padrao' | 'flow'>`
  - `save(configs, botActive, botMode, botModePerChannel): Promise<void>`
  - `isLoading: boolean`, `isSaving: boolean`

  Implementação: extrai a lógica de load/save já existente em `ChatbotAgentePage.tsx` para o hook.

  **Arquivos**: `src/hooks/useMaestriaConfig.ts`

  **Verificar**: `npm run build` — sem erros de TypeScript.

- [ ] 2. Criar `src/hooks/useKnowledgeBase.ts`

  Hook que agrupa as operações de conhecimento para o dashboard público. Expõe:
  - `faqs`, `policies`, `services` (listagens)
  - `isLoading: boolean`
  - `createFaq`, `updateFaq`, `deleteFaq`
  - `createPolicy`, `updatePolicy`, `deletePolicy`
  - `createService`, `updateService`, `deleteService`

  Usa `supabase.rpc()` com os RPCs existentes da migration 129.
  Requer `clientId` e `organizationId` como parâmetros (não usa hooks de contexto do CRM).

  **Arquivos**: `src/hooks/useKnowledgeBase.ts`

  **Verificar**: `npm run build` — sem erros de TypeScript.

- [ ] 3. Adicionar role guards para rotas chatbot em `PublicDashboardLayout.tsx`

  Adicionar ao `ROUTE_ROLE_MAP`:
  ```ts
  "/chatbot/agente":       "manager",
  "/chatbot/conhecimento": "manager",
  "/chatbot/fluxos":       "manager",
  "/chatbot/flows":        "manager",
  ```

  Viewers e members são redirecionados para `/${slug}` ao tentar acessar essas rotas.

  **Arquivos**: `src/pages/public-dashboard/PublicDashboardLayout.tsx`

  **Verificar**: `npm run build` — sem erros; `npm test` — testes existentes passam.

- [ ] 4. Renomear sidebar "Chatbot" → "Maestr.IA" e adicionar Templates WhatsApp

  Em `PublicDashboardSidebar.tsx`:
  - Renomear o label do `AccordionGroup` de "Chatbot" para "Maestr.IA"
  - Adicionar ao `CHATBOT_NAV`:
    ```ts
    { title: "Templates WhatsApp", url: "mensagens/templates", icon: MessageCircle },
    ```
  - Aplicar filtro de role aos itens do grupo Maestr.IA: exibir "Canais" para todos com `member+`, demais itens apenas para `manager+`

  **Arquivos**: `src/pages/public-dashboard/PublicDashboardSidebar.tsx`

  **Verificar**: `npm run build` — sem erros; inspecionar no browser que o grupo aparece como "Maestr.IA" com 5 itens.

- [ ] 5. Corrigir `useWhatsAppTemplates` para contexto do dashboard público

  O hook existente usa `useOrganization()` (hook do CRM, fora do `ClientAuthContext`). Adicionar suporte a `externalOrganizationId` já existe, mas a Edge Function usa `supabase.auth.getSession()` que retorna null no dashboard público.

  Modificar `callTemplateService` dentro do hook para aceitar um `sessionToken?: string` e usar o token da sessão do cliente (via `sessionStorage.getItem('client_auth_v2_${slug}')`) quando `supabase.auth.getSession()` retornar null.

  Alternativamente (mais simples): a `WhatsAppTemplatesPage` já contém sua própria lógica de token — a página não usa o hook `useWhatsAppTemplates`. Nenhuma alteração necessária no hook.

  **Arquivos**: (nenhum — a página já funciona com lógica própria)

  **Verificar**: `npm run build` — sem erros.

---

## Componentes existentes (não criar)

| Componente | Responsabilidade |
|---|---|
| `ChatbotCanaisPage` | Status e toggles Bot/Humano por canal Meta |
| `ChatbotAgentePage` | Identidade, personalidade, objetivo, handoff por canal |
| `ChatbotConhecimentoPage` | FAQ, Políticas, Serviços, Horários, Contato, Docs |
| `ChatbotFluxosPage` | Lista flows com ativar/desativar |
| `ChatbotFlowBuilderPage` | Editor visual de nodes/edges |
| `WhatsAppTemplatesPage` | Templates HSM aprovados pela Meta |
| `PageHeader` | Header reutilizável com título/descrição/ação |
| `CredentialsErrorState` | Estado de erro de credenciais |
| `StatusBadge` | Badge de status genérico |
| `DeleteConfirmDialog` | Dialog de confirmação de exclusão |

---

## Hooks a criar

| Hook | Arquivo | Responsabilidade |
|---|---|---|
| `useMaestriaConfig` | `src/hooks/useMaestriaConfig.ts` | CRUD agent_configs + agent_channel_configs |
| `useKnowledgeBase` | `src/hooks/useKnowledgeBase.ts` | CRUD FAQ/políticas/serviços via RPCs migration 129 |

## Hooks existentes (reutilizar)

| Hook | Arquivo | Usado por |
|---|---|---|
| `useChatbotFlows` (useFlowList, useUpsertFlow, useSetFlowStatus) | `src/hooks/useChatbotFlows.ts` | ChatbotFluxosPage, FlowBuilderPage |
| `useWhatsAppTemplates` | `src/hooks/useWhatsAppTemplates.ts` | Não usado pelo dashboard público (página tem lógica própria) |
| `useClientAuth` | `src/hooks/useClientAuth.ts` | Todas as páginas do dashboard público |
| `useDynamicClient` | `src/hooks/useDynamicClient.ts` | Acesso ao Banco A com JWT do cliente |

---

## Notas de implementação

1. **Banco A vs Banco B**: `supabase` (importado de `@/lib/supabase`) é o Banco A. `useDynamicClient()` também aponta para o Banco A com o JWT da sessão do cliente injetado. Para tabelas de cliente (`client_ai_settings`), usar `useDynamicClient()`.

2. **client_id e organization_id**: Extrair via `const { auth } = useClientAuth()` → `auth?.id` (client_id) e `auth?.organization_id`.

3. **Role check no sidebar**: O padrão existente (ver `CONFIG_NAV` no sidebar) filtra por `userRole` no map. Para Maestr.IA: itens de configuração mostrados apenas quando `["owner","admin","manager"].includes(userRole)`.

4. **Módulo guard**: O grupo Maestr.IA no sidebar só aparece quando `modules_config?.automation_enabled === true`. Isso já está implementado.
=======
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
>>>>>>> maestria/main
