# Plano de Migração — Flow Builder visual do C8 Control → Maestria (CRM)

> Meta: substituir o flow builder simples do Maestria (dnd-kit, passos textuais salvos em
> `agency_channel_configs.instructions`) pelo flow builder visual completo do C8 Control
> (React Flow com nós visuais, painel de propriedades, lista de flows, ativação e
> `go_to_flow`), rodando dentro do módulo `/chatbot/*` (Maestria) já existente no CRM.

Fonte: `c:\automacoes\C8 Control` · Destino: `c:\automacoes\CRM`

---

## 1. Resumo da investigação (fundamenta as decisões)

**Projetos são forks do mesmo codebase `maestr-ia-crm`** (package.json quase idênticos, mesmas
estruturas `public-dashboard/` e `maestria/`). Diferenças relevantes:

| Aspecto | C8 Control (fonte) | CRM (destino) |
|---|---|---|
| Dependência de flow | `@xyflow/react@^12.12.0` instalada | **NÃO tem** `@xyflow/react` |
| Gerenciador de pacotes | `bun` (`bun.lockb`) | `bun` (`bun.lockb`) |
| Escopo do builder | **Cliente** (`useClientAuth` → `auth.id` = `client_id`) | **Agência** (`useOrganization` → `organization_id`; sem `client_id`) |
| Onde vive a rota | `/:slug/chatbot/fluxos` + `/:slug/chatbot/flows/:id` (dentro de `PublicDashboardLayout` / `ClientAuthProvider`) | `/chatbot/flow` (única página, dentro de `AppLayout` / `ModuleGuard`, **sem** `ClientAuthProvider`) |
| Modelo de dados | tabela `chatbot_flows` (Banco A) + 4 RPCs SECURITY DEFINER (migrations 156 e 158) | **Não tem** `chatbot_flows` nem as RPCs (confirmado em `CRM/.agents/tasks/agency-bot-config-investigation.md`). Usa `agency_channel_configs.instructions` |
| `CredentialsErrorState` | `src/pages/public-dashboard/components/CredentialsErrorState.tsx` | existe no **mesmo** caminho |
| `PageHeader` | `src/pages/public-dashboard/components/PageHeader.tsx` | existe no **mesmo** caminho |
| `useClientAuth` / `lib/supabase` | sim | sim (`useClientAuth` retorna contexto com `auth`/`slug`; `auth.id`, `auth.organization_id`) |
| Funções SQL auxiliares | `get_user_organization_id()`, `update_updated_at_column()` | **existem** (Banco A) |
| Componentes UI usados | button, input, badge, label, textarea, switch, select, scroll-area, alert-dialog, dialog, card | **todos existem** em `src/components/ui/` |
| Numeração de migrations | 155, 156, 157, 158 (chatbot) | migra até 170; **156 é outro arquivo** (invoices) — numeração divergiu |

**Onde os flows são persistidos:** tabela `chatbot_flows` no **Banco A** (comentários das
migrations 156/158 e do hook `useChatbotFlows` do C8 Control confirmam "Banco A"). O CRM
declara "Banco A unificado — não existe mais Banco B" em `ClientAuthContext.tsx`. Portanto
esta migração é **Banco A** (novo schema + RPCs), **NÃO Banco B** (ver seção 7).

**Arquivos do builder que copiam verbatim (zero adaptação):** `flowTypes.ts`, `FlowCanvas.tsx`,
`FlowToolbar.tsx`, `FlowPropertiesPanel.tsx`, `_shared.tsx`, `DeleteableEdge.tsx` e os 8
`FlowNodeTypes/*.tsx`. Confirmado: nenhum deles importa `@/` além de `@/components/ui/*`
(todos presentes) — exceto `FlowBuilderPage.tsx`, que importa `useClientAuth` e
`../components/CredentialsErrorState` (import path-sensitive, convertido p/ absoluto na adaptação).

---

## 2. Decisões de design (registradas, não deixadas em aberto)

