# Chatbot Flow Builder — Roadmap de Fases Restantes

**Produto:** C8 Control  
**Data:** 2025  
**Status da Fase 1:** Motor implementado, migrations rodadas, toggle UI pronto. **Falta: wiring n8n + builder visual.**

---

## Diagnóstico: Por que ainda não funciona

A investigação do código revela os seguintes bloqueios ativos:

| # | Problema | Impacto |
|---|---|---|
| 1 | **n8n não foi alterado** | O n8n nunca chama o `bot-router`. Mensagens passam direto para a IA, ignorando todo o motor. |
| 2 | **Nenhum fluxo ativo existe no banco** | Mesmo que o modo seja `flow`, o `resolve_bot_strategy` retorna `padrao` se não houver um `chatbot_flows` com `status='active'`. |
| 3 | **Builder visual não existe** | `ChatbotFluxosPage.tsx` é um placeholder. Não há como criar flows pela UI sem inserir JSON cru no banco. |
| 4 | **Sem RPCs de CRUD** | Não existem `list_chatbot_flows`, `get_chatbot_flow`, `upsert_chatbot_flow`, `set_flow_status` — funções que o frontend precisará para gerenciar flows. |
| 5 | **`@xyflow/react` não está instalado** | `package.json` não lista `@xyflow/react` nem `reactflow`. O builder visual não pode ser construído sem ele. |
| 6 | **Erro de compilação em produção** | Os logs mostram `makeAnObject already declared` — provavelmente um chunk duplicado no bundle. Isso bloqueia o carregamento da página de dashboard. |

**Resumo executivo:** O motor (Fase 1) está tecnicamente correto e pronto. O sistema não funciona porque nenhuma peça de integração (n8n) nem de criação de conteúdo (builder) foi construída.

---

## Pergunta-chave: Como enviar documento no WhatsApp e receber o PDF via flow personalizado?

**O que precisa acontecer, em ordem:**

1. **n8n alterado** (Fase 3): inserir o nó HTTP Request `bot-router` logo após o webhook do WhatsApp. Sem isso, nenhum flow personalizado é executado.
2. **Um flow criado e ativo** com este design:
   - Nó `trigger_keyword`: keywords `["documento", "pdf"]`, `match_type: "contains"`
   - Nó `send_document`: `url` apontando para o PDF no storage (URL pública), `filename`, `caption`
   - Aresta: trigger → send_document
3. **`bot_mode` = `flow`** ativado para o cliente no painel Meu Agente (já existe na UI).
4. **Flow em `status='active'`** na tabela `chatbot_flows` (via builder ou SQL direto).

Quando o usuário mandar "documento" no WhatsApp:
- n8n recebe o webhook → chama `bot-router`
- `resolve_bot_strategy` retorna `{mode:'flow', flow_id, definition}`
- Motor encontra o trigger, avança para `send_document`
- Retorna `{mode:'flow', actions:[{type:'send_document', url:..., filename:..., caption:...}]}`
- n8n recebe, vê `mode='flow'`, itera sobre as actions, faz `POST` para Meta API com o PDF
- Usuário recebe o documento

**Bloqueio atual:** etapas 1 e 2 não estão feitas. Com n8n intocado e sem flow ativo, **nunca vai funcionar** independente de qualquer outra configuração.

---

## Fase 2 — Builder Visual (Crítico, bloqueia tudo)

**Objetivo:** Permitir que o operador crie, edite e ative flows pela UI sem tocar no banco diretamente.

**Pré-requisito:** Fase 3 (wiring n8n) pode ser feita em paralelo ou antes — são independentes entre si. Porém, sem o builder, só é possível testar com JSON inserido manualmente.

### 2.1 RPCs de CRUD (Banco A)

Nenhuma das 4 funções abaixo existe atualmente. Precisam ser criadas como migration `158_chatbot_flows_rpc.sql`.

