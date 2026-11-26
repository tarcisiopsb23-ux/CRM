# Implementation Plan — Fase 2 do Chatbot Flow Builder (Banco A)

Repo a modificar: `c:\automacoes\C8 Control` (Banco A — projeto principal). **NÃO** tocar `c:\automacoes\CRM`. **NÃO** criar/sincronizar nenhum schema do Banco B — esta tarefa não envolve tabelas do Banco B, então a regra `bank-b-schema-sync` não se aplica.

## Decisões de design (fundamentadas no código)

1. **Reaproveitamento de tipos do bot-router**: `tsconfig.app.json` tem `"include": ["src"]` apenas. Importar `supabase/functions/bot-router/types.ts` (fora de `src`) cruzaria a fronteira do programa TS e quebraria a checagem de tipos. Decisão: criar `src/pages/public-dashboard/flow-builder/flowTypes.ts` espelhando os tipos (`FlowDefinition`, `FlowNode`, `FlowEdge`, `NodeData`, `NodeType`, `ChannelType`, `FlowStatus`, `MatchType`) lidos de `supabase/functions/bot-router/types.ts`. O implementador LÊ o arquivo do bot-router primeiro e copia as declarações — mantém semântica idêntica, sem acoplamento frágil por caminho relativo profundo.
2. **Gate de verificação**: `npm run build` = `vite build` (via `@vitejs/plugin-react-swc`, sem checagem de tipos). É o critério de sucesso #6 do brief e é confiável. `npx tsc -p tsconfig.app.json --noEmit` já falha no baseline por um erro pré-existente em `src/components/contracts/settings/ClauseEditor.tsx` (não nosso). Uso: rodar o build como gate; opcionalmente rodar `tsc` e confirmar que **nenhum erro novo** aparece nos arquivos criados/modificados (o erro do ClauseEditor é pré-existente e aceitável).
3. **Nome do lazy import da rota**: `App.tsx` já declara `const FlowBuilderPage = lazy(() => import("@/pages/FlowBuilderPage"))` para o Flow Builder **admin** (`/flow-builder`). A nova página do cliente é um arquivo diferente em `src/pages/public-dashboard/flow-builder/FlowBuilderPage.tsx`. Para evitar colisão de nome, usar `const ChatbotFlowBuilderPage = lazy(...)`.
4. **URL do editor**: as rotas do cliente ficam aninhadas em `/:slug` sob `PublicDashboardLayout`, então o caminho real é `/:slug/chatbot/flows/:id`. A rota a registrar é `chatbot/flows/:id` (filha de `/:slug`), e a navegação via `useNavigate` deve construir `/${slug}/chatbot/flows/${id}`.
5. **Constraint `chk_scope_channel`** (migration 156): `scope='general'` exige `channel_type IS NULL`; `scope='channel'` exige `channel_type NOT NULL`. O dialog "Novo Flow" e o `upsertFlow` devem respeitar isso (passar `channel_type: null` quando Geral). Os índices únicos parciais `uq_cf_active_general`/`uq_cf_active_channel` tornam obrigatório o arquivamento automático que a RPC `set_flow_status` já faz.
6. **Altura do ReactFlow**: `<ReactFlow>` renderiza com altura 0 se o container não tiver altura explícita. O wrapper deve dar altura (ex.: `h-[calc(100vh-3.5rem)]` ou flex-1 com pai de altura definida).

## Padrões confirmados (de `ChatbotAgentePage.tsx`)

- Supabase: `import { supabase } from "@/lib/supabase";` (Banco A). `supabase.rpc("nome_rpc", { p_... })`.
- Auth: `const { auth, slug } = useClientAuth();` → `clientId = auth?.id ?? ""`, `orgId = auth?.organization_id ?? ""`.
- Toast: `import { toast } from "sonner";` → `toast.success(...)` / `toast.error(...)`.
- Ícones: `lucide-react` (ex.: `GitBranch`, `Plus`, `Pencil`, `Power`, `Archive`, `RotateCcw`, `Loader2`).
- shadcn disponíveis (todos existem em `src/components/ui`): `button, card, input, label, select, textarea, switch, badge, dialog, alert-dialog, separator, tabs, tooltip, scroll-area, slider`.
- Estilo dark: classes `card-surface`, `bg-primary/10`, `text-muted-foreground`, `border-border/50`.
- Header padrão: `import { PageHeader } from "./components/PageHeader";` (`title`, `description`, `action?`).
- `useMutation` de `@tanstack/react-query` para salvar; `date-fns` disponível para formatar `updated_at`.