**D1 — Escopo: agência, não cliente.** O Maestria do CRM é agency-scoped (`useOrganization`,
sem `client_id`). O builder do C8 Control é client-scoped (`useClientAuth`). Para o builder
funcionar dentro do `/chatbot/*` existente do CRM, **adapta-se o modelo de dados e os hooks/
páginas para agency-scoped** (`organization_id` obrigatório, `client_id` nullable e sempre
`null` no uso da agência). Os arquivos visuais (canvas, nós, painel, toolbar, types) copiam
verbatim — essa é a parte "igual ao C8 Control" que o usuário vê. Esta adaptação é uma
**desviação deliberada e mínima** do schema do C8 Control, justificada pelo modelo agency do
Maestria; registrada aqui para o implementador não "corrigir" de volta.

**D2 — Inclui lista + editor, não só canvas.** "Igual ao C8 Control" significa a experiência
completa: página de lista (`ChatbotFluxosPage` — criar/ativar/arquivar flows) + editor visual
(`FlowBuilderPage` com `:id`). Portanto portam-se **ambas** as páginas, o hook `useChatbotFlows`
e as migrations de tabela + RPCs. O `go_to_flow` (linkar flows) só faz sentido com a lista.

**D3 — Destino dos arquivos.** Builder em `src/pages/maestria/flow-builder/` (conforme spec);
lista em `src/pages/maestria/ChatbotFluxosPage.tsx`; hook em `src/hooks/useChatbotFlows.ts`;
migrations em `migrations/171_*.sql` e `migrations/172_*.sql` (Banco A, padrão numérico usado
pelas migrations de chatbot/agency existentes como 162/165/168). O `FlowBuilderPage.tsx` do
Maestria vira um re-export de 1 linha do editor em `flow-builder/`.

**D4 — Rotas.** Substituir `/chatbot/flow` por `/chatbot/fluxos` (lista) + `/chatbot/flows/:id`
(editor). Atualizar o redirect `/maestria/flow` → `/chatbot/fluxos` e o item de nav no
`MaestriaLayout`.

**D5 — Runtime do bot fora de escopo.** Este plano entrega o **builder + persistência +
gestão** (criar/editar/ativar flows). NÃO cobre a execução dos flows em mensagens reais (que
exige o Edge Function `bot-router`, a tabela `contact_flow_state` — migration 157 do C8
Control —, o toggle `bot_mode` — migration 155 — e o wiring do n8n). Isso é um follow-up
separado; sinalizado para não criar expectativa de que flows passam a rodar sozinhos.

---

## 3. Plano de implementação (ordenado por dependência)

- [ ] **1. Instalar `@xyflow/react` no CRM.**
      Adicionar a mesma versão usada pelo C8 Control para garantir paridade de API.
      Files: `c:\automacoes\CRM\package.json`, `c:\automacoes\CRM\bun.lockb`
      Verify: `cd "c:\automacoes\CRM" && bun add @xyflow/react@^12.12.0` — depois
      `bun pm ls @xyflow/react` (ou `Test-Path "c:\automacoes\CRM\node_modules\@xyflow\react"`)
      confirma a instalação.