| RPC | Assinatura | Complexidade |
|---|---|---|
| `list_chatbot_flows` | `(p_client_id UUID) → SETOF chatbot_flows` | Baixa |
| `get_chatbot_flow` | `(p_flow_id UUID, p_client_id UUID) → chatbot_flows` | Baixa |
| `upsert_chatbot_flow` | `(p_id UUID, p_client_id UUID, p_org_id UUID, p_name TEXT, p_description TEXT, p_scope TEXT, p_channel_type TEXT, p_definition JSONB, p_default_timeout_hours INT) → UUID` | Média |
| `set_flow_status` | `(p_flow_id UUID, p_client_id UUID, p_status TEXT) → VOID` | Média |

O `set_flow_status` deve ser o único ponto de ativação — ele precisa verificar a constraint de unicidade (só 1 flow ativo por escopo/canal) antes de atualizar, arquivando qualquer flow ativo existente antes de ativar o novo. Se fizer via UPDATE simples, a constraint `uq_cf_active_general` / `uq_cf_active_channel` vai rejeitar a operação com violação de chave única.

**Implementação correta do `set_flow_status` para ativação:**
```sql
-- Dentro do SECURITY DEFINER:
-- 1. Buscar o flow atual e seu scope/channel_type
-- 2. Se p_status = 'active':
--    - Arquivar qualquer outro flow ativo do mesmo scope/channel_type para este client_id
--    - Então atualizar o flow alvo para 'active'
-- 3. Caso contrário: UPDATE simples
```

**Arquivos a criar:**
- `migrations/158_chatbot_flows_rpc.sql`

**Critério de done:** `SELECT list_chatbot_flows('<uuid>')` retorna lista vazia (nenhum flow) sem erro de permissão.

### 2.2 Instalar @xyflow/react

`@xyflow/react` não está no `package.json`. É a biblioteca mantida pelos criadores do React Flow (v12+, substituto do pacote `reactflow`).

```bash
npm install @xyflow/react@latest
```

Versão recomendada: `^12.x` (mais recente estável). O `FlowDefinition` em `types.ts` já é compatível com o formato de nós/arestas do React Flow — `id`, `type`, `position`, `data`, `source`, `target`, `sourceHandle`.

**Critério de done:** `npm run build` sem erros de módulo faltando.

### 2.3 Editor Visual — Canvas Drag-and-Drop

**Arquivo a criar:** `src/pages/public-dashboard/FlowBuilderPage.tsx` (ou substituir `ChatbotFluxosPage.tsx` por uma versão completa com roteamento `/flow/:flowId`).

**Estrutura recomendada:**
```
src/pages/public-dashboard/flow-builder/
  FlowBuilderPage.tsx          ← wrapper com rota /chatbot/flows/:flowId
  FlowCanvas.tsx               ← <ReactFlow> com nós customizados
  FlowNodeTypes/
    TriggerKeywordNode.tsx
    SendMessageNode.tsx
    SendButtonsNode.tsx
    QuestionNode.tsx
    ConditionNode.tsx
    SendDocumentNode.tsx
    SetVariableNode.tsx
    GoToFlowNode.tsx
  FlowPropertiesPanel.tsx      ← painel direito: formulário por tipo de nó
  FlowToolbar.tsx              ← barra superior: nome, status badge, botões salvar/ativar
```

**Comportamento do canvas:**
- Arrastar nós do painel lateral para o canvas
- Conectar nós com arestas (React Flow cuida do drag de handles)
- Clicar em um nó abre o painel de propriedades à direita
- Nós com múltiplas saídas (condition, send_buttons, question) precisam de handles customizados — um handle por `sourceHandle` possível (`yes`/`no`, `btn_0`/`btn_1`/`btn_2`, `answer`/`timeout`)
- Auto-save em debounce de 2s (chama `upsert_chatbot_flow`)

**Complexidade:** Alta (3–5 dias de desenvolvimento).