## Shape do `useClientAuth()` (confirmado lendo `ClientAuthContext.tsx`)

```ts
const { auth, slug } = useClientAuth();
// auth.id             = client_id  (UUID)
// auth.organization_id = org_id    (UUID)
// auth.name           = nome do cliente
// slug                = string (slug do cliente)
// auth pode ser null até carregar -> usar auth?.id ?? ""
```

## Snippet de rota a adicionar no `App.tsx`

Logo após a linha existente `<Route path="chatbot/fluxos" ...>` dentro de `<Route path="/:slug" element={<PublicDashboardLayout />}>`:

```tsx
<Route path="chatbot/flows/:id" element={<Suspense fallback={<PageLoader />}><ChatbotFlowBuilderPage /></Suspense>} />
```

E o lazy import (na seção "Módulo Chatbot", ao lado do `ChatbotFluxosPage`):

```tsx
const ChatbotFlowBuilderPage = lazy(() => import("@/pages/public-dashboard/flow-builder/FlowBuilderPage").then(m => ({ default: m.FlowBuilderPage })));
```

## Dados padrão por tipo de nó (usar ao criar nós no canvas)

```
trigger_keyword: { keywords: [], match_type: 'contains', scope: 'general' }
send_message:     { text: '' }
send_buttons:     { text: '', buttons: [{id:'btn_0',title:''},{id:'btn_1',title:''}], wait_for_reply: true }
question:         { text: '', save_response_to: '', timeout_hours: 24 }
condition:        { variable: '', operator: 'contains', value: '' }
send_document:    { url: '', filename: '', caption: '' }
set_variable:     { variable: '', value: '' }
go_to_flow:       { flow_id: '' }
```

Handles: `condition` → source `yes` e `no`; `send_buttons` → source `btn_0`, `btn_1`, `btn_2`; `question` → source padrão + `timeout`; demais → source único sem id. Todos têm target handle no topo.

---

## Itens (em ordem de dependência)

- [ ] 1. Criar a migration 158 com os RPCs de CRUD de flows.
      Escrever EXATAMENTE o SQL do bloco "Migration 158 (verbatim)" abaixo em `migrations/158_chatbot_flows_rpc.sql`. É Banco A (RPCs SECURITY DEFINER verificam `client_id`), idempotente via `CREATE OR REPLACE` e `ON CONFLICT DO NOTHING` no `schema_migrations`.
      Files: `migrations/158_chatbot_flows_rpc.sql`
      Verify: abrir o arquivo e confirmar as 4 funções (`list_chatbot_flows`, `get_chatbot_flow`, `upsert_chatbot_flow`, `set_flow_status`) e o insert `158_chatbot_flows_rpc`. (Não há build impactado — SQL não entra no bundle do Vite.)

- [ ] 2. Instalar `@xyflow/react`.
      Executar `npm install @xyflow/react@latest --legacy-peer-deps` em `c:\automacoes\C8 Control`. O `--legacy-peer-deps` é necessário porque `@xyflow/react` v12 declara peer deps que podem conflitar com versões já instaladas (React 18.3.1 é compatível com a v12). Confirmar a entrada em `package.json` em `dependencies`.
      Files: `package.json`, `package-lock.json`
      Verify: `npm run build` ainda conclui sem erros; `package.json` contém `"@xyflow/react"`.

- [ ] 3. Criar o hook `useChatbotFlows` e os tipos locais do flow builder.
      Criar `src/pages/public-dashboard/flow-builder/flowTypes.ts` espelhando os tipos lidos de `supabase/functions/bot-router/types.ts` (`NodeType`, `NodeData`, `FlowNode`, `FlowEdge`, `FlowDefinition`, `ChannelType`, `FlowStatus`, `MatchType`). Criar `src/hooks/useChatbotFlows.ts` com: `useFlowList(clientId)` → `{ flows, loading, refetch }` chamando `supabase.rpc("list_chatbot_flows", { p_client_id })`; `useFlowDetail(flowId, clientId)` → `{ flow, loading }` chamando `get_chatbot_flow` (`p_flow_id`, `p_client_id`), pegar `data?.[0]`; `upsertFlow(params)` → retorna UUID chamando `upsert_chatbot_flow` (params: `p_id`, `p_organization_id`, `p_client_id`, `p_name`, `p_description`, `p_scope`, `p_channel_type`, `p_definition` JSONB, `p_default_timeout_hours`); `setFlowStatus(flowId, clientId, status)` chamando `set_flow_status`. Usar `import { supabase } from "@/lib/supabase"`. Depende de nada além do padrão do projeto.
      Files: `src/pages/public-dashboard/flow-builder/flowTypes.ts`, `src/hooks/useChatbotFlows.ts`
      Verify: `npm run build` conclui sem erros.