- [ ] **2. Criar a migration 171 — tabela `chatbot_flows` (Banco A, agency-scoped).**
      Copiar `c:\automacoes\C8 Control\migrations\156_chatbot_flows.sql` para
      `c:\automacoes\CRM\migrations\171_chatbot_flows.sql` e **adaptar**:
      - `client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE` →
        `client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL` (nullable; agência usa NULL).
      - Unique index `uq_cf_active_general`: trocar `(client_id)` por `(organization_id)`.
      - Unique index `uq_cf_active_channel`: trocar `(client_id, channel_type)` por
        `(organization_id, channel_type)`.
      - Manter: `chk_scope_channel`, trigger `trg_chatbot_flows_updated_at` (função
        `update_updated_at_column()` já existe no CRM), RLS policy `cf_auth` com
        `organization_id = get_user_organization_id()` (função já existe no CRM), grants,
        índices regulares (`idx_cf_*` agora sobre `organization_id`), e o
        `INSERT INTO schema_migrations (version) VALUES ('171_chatbot_flows') ON CONFLICT DO NOTHING;`.
      - Tudo idempotente (`IF NOT EXISTS` / `DROP ... IF EXISTS`), conforme padrão do projeto.
      Files: `c:\automacoes\CRM\migrations\171_chatbot_flows.sql`
      Verify: `cd "c:\automacoes\CRM" && npx tsc --noEmit 2>&1 | Select-Object -First 30` — sem
      erros novos (SQL não é checado pelo tsc; a verificação real é aplicar a migration ao
      Supabase Banco A do CRM e rodar `\d chatbot_flows` — passo manual que exige acesso ao DB;
      re-executar não pode dar erro).

- [ ] **3. Criar a migration 172 — RPCs de CRUD `chatbot_flows` (Banco A, agency-scoped).**
      Copiar `c:\automacoes\C8 Control\migrations\158_chatbot_flows_rpc.sql` para
      `c:\automacoes\CRM\migrations\172_chatbot_flows_rpc.sql` e **adaptar** todas as 4 funções
      para filtrar por `organization_id` (em vez de `client_id`):
      - `list_chatbot_flows(p_organization_id UUID)` → `WHERE organization_id = p_organization_id ORDER BY created_at DESC`.
      - `get_chatbot_flow(p_flow_id UUID, p_organization_id UUID)` → `WHERE id = p_flow_id AND organization_id = p_organization_id LIMIT 1`.
      - `upsert_chatbot_flow(p_id, p_organization_id, p_client_id UUID DEFAULT NULL, p_name, p_description, p_scope, p_channel_type, p_definition, p_default_timeout_hours)` →
        no INSERT incluir `client_id` (vem NULL); no UPDATE manter `WHERE id = p_id AND organization_id = p_organization_id`.
      - `set_flow_status(p_flow_id UUID, p_organization_id UUID, p_status TEXT)` → buscar
        `scope, channel_type` por `id AND organization_id = p_organization_id`; ao ativar,
        arquivar concorrentes com `WHERE organization_id = p_organization_id AND status='active'
        AND id <> p_flow_id AND scope = v_scope AND (v_scope='general' OR channel_type = v_channel)`.
      - Manter `SECURITY DEFINER SET search_path = public`, `GRANT EXECUTE TO authenticated, service_role`,
        e `INSERT INTO schema_migrations (version) VALUES ('172_chatbot_flows_rpc') ON CONFLICT DO NOTHING;`.
      Files: `c:\automacoes\CRM\migrations\172_chatbot_flows_rpc.sql`
      Verify: aplicar ao Banco A e rodar `SELECT list_chatbot_flows('<org-uuid>')` → lista
      vazia sem erro de permissão (passo manual; o tsc não cobre SQL).

