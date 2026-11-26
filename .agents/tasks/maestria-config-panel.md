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