- [ ] 4. Substituir `ChatbotFluxosPage` pela listagem funcional.
      Reescrever `src/pages/public-dashboard/ChatbotFluxosPage.tsx` (mantém `export function ChatbotFluxosPage()`). Usa `useClientAuth` (`auth`, `slug`), `useFlowList(clientId)`, `upsertFlow`, `setFlowStatus`. Renderiza `PageHeader` com ação "Novo Flow" (abre `Dialog` com Nome obrigatório, Descrição opcional, Escopo select Geral|Canal específico, Canal select — aparece só se escopo=canal; opções whatsapp|instagram_dm|instagram_comment|facebook_dm|facebook_comment). Ao confirmar: chama `upsertFlow` (com `channel_type=null` quando Geral, respeitando `chk_scope_channel`) e navega para `/${slug}/chatbot/flows/${novoId}`. Lista cards com nome, descrição, scope/canal, `Badge` de status (draft=cinza, active=verde, archived=vermelho), `updated_at` formatado (date-fns). Ações por card: Editar (`useNavigate` → `/${slug}/chatbot/flows/${id}`); toggle de status (draft→Ativar verde, active→Desativar cinza, archived→Reativar) via `setFlowStatus`. Ao ativar e já existir flow ativo no mesmo scope/canal, mostrar confirmação "Isso vai arquivar o flow [nome]. Continuar?" antes de chamar. Estado vazio: card com ícone `GitBranch` e "Nenhum flow criado. Clique em Novo Flow para começar.". Toasts sonner. Depende do item 3 (hook).
      Files: `src/pages/public-dashboard/ChatbotFluxosPage.tsx`
      Verify: `npm run build` conclui sem erros.

- [ ] 5. Construir o editor visual (FlowBuilderPage + componentes).
      Criar a estrutura de componentes abaixo. `FlowBuilderPage.tsx` lê `:id` via `useParams`, carrega o flow com `useFlowDetail(id, clientId)`, mantém estado local `nodes`/`edges` (`useNodesState`/`useEdgesState` de `@xyflow/react`) inicializados a partir de `flow.definition`, mapeando entre `FlowNode`/`FlowEdge` (flowTypes) e os tipos do React Flow. Auto-save com debounce 2s → `upsertFlow` com a `definition` atualizada. `FlowToolbar` com nome editável, `Badge` de status, botão Ativar Flow (`setFlowStatus('active')`, confirmação se houver outro ativo no mesmo escopo/canal) e botão Voltar (`navigate(-1)` ou `/${slug}/chatbot/fluxos`). `FlowCanvas` com `<ReactFlow>` + `Background`, `Controls`, `MiniMap`, `nodeTypes` mapeados aos 8 custom nodes, `onNodesChange`, `onEdgesChange`, `onConnect`, `onDrop` (cria nó na posição com dados padrão do item acima), `onNodeClick` (seleciona e abre `FlowPropertiesPanel`); paleta lateral esquerda (`NodePalette`) com os 8 tipos (ícone+label) para arrastar. `FlowPropertiesPanel` formulário dinâmico por `node.type` (inputs/textareas/selects), atualizando `node.data` via `onNodesChange`; mostrar placeholders de variáveis disponíveis (`contact.name`, `contact.phone`, `var.X`) envolvidos por chaves duplas no UI. Cada `FlowNodeTypes/*.tsx` é um custom node com borda colorida por tipo (trigger=roxo, send=azul, question=laranja, condition=verde, document=cinza, set_var=cinza, go_to=roxo), label do tipo + preview (ex.: send_message mostra os primeiros 30 chars do `text`), handles de entrada (topo) e saída (base, múltiplos para condition/send_buttons/question), estado selecionado com borda destacada. Imports: `import { ReactFlow, Background, Controls, MiniMap, useNodesState, useEdgesState, addEdge, Handle, Position, type NodeProps } from '@xyflow/react'; import '@xyflow/react/dist/style.css';` (v12+). Container do canvas com altura explícita. Depende dos itens 2 e 3.
      Files: `src/pages/public-dashboard/flow-builder/FlowBuilderPage.tsx`, `src/pages/public-dashboard/flow-builder/FlowCanvas.tsx`, `src/pages/public-dashboard/flow-builder/FlowToolbar.tsx`, `src/pages/public-dashboard/flow-builder/FlowPropertiesPanel.tsx`, `src/pages/public-dashboard/flow-builder/FlowNodeTypes/TriggerKeywordNode.tsx`, `src/pages/public-dashboard/flow-builder/FlowNodeTypes/SendMessageNode.tsx`, `src/pages/public-dashboard/flow-builder/FlowNodeTypes/SendButtonsNode.tsx`, `src/pages/public-dashboard/flow-builder/FlowNodeTypes/QuestionNode.tsx`, `src/pages/public-dashboard/flow-builder/FlowNodeTypes/ConditionNode.tsx`, `src/pages/public-dashboard/flow-builder/FlowNodeTypes/SendDocumentNode.tsx`, `src/pages/public-dashboard/flow-builder/FlowNodeTypes/SetVariableNode.tsx`, `src/pages/public-dashboard/flow-builder/FlowNodeTypes/GoToFlowNode.tsx`
      Verify: `npm run build` conclui sem erros (inclui o novo chunk de @xyflow/react).