### 2.4 Listagem de Flows com Toggle de Status

**Substituir** o placeholder de `ChatbotFluxosPage.tsx` por uma página funcional:

| Elemento | Detalhe |
|---|---|
| Lista de cards | Nome, descrição, scope/canal, status badge (draft/active/archived), `updated_at` |
| Botão "Novo Flow" | Abre modal de criação (nome, descrição, scope, canal) → `upsert_chatbot_flow` → redireciona para `/chatbot/flows/:id` |
| Toggle status | Muda `draft ↔ active` via `set_flow_status`. Mostra aviso se já houver flow ativo para o mesmo scope/canal. |
| Botão "Editar" | Navega para o builder com o flow carregado |
| Botão "Arquivar" | `set_flow_status(id, 'archived')` com confirmação |

**Complexidade:** Média.

### 2.5 Validação Antes de Ativar

O botão "Ativar" (ou o `set_flow_status`) deve validar no frontend antes de chamar a RPC:

1. **Trigger obrigatório:** deve existir pelo menos um nó do tipo `trigger_keyword` com `keywords` não vazio.
2. **Grafo conectado:** todos os nós (exceto o trigger) devem ter pelo menos uma aresta de entrada. Nós sem conexão são "ilhas" — o motor nunca chegará neles.
3. **Campos obrigatórios por tipo:** `send_document` precisa de `url` e `filename`; `question` precisa de `save_response_to`; `condition` precisa de `operator`.
4. **Aviso de fluxo ativo:** se já existir um flow ativo no mesmo scope/canal, mostrar "Isso vai arquivar o flow atual. Confirmar?"

**Complexidade:** Média.

### 2.6 UX de Escopo e Canal

A constraint de banco já garante unicidade (1 flow ativo por escopo/canal). A UI precisa comunicar isso claramente:
- Ao criar: mostrar "Escopo: Geral (todos os canais)" vs "Específico por canal" + dropdown de canal
- Ao ativar: se conflito, mostrar qual flow será arquivado
- Na listagem: agrupar ou filtrar por canal

**Complexidade:** Baixa.

---

## Fase 3 — Wiring do n8n (Crítico, independente da Fase 2)

**Objetivo:** Fazer o n8n passar mensagens pelo `bot-router` antes de processá-las com IA.

**Esta é a fase mais urgente para testar o motor que já está pronto.** Pode ser feita com um flow criado via SQL direto, sem o builder.

### 3.1 O que mudar no n8n

**Um único ponto de mudança:** no workflow do WhatsApp (e depois nos de Instagram/Facebook), inserir após o nó de Webhook:

```
[Webhook Meta] 
    ↓
[HTTP Request: bot-router]   ← NOVO
    ↓
[IF: mode == "flow"]         ← NOVO
    ↓ true                      ↓ false
[Loop: actions]          [Fluxo IA existente — sem mudanças]
```

**Nó HTTP Request — configuração completa:**

| Campo | Valor |
|---|---|
| Method | POST |
| URL | `={{$env.SUPABASE_URL}}/functions/v1/bot-router` |
| Auth | Header — `Authorization: Bearer {{$env.SUPABASE_SERVICE_KEY}}` |
| Body | JSON (ver abaixo) |
| On Error | Continue (retornar `{mode:'padrao'}` como fallback) |

Body JSON (adaptar os campos ao mapeamento atual do webhook):
```json
{
  "event_type":      "={{ $json.event_type ?? 'message' }}",
  "channel":         "={{ $json.channel }}",
  "client_id":       "={{ $json.client_id }}",
  "organization_id": "={{ $json.organization_id }}",
  "contact": {
    "external_id": "={{ $json.contact.external_id }}",
    "name":        "={{ $json.contact.name ?? '' }}",
    "phone":       "={{ $json.contact.phone ?? null }}"
  },
  "message": {
    "id":      "={{ $json.message.id ?? '' }}",
    "text":    "={{ $json.message.text ?? '' }}",
    "type":    "={{ $json.message.type ?? 'text' }}",
    "payload": "={{ $json.message.payload ?? null }}"
  },
  "timestamp": "={{ new Date().toISOString() }}"
}
```