- [ ] **4. Copiar o diretório do builder (11 arquivos) — 9 verbatim, 2 a adaptar no passo 6.**
      Copiar TODO o diretório `c:\automacoes\C8 Control\src\pages\public-dashboard\flow-builder\`
      para `c:\automacoes\CRM\src\pages\maestria\flow-builder\`, mantendo a estrutura
      `FlowNodeTypes/` e `FlowEdgeTypes/`. Arquivos:
      `FlowBuilderPage.tsx` (adaptar no passo 6), `FlowCanvas.tsx` (verbatim),
      `FlowPropertiesPanel.tsx` (verbatim), `FlowToolbar.tsx` (verbatim), `flowTypes.ts`
      (adaptar 1 linha no passo 6: `client_id: string` → `client_id: string | null`),
      `FlowEdgeTypes/DeleteableEdge.tsx` (verbatim),
      `FlowNodeTypes/_shared.tsx` (verbatim), `FlowNodeTypes/TriggerKeywordNode.tsx` (verbatim),
      `FlowNodeTypes/SendMessageNode.tsx` (verbatim), `FlowNodeTypes/SendButtonsNode.tsx` (verbatim),
      `FlowNodeTypes/QuestionNode.tsx` (verbatim), `FlowNodeTypes/ConditionNode.tsx` (verbatim),
      `FlowNodeTypes/SendDocumentNode.tsx` (verbatim), `FlowNodeTypes/SetVariableNode.tsx` (verbatim),
      `FlowNodeTypes/GoToFlowNode.tsx` (verbatim).
      Esses 9 "verbatim" não precisam de nenhuma edição (importam só de `@xyflow/react`,
      `lucide-react` e `@/components/ui/*` que já existem — ou imports locais `./flowTypes`/`./_shared`).
      Files: `c:\automacoes\CRM\src\pages\maestria\flow-builder\**`
      Verify: `cd "c:\automacoes\CRM" && npx tsc --noEmit 2>&1 | Select-String -Pattern "maestria\\flow-builder" | Select-Object -First 30` —
      só deve reportar (se houver) erros do `FlowBuilderPage.tsx` e de `flowTypes.ts`, resolvidos no passo 6; os demais não dão erro.

- [ ] **5. Copiar e adaptar o hook `useChatbotFlows` (agency-scoped).**
      Copiar `c:\automacoes\C8 Control\src\hooks\useChatbotFlows.ts` para
      `c:\automacoes\CRM\src\hooks\useChatbotFlows.ts` e **adaptar**:
      - Trocar o import de tipos: `from "@/pages/public-dashboard/flow-builder/flowTypes"` →
        `from "@/pages/maestria/flow-builder/flowTypes"`.
      - `useFlowList(organizationId)` → `rpc("list_chatbot_flows", { p_organization_id: organizationId })`.
      - `useFlowDetail(flowId, organizationId)` → `rpc("get_chatbot_flow", { p_flow_id: flowId, p_organization_id: organizationId })`.
      - `useUpsertFlow()`: no `rpc("upsert_chatbot_flow", {...})` enviar `p_organization_id: params.organization_id`
        e `p_client_id: params.client_id ?? null` (manter `p_id`, `p_name`, `p_description`,
        `p_scope`, `p_channel_type`, `p_definition`, `p_default_timeout_hours`).
      - `useSetFlowStatus()` → `rpc("set_flow_status", { p_flow_id: flowId, p_organization_id: organizationId, p_status: status })`.
      - Em `UpsertFlowParams`, tornar `client_id: string | null`.
      - Ajustar os `queryKey` de `["chatbot_flows", clientId]` para `["chatbot_flows", organizationId]`
        (e `["chatbot_flow", flowId, organizationId]`), e o `enabled`/`staleTime` correspondentes.
      Files: `c:\automacoes\CRM\src\hooks\useChatbotFlows.ts`
      Verify: `npx tsc --noEmit 2>&1 | Select-String -Pattern "useChatbotFlows" | Select-Object -First 20` → sem erros.

- [ ] **6. Adaptar `FlowBuilderPage.tsx` (editor) e `flowTypes.ts` para agency-scoped.**
      Editar `c:\automacoes\CRM\src\pages\maestria\flow-builder\FlowBuilderPage.tsx`:
      - Trocar `import { useClientAuth } from "@/hooks/useClientAuth";` por
        `import { useOrganization } from "@/hooks/useOrganization";`.
      - Trocar `import { CredentialsErrorState } from "../components/CredentialsErrorState";`
        por `import { CredentialsErrorState } from "@/pages/public-dashboard/components/CredentialsErrorState";`
        (caminho absoluto — o `../components` relativo não resolve em `maestria/flow-builder/`;
        o componente existe no mesmo lugar do CRM). NOTA: o `CredentialsErrorState` fala de
        credenciais Supabase do cliente, que não se aplica ao contexto agency; substituir o
        guard `if (!auth) return <CredentialsErrorState />;` por um guard de organização
        (ex: `if (!orgId) return <div className="p-6 text-sm text-muted-foreground">Organização não encontrada.</div>;`)
        e remover o import de `CredentialsErrorState`.
      - Substituir `const { auth, slug } = useClientAuth(); const clientId = auth?.id ?? ""; const orgId = auth?.organization_id ?? "";`
        por `const orgId = useOrganization() ?? "";` (e `const clientId = null;`).
      - Ajustar todas as chamadas que usavam `clientId` para passar `null`/`orgId` conforme o
        hook adaptado: `useFlowDetail(flowId, orgId)`, `useFlowList(orgId)`,
        `upsertFlow({ id: flowId, organization_id: orgId, client_id: null, ... })`,
        `setFlowStatus(flowId, orgId, "active")`. Onde havia `if (!flowId || !clientId || !orgId) return;`
        em `doSave`, trocar para `if (!flowId || !orgId) return;`.
      - Navegação: `navigate(`/${slug}/chatbot/fluxos`)` → `navigate("/chatbot/fluxos")` (sem
        `:slug` no admin). Idem no botão Voltar do "Flow não encontrado".
      - Em `flowTypes.ts`: `client_id: string;` → `client_id: string | null;` (na interface `ChatbotFlow`).
      Files: `c:\automacoes\CRM\src\pages\maestria\flow-builder\FlowBuilderPage.tsx`,
      `c:\automacoes\CRM\src\pages\maestria\flow-builder\flowTypes.ts`
      Verify: `npx tsc --noEmit 2>&1 | Select-String -Pattern "maestria\\flow-builder" | Select-Object -First 30` → sem erros.

- [ ] **7. Criar e adaptar `ChatbotFluxosPage.tsx` (lista) no Maestria.**
      Copiar `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotFluxosPage.tsx` para
      `c:\automacoes\CRM\src\pages\maestria\ChatbotFluxosPage.tsx` e **adaptar**:
      - `import { useClientAuth } from "@/hooks/useClientAuth";` → `import { useOrganization } from "@/hooks/useOrganization";`.
      - `import { PageHeader } from "./components/PageHeader";` → `import { PageHeader } from "@/pages/public-dashboard/components/PageHeader";`
        (relativo `./components` não resolve em `maestria/`; `PageHeader` existe no mesmo lugar do CRM).
      - `import { CredentialsErrorState } from "./components/CredentialsErrorState";` → remover;
        trocar `if (!auth) return <CredentialsErrorState />;` por
        `if (!orgId) return <div className="p-6 text-sm text-muted-foreground">Organização não encontrada.</div>;`.
      - `import { ... } from "./flow-builder/flowTypes";` → `import { ... } from "./flow-builder/flowTypes";`
        (resolve, pois `flow-builder/` é irmão sob `maestria/`).
      - Substituir `const { auth, slug } = useClientAuth(); const clientId = auth?.id ?? ""; const orgId = auth?.organization_id ?? "";`
        por `const orgId = useOrganization() ?? "";` (e `const clientId = null;`).
      - `useFlowList(clientId)` → `useFlowList(orgId)`; `upsertFlow({ id: null, organization_id: orgId, client_id: null, ... })`;
        `setFlowStatus(flow.id, orgId, status)`.
      - Navegação: `navigate(`/${slug}/chatbot/flows/${flow.id}`)` → `navigate(`/chatbot/flows/${flow.id}`)`
        (no `editFlow` do `FlowCard` e no `handleCreate`); o `FlowCard` recebe `slug` só para isso —
        remover a prop `slug` e usar o path sem `:slug`. Em `handleCreate`, `if (!clientId || !orgId)` → `if (!orgId)`.
      - Tratamento de erro de ativação concorrente: manter a checagem por `uq_cf_active`/`unique`/`duplicate`.
      Files: `c:\automacoes\CRM\src\pages\maestria\ChatbotFluxosPage.tsx`
      Verify: `npx tsc --noEmit 2>&1 | Select-String -Pattern "ChatbotFluxosPage" | Select-Object -First 30` → sem erros.

- [ ] **8. Tornar `FlowBuilderPage.tsx` do Maestria um re-export do editor.**
      Sobrescrever `c:\automacoes\CRM\src\pages\maestria\FlowBuilderPage.tsx` (atual builder
      dnd-kit de 10KB) por uma única linha que re-exporta o editor do diretório copiado:
      `export { FlowBuilderPage } from "./flow-builder/FlowBuilderPage";`
      Isso mantém o lazy import `./pages/maestria/FlowBuilderPage` do `App.tsx` válido.
      Files: `c:\automacoes\CRM\src\pages\maestria\FlowBuilderPage.tsx`,
      `c:\automacoes\CRM\src\pages\maestria\index.ts` (adicionar `export { ChatbotFluxosPage } from './ChatbotFluxosPage';`)
      Verify: `npx tsc --noEmit 2>&1 | Select-String -Pattern "maestria\\(FlowBuilderPage|index)" | Select-Object -First 20` → sem erros.

- [ ] **9. Atualizar roteamento no `App.tsx` (lista + editor com `:id`).**
      Em `c:\automacoes\CRM\src\App.tsx`:
      - Adicionar lazy import: `const ChatbotFluxosPage = lazy(() => import("./pages/maestria/ChatbotFluxosPage").then(m => ({ default: m.ChatbotFluxosPage })));`.
        (O `FlowBuilderPage` já é importado e continua apontando para `./pages/maestria/FlowBuilderPage`.)
      - No bloco `<Route path="/chatbot" ...>` substituir
        `<Route path="flow" element={<Suspense fallback={<PageLoader />}><FlowBuilderPage /></Suspense>} />`
        por:
        `<Route path="fluxos"     element={<Suspense fallback={<PageLoader />}><ChatbotFluxosPage /></Suspense>} />`
        `<Route path="flows/:id"  element={<Suspense fallback={<PageLoader />}><FlowBuilderPage /></Suspense>} />`
      - Atualizar o redirect `<Route path="/maestria/flow" element={<Navigate to="/chatbot/flow" replace />} />`
        para `<Navigate to="/chatbot/fluxos" replace />`.
      Files: `c:\automacoes\CRM\src\App.tsx`
      Verify: `npx tsc --noEmit 2>&1 | Select-String -Pattern "App\.tsx|FlowBuilderPage|ChatbotFluxosPage" | Select-Object -First 30` → sem erros novos; opcionalmente `bun run build` para confirmar que o bundle resolve as rotas lazy (pode haver erros pré-existentes em outros arquivos — documentar).

- [ ] **10. Atualizar a sub-nav do Maestria.**
      Em `c:\automacoes\CRM\src\pages\maestria\MaestriaLayout.tsx`, no array `NAV_ITEMS`, trocar
      `{ to: "/chatbot/flow", label: "Flow Builder", icon: GitBranch }` por
      `{ to: "/chatbot/fluxos", label: "Fluxos", icon: GitBranch }`.
      Files: `c:\automacoes\CRM\src\pages\maestria\MaestriaLayout.tsx`
      Verify: `npx tsc --noEmit 2>&1 | Select-String -Pattern "MaestriaLayout" | Select-Object -First 10` → sem erros.

- [ ] **11. Verificação final de tipos e build.**
      Rodar `cd "c:\automacoes\CRM" && npx tsc --noEmit 2>&1 | Select-Object -First 30`.
      Critério: **nenhum erro novo** referenciando os arquivos migrados
      (`maestria\flow-builder\*`, `maestria\ChatbotFluxosPage.tsx`, `maestria\FlowBuilderPage.tsx`,
      `maestria\index.ts`, `hooks\useChatbotFlows.ts`, `App.tsx`, `MaestriaLayout.tsx`).
      Erros pré-existentes em outros arquivos são aceitáveis — listar os que aparecerem para
      documentação. Opcional: `bun run build` para validar o bundle (se quebrar apenas por
      erros pré-existentes conhecidos, registrar).
      Files: (verificação, sem edição)
      Verify: comando acima com o critério descrito.

- [ ] **12. Smoke check manual (após aplicar migrations 171/172 ao Banco A).**
      Com as migrations aplicadas e o app rodando (`bun run dev`): acessar `/chatbot/fluxos`,
      criar um flow (dialog "Novo Flow"), confirmar redirecionamento para `/chatbot/flows/:id`,
      arrastar nós do painel esquerda, conectar, editar no painel direito, salvar (auto-save
      2s), ativar; voltar para a lista e ver o flow "Ativo". Verificar `go_to_flow` listando
      outros flows. (Passo manual — não automatizável aqui.)
      Files: (manual)
      Verify: fluxo acima concluído sem erros no console nem toast de erro de RPC.

---

## 4. Lista exata de arquivos (resumo)

**Copiar do C8 Control → CRM (verbatim, sem edição):**
- `src/pages/public-dashboard/flow-builder/FlowCanvas.tsx` → `src/pages/maestria/flow-builder/FlowCanvas.tsx`
- `src/pages/public-dashboard/flow-builder/FlowPropertiesPanel.tsx` → `src/pages/maestria/flow-builder/FlowPropertiesPanel.tsx`
- `src/pages/public-dashboard/flow-builder/FlowToolbar.tsx` → `src/pages/maestria/flow-builder/FlowToolbar.tsx`
- `src/pages/public-dashboard/flow-builder/FlowEdgeTypes/DeleteableEdge.tsx` → `src/pages/maestria/flow-builder/FlowEdgeTypes/DeleteableEdge.tsx`
- `src/pages/public-dashboard/flow-builder/FlowNodeTypes/_shared.tsx` → `src/pages/maestria/flow-builder/FlowNodeTypes/_shared.tsx`
- `src/pages/public-dashboard/flow-builder/FlowNodeTypes/{TriggerKeywordNode,SendMessageNode,SendButtonsNode,QuestionNode,ConditionNode,SendDocumentNode,SetVariableNode,GoToFlowNode}.tsx` → `src/pages/maestria/flow-builder/FlowNodeTypes/` (mesmos nomes)

**Copiar e adaptar:**
- `src/pages/public-dashboard/flow-builder/FlowBuilderPage.tsx` → `src/pages/maestria/flow-builder/FlowBuilderPage.tsx` (auth→useOrganization, import absoluto, nav sem :slug — passo 6)
- `src/pages/public-dashboard/flow-builder/flowTypes.ts` → `src/pages/maestria/flow-builder/flowTypes.ts` (1 linha: `client_id: string | null` — passo 6)
- `src/hooks/useChatbotFlows.ts` → `src/hooks/useChatbotFlows.ts` (org-scoped — passo 5)
- `src/pages/public-dashboard/ChatbotFluxosPage.tsx` → `src/pages/maestria/ChatbotFluxosPage.tsx` (org-scoped, imports absolutos, nav sem :slug — passo 7)
- `migrations/156_chatbot_flows.sql` → `migrations/171_chatbot_flows.sql` (client_id nullable, indexes por org — passo 2)
- `migrations/158_chatbot_flows_rpc.sql` → `migrations/172_chatbot_flows_rpc.sql` (RPCs org-scoped — passo 3)

**Editar no CRM:**
- `src/pages/maestria/FlowBuilderPage.tsx` (re-export de 1 linha — passo 8)
- `src/pages/maestria/index.ts` (adicionar export de `ChatbotFluxosPage` — passo 8)
- `src/App.tsx` (rotas fluxos + flows/:id + redirect — passo 9)
- `src/pages/maestria/MaestriaLayout.tsx` (nav item Fluxos — passo 10)

**Dependência:** `@xyflow/react@^12.12.0` via `bun add` (passo 1)

**Componentes UI usados (todos já existem no CRM — nenhum stub necessário):**
button, input, badge, label, textarea, switch, select, scroll-area, alert-dialog, dialog, card.

---

## 5. Adaptações de import (resumo)

- Nenhum componente UI faltante — todos existem em `c:\automacoes\CRM\src\components\ui\`.
- O único import path-sensitive (`../components/CredentialsErrorState` em `FlowBuilderPage.tsx`
  e `./components/PageHeader` + `./components/CredentialsErrorState` em `ChatbotFluxosPage.tsx`)
  é convertido para caminho absoluto `@/pages/public-dashboard/components/...` (estes
  componentes existem no mesmo caminho no CRM). No `FlowBuilderPage`, o `CredentialsErrorState`
  é removido (contexto agency não usa credenciais de cliente).
- `useClientAuth` (client-scoped) é trocado por `useOrganization` (agency-scoped) nos 2 arquivos de página.

---

## 6. Verificação do roteamento

`c:\automacoes\CRM\src\App.tsx` hoje importa `FlowBuilderPage` de `./pages/maestria/FlowBuilderPage`
(válido — vira re-export). A mudança de rota é: remover `chatbot/flow`, adicionar
`chatbot/fluxos` (lista) e `chatbot/flows/:id` (editor), e atualizar o redirect
`/maestria/flow` → `/chatbot/fluxos`. O lazy import de `FlowBuilderPage` permanece; adiciona-se
lazy import de `ChatbotFluxosPage`.

---

## 7. Seção Banco B (importante — regra workspace `bank-b-schema-sync`)

**Esta migração NÃO toca o Banco B.** Confirmado:

- A tabela `chatbot_flows` e as 4 RPCs vivem no **Banco A** (comentários explícitos nas
  migrations 156/158 do C8 Control: "Banco A"; o CRM declara "Banco A unificado — não existe
  mais Banco B" em `src/contexts/ClientAuthContext.tsx`).
- Não há CREATE/ALTER/DROP em `migrations/bank_b_full_schema.sql`, nem no schema inline
  (`BANK_B_FULL_SCHEMA`) de `supabase/functions/provision-client-db/index.ts`.
- Portanto o checklist da regra `bank-b-schema-sync` **não se aplica**: nenhuma versão de
  `bank_b_full_schema.sql` precisa ser incrementada, e o schema inline do
  `provision-client-db` não muda.

As únicas alterações de schema são **Banco A** — dois novos arquivos numerados
(`migrations/171_chatbot_flows.sql` e `migrations/172_chatbot_flows_rpc.sql`), seguindo o
padrão das migrations de chatbot/agency já existentes (162, 165, 168). Aplicar ao Supabase
Banco A do CRM é um passo manual (SQL editor ou runner de migrations) que exige acesso ao
banco; o `tsc --noEmit` não valida SQL.

---

## 8. Fora de escopo (sinalizado)

- **Runtime do bot**: executar flows em mensagens reais exige o Edge Function `bot-router`
  (com `types.ts`/`variables.ts`), a tabela `contact_flow_state` (migration 157 do C8 Control),
  o toggle `bot_mode`/`bot_mode_per_channel` (migration 155) e o wiring do n8n para chamar o
  router. **Não incluído** — este plano entrega apenas o editor visual + persistência + gestão
  (criar/editar/ativar). Sem o runtime, flows ficam salvos e ativáveis, mas não são
  disparados automaticamente pelas mensagens.
- Remoção/limpeza do builder dnd-kit antigo: o arquivo `FlowBuilderPage.tsx` antigo é
  sobrescrito pelo re-export (passo 8); o hook `useMaestriaAgentConfig` e a tabela
  `agency_channel_configs` permanecem intocados (usados por `BotConfigPage`).