- [ ] 6. Registrar a rota `/chatbot/flows/:id` no `App.tsx`.
      Adicionar o lazy import `ChatbotFlowBuilderPage` (nome distinto do admin `FlowBuilderPage`) na seção "Módulo Chatbot" e a rota `chatbot/flows/:id` como filha de `/:slug` (irmã de `chatbot/fluxos`), conforme snippet acima.
      Files: `src/App.tsx`
      Verify: `npm run build` conclui sem erros.

- [ ] 7. Build final, correção de tipos, commit e push.
      Rodar `npm run build` em `c:\automacoes\C8 Control` e garantir que conclui sem erros. Opcionalmente rodar `npx tsc -p tsconfig.app.json --noEmit` e confirmar que nenhum erro novo aparece nos arquivos criados/modificados (o erro pré-existente em `src/components/contracts/settings/ClauseEditor.tsx` é aceitável e não nosso). Commitar em branch nova (nunca direto em main sem confirmação) com mensagem `feat: flow builder fase 2 — migration 158, listagem de flows e editor visual`, stageando apenas os arquivos desta tarefa. Push para `origin` na branch nova. **Confirmar com o usuário antes de commitar/pushar** (ação que afeta repositório remoto).
      Files: todos os acima
      Verify: `npm run build` exit 0; `git log` mostra o commit; `git push` bem-sucedido.

---

## Migration 158 (verbatim) — escrever exatamente este conteúdo em `migrations/158_chatbot_flows_rpc.sql`