**Nó IF:**
```
Condition: {{ $json.mode }} equals "flow"
```

### 3.2 Branch `flow` — Loop de actions

```
[IF true] → [Code: prepare actions] → [SplitInBatches: 1] → [Switch: action.type]
                                                                 |send_text     → [HTTP Meta: text]
                                                                 |send_buttons  → [HTTP Meta: interactive buttons]
                                                                 |send_document → [HTTP Meta: document]
```

Nó Code "prepare actions":
```javascript
const actions = $input.first().json.actions ?? [];
return actions.map(a => ({ json: a }));
```

O endpoint Meta para `send_document` no WhatsApp:
```
POST https://graph.facebook.com/v19.0/{PHONE_NUMBER_ID}/messages
{
  "messaging_product": "whatsapp",
  "to": "{contact_phone}",
  "type": "document",
  "document": {
    "link":     "{action.url}",
    "caption":  "{action.caption}",
    "filename": "{action.filename}"
  }
}
```

### 3.3 Variáveis de ambiente necessárias no n8n

| Variável | Onde obter |
|---|---|
| `SUPABASE_URL` | Painel Supabase → Project Settings → API → Project URL |
| `SUPABASE_SERVICE_KEY` | Painel Supabase → Project Settings → API → `service_role` key (não a `anon`) |

**Atenção:** usar a `service_role` key, não a `anon`. O bot-router requer acesso como `service_role` para chamar as RPCs com `SECURITY DEFINER`.

### 3.4 Endpoint do bot-router

```
POST {SUPABASE_URL}/functions/v1/bot-router
```

A Edge Function já está deployada (erro 404 anterior foi resolvido — confirmar com `curl` ou GET health check).

Health check:
```bash
curl https://{seu-projeto}.supabase.co/functions/v1/bot-router
# Esperado: {"status":"ok"}
```

### 3.5 Estratégia de teste

1. Inserir um flow de teste diretamente no banco via SQL Editor do Supabase:
```sql
-- Ativar modo flow para o cliente de teste
UPDATE public.agent_configs
SET bot_mode = 'flow'
WHERE client_id = '<uuid-cliente-teste>';

-- Inserir flow simples: keyword "oi" → responde "Olá!"
INSERT INTO public.chatbot_flows (
  organization_id, client_id, name, scope, status, definition
) VALUES (
  '<uuid-org>',
  '<uuid-cliente-teste>',
  'Flow Teste',
  'general',
  'active',
  '{
    "nodes": [
      {"id":"n1","type":"trigger_keyword","position":{"x":0,"y":0},
       "data":{"keywords":["oi","olá"],"match_type":"contains","scope":"general"}},
      {"id":"n2","type":"send_message","position":{"x":0,"y":100},
       "data":{"text":"Olá! Sou um flow personalizado funcionando."}}
    ],
    "edges": [{"id":"e1","source":"n1","target":"n2"}]
  }'
);
```

2. Mandar "oi" pelo WhatsApp no número de teste
3. Verificar nos logs do n8n se o HTTP Request para `bot-router` foi chamado
4. Verificar se `contact_flow_state` tem uma linha com `status='completed'`
5. Verificar se o WhatsApp recebeu a mensagem de resposta

### 3.6 Estratégia de rollback

Como a mudança é puramente aditiva (insere nós antes do fluxo existente, sem alterar nada depois do IF false):
- Para reverter: desconectar o nó HTTP Request e ligar o Webhook diretamente ao fluxo de IA
- Não há mudança de banco envolvida
- Risco: baixo

---

## Fase 4 — Nós e Triggers Avançados