```sql
-- ── Migration 158: RPCs de CRUD para chatbot_flows ───────────────────────────
-- Banco A — isolamento por client_id (todas as RPCs verificam client_id)

-- 1. list_chatbot_flows
CREATE OR REPLACE FUNCTION public.list_chatbot_flows(p_client_id UUID)
RETURNS SETOF public.chatbot_flows
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
    SELECT * FROM public.chatbot_flows
    WHERE client_id = p_client_id
    ORDER BY created_at DESC;
END; $$;
GRANT EXECUTE ON FUNCTION public.list_chatbot_flows(UUID) TO authenticated, service_role;

-- 2. get_chatbot_flow
CREATE OR REPLACE FUNCTION public.get_chatbot_flow(p_flow_id UUID, p_client_id UUID)
RETURNS SETOF public.chatbot_flows
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
    SELECT * FROM public.chatbot_flows
    WHERE id = p_flow_id AND client_id = p_client_id
    LIMIT 1;
END; $$;
GRANT EXECUTE ON FUNCTION public.get_chatbot_flow(UUID, UUID) TO authenticated, service_role;

-- 3. upsert_chatbot_flow
CREATE OR REPLACE FUNCTION public.upsert_chatbot_flow(
  p_id                    UUID,
  p_organization_id       UUID,
  p_client_id             UUID,
  p_name                  TEXT,
  p_description           TEXT DEFAULT NULL,
  p_scope                 TEXT DEFAULT 'general',
  p_channel_type          TEXT DEFAULT NULL,
  p_definition            JSONB DEFAULT '{"nodes":[],"edges":[]}'::jsonb,
  p_default_timeout_hours INT  DEFAULT 24
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF p_id IS NULL THEN
    INSERT INTO public.chatbot_flows (
      organization_id, client_id, name, description,
      scope, channel_type, definition, default_timeout_hours
    ) VALUES (
      p_organization_id, p_client_id, p_name, p_description,
      p_scope, p_channel_type, p_definition, p_default_timeout_hours
    ) RETURNING id INTO v_id;
  ELSE
    UPDATE public.chatbot_flows SET
      name                  = p_name,
      description           = p_description,
      scope                 = p_scope,
      channel_type          = p_channel_type,
      definition            = p_definition,
      default_timeout_hours = p_default_timeout_hours,
      version               = version + 1
    WHERE id = p_id AND client_id = p_client_id
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END; $$;
GRANT EXECUTE ON FUNCTION public.upsert_chatbot_flow(UUID,UUID,UUID,TEXT,TEXT,TEXT,TEXT,JSONB,INT) TO authenticated, service_role;

-- 4. set_flow_status
-- Ao ativar: arquiva automaticamente qualquer outro flow ativo no mesmo scope/canal
CREATE OR REPLACE FUNCTION public.set_flow_status(
  p_flow_id   UUID,
  p_client_id UUID,
  p_status    TEXT
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_scope   TEXT;
  v_channel TEXT;
BEGIN
  SELECT scope, channel_type INTO v_scope, v_channel
  FROM public.chatbot_flows
  WHERE id = p_flow_id AND client_id = p_client_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'flow_not_found'; END IF;

  IF p_status = 'active' THEN
    UPDATE public.chatbot_flows
    SET status = 'archived'
    WHERE client_id   = p_client_id
      AND status      = 'active'
      AND id         <> p_flow_id
      AND scope       = v_scope
      AND (v_scope = 'general' OR channel_type = v_channel);
  END IF;

  UPDATE public.chatbot_flows SET status = p_status
  WHERE id = p_flow_id AND client_id = p_client_id;
END; $$;
GRANT EXECUTE ON FUNCTION public.set_flow_status(UUID, UUID, TEXT) TO authenticated, service_role;

INSERT INTO public.schema_migrations (version)
VALUES ('158_chatbot_flows_rpc')
ON CONFLICT (version) DO NOTHING;
```

---

## Riscos

- **`@xyflow/react` peer deps**: pode haver conflito de peer deps com pacotes já instalados. O `--legacy-peer-deps` resolve a instalação; React 18.3.1 é compatível com a v12. Se ainda assim falhar, fixar uma versão específica da v12 (ex.: `@xyflow/react@^12`).
- **Cross-boundary de tipos**: `tsconfig.app.json` inclui só `src`. Por isso NÃO importar de `supabase/functions/bot-router/types.ts` no frontend — espelhar os tipos em `flowTypes.ts` (decisão acima).
- **Constraint `chk_scope_channel`**: o dialog "Novo Flow" e o `upsertFlow` devem passar `channel_type=null` quando escopo=Geral, e um canal válido quando escopo=Canal específico — senão o insert viola a CHECK constraint.
- **Índices únicos parciais ativos**: ativar um flow sem o arquivamento automático violaria `uq_cf_active_*`. A RPC `set_flow_status` já arquiva; o UI só precisa confirmar com o usuário antes de ativar quando há outro ativo.
- **Altura do ReactFlow**: container sem altura explícita → canvas invisível. Dar altura no wrapper.
- **Build não checa tipos**: `vite build` (swc) não valida tipos. Validar manualmente os arquivos novos com o editor/tsc direcionado para evitar erros de tipo que o build não pegaria.
- **Commit/push afeta repositório remoto**: confirmar com o usuário antes de commitar e pushar (item 7).