**Objetivo:** Expandir o vocabulário de automação disponível no builder.

**Dependência:** Fase 2 (builder) + Fase 3 (n8n) concluídas.

### 4.1 Nó Resposta IA (`ai_response`)

Permite que um ponto do flow personalizado use a IA do n8n/OpenAI para gerar uma resposta contextual, mas dentro da estrutura do flow.

**Implementação:** 
- Novo `NodeType`: `ai_response`
- O motor chama uma Edge Function separada (`get-ai-response`) ou invoca diretamente a RPC `get_agent_full_context` (migration 153 do CRM) + chamada OpenAI
- Alternativa mais simples: o motor retorna `{type:'ai_response'}` como uma action especial, e o n8n detecta esse tipo e executa o fluxo de IA normalmente para aquela mensagem

**Complexidade:** Alta.

### 4.2 Nó Handoff Humano (`handoff`)

Encerra o flow e transfere a conversa para um atendente humano.

**Implementação:**
- Novo `NodeType`: `handoff`
- `data`: `{ message?: string, team?: string }`
- Motor: envia `message` (se definida) e marca `status='completed'`, retorna `{type:'handoff', team}` como action
- n8n: ao receber action `handoff`, dispara o fluxo de notificação de humano existente

**Complexidade:** Média.

### 4.3 Triggers de Comentário / Story Reply

Atualmente `trigger_keyword` funciona para DMs (WhatsApp, Instagram DM, Facebook DM). Para comentários e stories:
- O `event_type` do webhook precisa ser `comment` ou `story_reply`
- O motor em `router.ts` já recebe `event_type` mas não usa diferenciação de trigger
- Será necessário adicionar `event_type` ao nó `trigger_keyword` ou criar tipos separados: `trigger_comment`, `trigger_story_reply`

**Complexidade:** Média (mudança no motor + UI do builder).

### 4.4 Timeouts Ativos (Cron)

Hoje, quando um estado `waiting` expira, o fluxo só continua quando o usuário manda uma nova mensagem. Para enviar mensagem de follow-up proativamente (ex: "Você ainda tem interesse?"):

1. Cron job no Supabase pg_cron: `CALL expire_flow_states()` a cada hora — já existe
2. Nova Edge Function `process-expired-flows`:
   - Busca todos `contact_flow_state` com `status='expired'` sem ter sido "processado"
   - Para cada um, pega a aresta `timeout` do nó que expirou
   - Executa o motor a partir daí
   - Retorna actions → precisa de mecanismo de envio proativo (sem n8n webhook)
3. O envio proativo requer chamada direta à Meta API ou trigger do n8n via webhook de saída

**Complexidade:** Alta. Requer infraestrutura de envio proativo.

---

## Fase 5 — Observabilidade

**Objetivo:** Dar visibilidade sobre como os flows estão performando.

**Dependência:** Fases 2 e 3 concluídas e com dados reais.

### 5.1 Logs de Execução por Contato

A tabela `contact_flow_state` já registra o estado final de cada execução. Para logs detalhados passo a passo:

**Nova tabela:** `flow_execution_logs`
```sql
CREATE TABLE IF NOT EXISTS public.flow_execution_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  client_id       UUID NOT NULL,
  state_id        UUID REFERENCES public.contact_flow_state(id),
  node_id         TEXT NOT NULL,
  node_type       TEXT NOT NULL,
  actions_sent    JSONB DEFAULT '[]',
  variables_snap  JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

O motor em `engine.ts` precisaria chamar um insert nesses logs a cada nó executado — custo de latência adicional; usar inserção assíncrona (sem await).

**Complexidade:** Média.

### 5.2 Métricas por Flow

**View ou RPC:**
```sql
-- Exemplo de query para métricas
SELECT
  flow_id,
  COUNT(*) FILTER (WHERE status = 'completed') as completions,
  COUNT(*) FILTER (WHERE status = 'expired')   as expirations,
  COUNT(*) FILTER (WHERE status = 'error')     as errors,
  DATE_TRUNC('day', created_at) as day
FROM contact_flow_state
GROUP BY flow_id, day
ORDER BY day DESC;
```

Exposta via RPC `get_flow_metrics(p_flow_id UUID, p_days INT)` e exibida com `recharts` (já instalado) no builder ou em uma aba de Analytics da página de flows.

**Complexidade:** Baixa.

### 5.3 Simulador de Flow no Builder

Painel de teste no builder: caixa de texto "Simular mensagem" → executa o motor localmente (sem Supabase) com o `definition` atual do canvas → mostra quais nós foram executados, quais actions seriam enviadas.

**Implementação:** reescrever as funções de `nodes.ts` e `engine.ts` em TypeScript puro (sem deps do Supabase) para rodar no browser.

**Complexidade:** Alta.

---

## Resumo de Dependências e Ordem de Execução

```
Fase 3 (n8n wiring) ──┐
                       ├──→ Smoke test manual (flow via SQL)
Fase 2.1 (RPCs CRUD) ─┘
        ↓
Fase 2.2 (instalar @xyflow/react)
        ↓
Fase 2.3 + 2.4 (canvas + listagem)
        ↓
Fase 2.5 (validação + ativar flow)
        ↓
Sistema 100% funcional end-to-end
        ↓
Fase 4 (nós avançados) — independente, pode ser incremental
        ↓
Fase 5 (observabilidade) — independente, pode ser incremental
```

---

## Critérios de Done por Fase

| Fase | Critério de Done |
|---|---|
| Fase 2 — Builder | Operador cria, edita e ativa um flow pela UI sem SQL. Flow de keyword → send_document funciona. |
| Fase 3 — n8n | Mandar "documento" no WhatsApp aciona o `bot-router`, executa o flow e entrega o PDF. `contact_flow_state` registra `status='completed'`. |
| Fase 4 — Nós avançados | `ai_response` e `handoff` disponíveis no builder e executados pelo motor. |
| Fase 5 — Observabilidade | Dashboard mostra # de execuções, expirados e erros por flow nos últimos 7 dias. |

---

## Bugs a Corrigir Antes da Fase 2

| Bug | Evidência | Correção |
|---|---|---|
| `makeAnObject already declared` | Log de console em produção | Provável chunk duplicado no Vite bundle — rodar `npm run build` e verificar se há `const` duplicado no bundle de `content.js`; pode ser conflito de plugin de extensão de browser injetando script |
| `DashboardGeralPage-CDVDuoB9.js 404` | Log de console em produção | Asset com hash desatualizado — fazer novo deploy do frontend (`npm run build && deploy`) |
| Edge Function 404 | Output do terminal na mensagem 2 | Resolvido com re-deploy. Confirmar com `curl GET /functions/v1/bot-router` |

---

## Estimativa de Esforço

| Fase | Esforço estimado | Bloqueia |
|---|---|---|
| Bug fixes + deploy | 1 hora | Tudo |
| Fase 3 — n8n wiring | 2–4 horas | Teste do motor |
| Fase 2.1 — RPCs CRUD (migration 158) | 2 horas | Builder |
| Fase 2.2 — instalar @xyflow/react | 15 min | Builder |
| Fase 2.3 — Canvas visual | 3–5 dias | Ativação de flows pela UI |
| Fase 2.4 — Listagem + CRUD | 1 dia | Gerenciamento de flows |
| Fase 2.5 — Validação | 4 horas | Ativação segura |
| Fase 4 — Nós avançados | 3–5 dias | — |
| Fase 5 — Observabilidade | 2–3 dias | — |

**Para ter o mínimo funcional (enviar documento via flow personalizado):** Fase 3 + inserir um flow via SQL + confirmar deploy = ~1 dia de trabalho.

**Para ter o sistema completo sem observabilidade:** ~2 semanas.
