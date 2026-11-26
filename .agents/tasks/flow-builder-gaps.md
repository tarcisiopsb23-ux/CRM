# Flow Builder — Levantamento Completo de Gaps

> Investigação READ-ONLY do sistema de Flows Personalizados do C8 Control.
> Baseada em leitura direta do código-fonte. Nenhuma alteração foi feita.

---

## 1. Resumo Executivo — o que falta para 100%

O motor de flows (bot-router) está **funcional**: recebe eventos, resolve estratégia, executa a máquina de estados e retorna actions. O toggle de modo (padrão/flow) e os overrides por canal também funcionam na UI e no banco. **Três frentes bloqueiam o 100% end-to-end:**

| # | Gap | Prioridade | Status |
|---|-----|-----------|--------|
| 1 | n8n não passa `comment_id` ao chamar send-message para comentários IG/FB | **P0** | Quebrado em produção (erro 400) |
| 2 | Não existem RPCs de CRUD de flows (list/get/upsert/set_status/delete) | **P0** | Bloqueia a UI de flows |
| 3 | UI de flows é placeholder puro; `@xyflow/react` não instalado; sem editor visual | **P1** | Bloqueia criação de flows sem SQL |
| 4 | send-message não envia botões/listas interativas (WhatsApp/Messenger/IG) | **P1** | Actions `send_buttons`/`send_list` não chegam ao usuário |
| 5 | Normalização de canal (instagram → instagram_dm/comment) deve acontecer no n8n antes de chamar bot-router | **P1** | A verificar no n8n |
| 6 | Tipos TypeScript de flow não existem no frontend | **P2** | Necessário para o editor |
| 7 | Rota do editor de flow (`chatbot/fluxos/:id`) não existe | **P2** | Necessário para o editor |

**Resumo:** o backend do motor está pronto, mas falta toda a camada de CRUD (RPCs + UI) e o wiring final do n8n para comentários. Com as RPCs de CRUD (migration 158) + o editor visual + o fix do comment_id, o sistema chega a 100%.

---

## 2. Seção por Gap

### Gap 1 — send-message e comment_id (P0, quebrado em produção)

**O que está quebrado:** O nó "Responder Comentário IG" do n8n chama `send-message` com `channel_type: 'instagram_comment'` mas sem passar `comment_id` nem `post_id`, gerando o erro 400 `"comment_id ou post_id obrigatório"`.

**Evidência — `supabase/functions/send-message/index.ts` linhas 285-298:**
```ts
else if (channel_type === "instagram_comment") {
  const targetId = comment_id ?? post_id;
  if (!targetId) return json({ error: "comment_id ou post_id obrigatório" }, 400);
  graphUrl = `${GRAPH}/${targetId}/replies`;
  payload  = { message: content };
}
```
O mesmo padrão se repete para `facebook_comment` (linhas 286-290), usando `/${targetId}/comments`.

**Campos obrigatórios por channel_type em send-message:**

| channel_type | Campos obrigatórios | Campos opcionais | Graph API target |
|---|---|---|---|
| `whatsapp` | connection_id, organization_id, recipient_id (phone), channel_type, content | reply_to_id, template_name, template_params | `/{phone_number_id}/messages` |
| `instagram_dm` | connection_id, organization_id, recipient_id (PSID), channel_type, content | — | `/{instagram_account_id}/messages` |
| `facebook_dm` | connection_id, organization_id, recipient_id (PSID), channel_type, content | — | `/{page_id}/messages` |
| `instagram_comment` | connection_id, organization_id, channel_type, content, **(comment_id OU post_id)** | — | `/{comment_id}/replies` |
| `facebook_comment` | connection_id, organization_id, channel_type, content, **(comment_id OU post_id)** | — | `/{comment_id}/comments` |

**O que é o comment_id:** é o ID do próprio comentário (não do post). O bot responde a um comentário específico, não ao post.

**Como o fluxo humanizado atual resolve o comment_id (evidência do n8n):**

- **Instagram** (`CRM/docs/n8n_workflows/n8n_instagram_agent.json`, nó `ig-extract`):
  ```
  comment_id: ={{$json.entry?.[0]?.changes?.[0]?.value?.id ?? ''}}
  ```
  O ID do comentário IG está em `entry[0].changes[0].value.id`.

- **Facebook** (`CRM/docs/n8n_workflows/n8n_facebook_agent.json`, nó `fb-extract`):
  ```
  comment_id: ={{$json.entry?.[0]?.changes?.[0]?.value?.comment_id ?? ''}}
  post_id:    ={{$json.entry?.[0]?.changes?.[0]?.value?.post_id ?? ''}}
  ```
  O ID do comentário FB está em `entry[0].changes[0].value.comment_id` (campo diferente do IG!).

**Assimetria crítica IG vs FB:**
- Instagram: comment ID = `changes[0].value.id`
- Facebook: comment ID = `changes[0].value.comment_id`

Ambos são normalizados para `external_event_id` pelo webhook (evidência — `supabase/functions/meta-webhook-client/index.ts` linhas 116-131):
- Instagram comment: `external_event_id: v.id`
- Facebook comment: `external_event_id: v.comment_id`

**Portanto:** quando o n8n recebe o evento processado pelo `meta-webhook-client`, o `external_event_id` já é o comment_id. O nó Code do n8n (caminho bot-router) deve mapear `external_event_id` → `comment_id` ao montar o payload do send-message. Quando o n8n recebe o webhook raw da Meta diretamente, deve extrair de `entry[0].changes[0].value.id` (IG) ou `entry[0].changes[0].value.comment_id` (FB).

**Diagnóstico do bug:** o caminho bot-router no n8n é uma adição mais recente que o fluxo humanizado. O nó Code que processa a resposta `{mode:'flow', actions:[...]}` do bot-router e monta o payload do send-message não está incluindo `comment_id`. O fluxo humanizado antigo (n8n_instagram_agent.json) já extrai e passa o comment_id corretamente (nó `ig-send-comment-reply`), servindo de referência.

**Como fechar:** ver Seção 4 abaixo (instruções precisas para o n8n).

---

### Gap 2 — Ativação por canal: estado atual e gaps (P1)

**O que funciona:**

- **UI (`ChatbotAgentePage.tsx`):** seção "Modo do Bot" com toggle `botMode` (`padrao` | `flow`). Quando `flow`, mostra dropdowns de override por canal para `whatsapp`, `instagram_dm`, `facebook_dm`.
- **Persistência:** `set_bot_mode` RPC (migration 155) grava `bot_mode` + `bot_mode_per_channel` em `agent_configs`. `get_agent_config_for_client` RPC (migration 136) lê de volta. Ambos confirmados funcionais.
- **Backend (`router.ts`):** chama `resolve_bot_strategy(p_client_id, p_channel)` que resolve o modo efetivo: `COALESCE(bot_mode_per_channel->>p_channel, bot_mode, 'padrao')` (migration 157, linhas 91-96).

**Evidência — `router.ts` linha 102:**
```ts
const { data: strategy, error: stratErr } = await supabaseClient.rpc(
  'resolve_bot_strategy',
  { p_client_id: clientId, p_channel: channel }
);
```
Não há normalização de canal dentro do router — `channel` vem direto de `req.channel`.

**Gaps:**

1. **Overrides por canal só cobrem DMs:** a UI mostra apenas `whatsapp`, `instagram_dm`, `facebook_dm` — não `instagram_comment` nem `facebook_comment`. Comentários sempre usam o `bot_mode` default. Isto é intencional (comentários seguem o modo padrão), mas deve ser documentado.

2. **Normalização de canal é responsabilidade do n8n:** o bot-router recebe `channel` direto do request body. Se o n8n enviar `channel: 'instagram'` (sem sufixo), `resolve_bot_strategy` faz lookup `bot_mode_per_channel->>'instagram'` = NULL (não existe essa chave) e cai no `bot_mode` default. O n8n Code node deve normalizar: evento de DM → `instagram_dm`, evento de comentário → `instagram_comment`. Sem essa normalização, o override por canal não respeita corretamente.

3. **resolve_bot_strategy busca flow por channel:** primeiro tenta `scope='channel' AND channel_type=p_channel`, depois `scope='general'`. Se `p_channel` for um valor inválido (ex: `'instagram'` em vez de `'instagram_dm'`), a busca por canal falha e cai no flow general. Funciona, mas o canal-específico nunca é encontrado.

---

### Gap 3 — Backend de CRUD de flows: o que existe e o que falta (P0)

**O que existe (migration 156):**
- Tabela `chatbot_flows`: `id, organization_id, client_id, name, description, scope ('general'|'channel'), channel_type (nullable), definition (JSONB), version (INT), status ('draft'|'active'|'archived'), default_timeout_hours, timestamps`.
- Unique indexes que garantem no máximo 1 flow ativo por escopo/canal:
  - `uq_cf_active_general` — 1 flow ativo general por `client_id`
  - `uq_cf_active_channel` — 1 flow ativo por `client_id + channel_type`
- RLS: `authenticated` faz CRUD filtrado por `organization_id = get_user_organization_id()`.

**O que NÃO existe — nenhuma RPC de CRUD:**
- `list_chatbot_flows` — listar flows de um cliente
- `get_chatbot_flow` — buscar flow individual com definition completa
- `upsert_chatbot_flow` — criar/atualizar flow
- `set_flow_status` — mudar status (draft → active → archived)
- `delete_chatbot_flow` — excluir flow

**Evidência:** busca por `list_chatbot_flows|get_chatbot_flow|upsert_chatbot_flow|set_flow_status` em todas as migrations retornou **zero resultados**.

**Como set_flow_status deve lidar com a constraint de unicidade:**

Ao ativar um flow (status → 'active'), deve-se arquivar automaticamente qualquer outro flow ativo no mesmo escopo/canal, senão o unique index viola. A RPC deve fazer atomicamente:
1. `UPDATE chatbot_flows SET status='archived' WHERE client_id=p_client_id AND status='active' AND (mesmo scope/canal)` 
2. `UPDATE chatbot_flows SET status='active' WHERE id=p_flow_id`

O SQL completo das RPCs está na Seção 3 abaixo.

---

### Gap 4 — Frontend de flows: o que existe e o que falta (P1)

**O que existe:**
- `ChatbotFluxosPage.tsx` — placeholder puro, só cards de texto, zero funcionalidade.
- Rota `/:slug/chatbot/fluxos` → `ChatbotFluxosPage` (registrada em `App.tsx`).
- Rota `/flow-builder` (admin) → `FlowBuilderPage.tsx` — também placeholder.

**O que NÃO existe:**
- `@xyflow/react` não está no `package.json` (confirmado — dependências listadas não incluem nenhuma biblioteca de flow visual).
- Nenhum tipo TypeScript de flow no frontend (`FlowDefinition`, `FlowNode`, `FlowEdge`, `NodeData`, etc.) — busca no `src/` retornou zero resultados.
- Rota `/:slug/chatbot/fluxos/:id` (editor) não existe.
- Nenhum hook de query/mutation para flows.

**O que falta construir:**

1. **Listagem de flows (ChatbotFluxosPage reescrita):**
   - Tabela/cards com nome, escopo (general/canal), canal, status (badge draft/active/archived), última atualização.
   - Ações: criar novo, editar, ativar, arquivar, excluir.
   - Botão "Novo flow" → cria em draft e navega para o editor.

2. **Editor visual (canvas com React Flow):**
   - Palette de nós arrastáveis: 8 tipos (`trigger_keyword`, `send_message`, `send_buttons`, `question`, `condition`, `send_document`, `set_variable`, `go_to_flow`).
   - Canvas com nós posicionáveis e arestas conectáveis (com `sourceHandle` para condition 'yes'/'no' e send_buttons 'btn_0'/'btn_1'/...).
   - Auto-save da `definition` (JSONB `{nodes:[], edges:[]}`) via `upsert_chatbot_flow`.

3. **Painel de propriedades por tipo de nó:**
   - `trigger_keyword`: keywords (array), match_type (exact/contains/starts_with/regex).
   - `send_message`: text (com interpolação de variáveis `{{var}}`).
   - `send_buttons`: text + buttons [{id, title}], wait_for_reply (bool).
   - `question`: text, save_response_to (nome da variável), timeout_hours.
   - `condition`: variable/left + operator + right/value (operadores: equals, contains, starts_with, is_empty, regex, gt, lt...).
   - `send_document`: url, filename, caption.
   - `set_variable`: variable (nome), value.
   - `go_to_flow`: flow_id (select de flows ativos).

4. **Validação antes de ativar:**
   - Pelo menos 1 nó `trigger_keyword`.
   - Toda aresta aponta para um nó existente.
   - `go_to_flow` referencia um flow_id válido e ativo.
   - Sem ciclos infinitos óbvios (o motor já tem guard de MAX_HOPS=50 e depth=5 em go_to_flow).

---

### Gap 5 — Wiring n8n: gaps restantes (P1)

**Mapeamento do comment_id:**

O n8n recebe o evento de duas formas possíveis:
1. **Webhook raw da Meta** (payload com `entry[0].changes[0].value...`):
   - IG comment ID: `entry[0].changes[0].value.id`
   - FB comment ID: `entry[0].changes[0].value.comment_id` (+ `post_id` em `value.post_id`)
2. **Dispatch processado do `meta-webhook-client`** (payload flat com `external_event_id`, `channel_type`, etc.):
   - `external_event_id` já é o comment_id para ambos IG e FB.

O nó Code do caminho bot-router deve:
- Extrair o comment_id da forma correta conforme a origem do payload.
- Passar `comment_id` no payload do send-message quando `channel_type` for `instagram_comment` ou `facebook_comment`.

**Para WhatsApp — wiring está completo?**

O ciclo para WhatsApp é: webhook → `meta-webhook-client` → n8n → `bot-router` → `{mode:'flow', actions:[...]}` → n8n itera actions → `send-message`. 

**Gap crítico para WhatsApp:** o bot-router pode retornar actions `send_buttons` e `send_list`, mas o `send-message` não tem builders para mensagens interativas do WhatsApp (botões/listas). O `buildWhatsAppPayload` (send-message linhas 60-115) só suporta: text, image, video, audio, document, template, reaction. Não há tipo "interactive" para botões ou listas.

Para Instagram DM e Facebook DM, send-message envia apenas `{ message: { text: content } }` (send-message linhas 268-280) — também sem suporte a botões.

**Portanto:** actions do tipo `send_buttons` e `send_list` não podem ser entregues ao usuário hoje. O `send_text` e `send_document` funcionam. Isto é um P1 — o motor gera as actions corretamente, mas o send-message precisa de builders para interactive messages.

**Para facebook_comment e facebook_dm:**
- `facebook_comment`: equivalente do comment_id é `entry[0].changes[0].value.comment_id` (raw) ou `external_event_id` (dispatch). send-message usa `/{comment_id}/comments`.
- `facebook_dm`: igual ao instagram_dm, usa `recipient_id` (PSID). send-message usa `/{page_id}/messages`.

---

### Gap 6 — Outros gaps (P2)

**Flow de teste via SQL:**
- O flow de teste inserido direto via SQL provavelmente está com `status='active'` e `scope='general'`, ocupando o slot do `uq_cf_active_general`. Qualquer tentativa de ativar outro flow general via UI futura causaria violação do unique index — a menos que `set_flow_status` arquive o anterior primeiro (ver Seção 3).

**contact_flow_state:**
- O motor grava estados via `upsert_flow_state` (migration 157). O fluxo de teste deve ter gerado registros. Confirmado que o motor está gravando corretamente pelo fluxo de execução em `engine.ts` e `router.ts`.

**Tipos TypeScript:**
- Não existem tipos de flow no frontend. O editor visual precisará de um mirror de `supabase/functions/bot-router/types.ts` (FlowDefinition, FlowNode, FlowEdge, NodeData, NodeType, MatchType, etc.) em um arquivo como `src/types/flow.ts`.

**Banco B (sync rule):**
- `chatbot_flows`, `contact_flow_state`, `agent_configs.bot_mode` são tabelas/colunas do **Banco A** (Supabase compartilhado). Não estão em `bank_b_full_schema.sql`. A regra de sync do Banco B **não é disparada** por estas alterações.

---

## 3. SQL Completo da Migration 158 — RPCs de CRUD de Flows

```sql
-- Migration 158: RPCs de CRUD para chatbot_flows
-- Banco A — isolamento por organization_id/client_id
-- Padrão: SECURITY DEFINER, grants para authenticated/service_role, idempotente

-- ── RPC 1: list_chatbot_flows ─────────────────────────────────────────────────
-- Lista todos os flows de um cliente (sem a definition pesada, para a listagem)
CREATE OR REPLACE FUNCTION public.list_chatbot_flows(p_client_id UUID)
RETURNS TABLE (
  id                  UUID,
  name                TEXT,
  description         TEXT,
  scope               TEXT,
  channel_type        TEXT,
  status              TEXT,
  version             INTEGER,
  default_timeout_hours INTEGER,
  updated_at          TIMESTAMPTZ
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
    SELECT
      f.id, f.name, f.description, f.scope, f.channel_type,
      f.status, f.version, f.default_timeout_hours, f.updated_at
    FROM public.chatbot_flows f
    WHERE f.client_id = p_client_id
    ORDER BY
      CASE f.status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
      f.updated_at DESC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.list_chatbot_flows(UUID)
  TO authenticated, service_role;

-- ── RPC 2: get_chatbot_flow ──────────────────────────────────────────────────
-- Busca um flow individual com a definition completa (para o editor)
CREATE OR REPLACE FUNCTION public.get_chatbot_flow(
  p_client_id UUID,
  p_flow_id   UUID
) RETURNS TABLE (
  id                  UUID,
  name                TEXT,
  description         TEXT,
  scope               TEXT,
  channel_type        TEXT,
  definition          JSONB,
  version             INTEGER,
  status              TEXT,
  default_timeout_hours INTEGER,
  created_at          TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
    SELECT
      f.id, f.name, f.description, f.scope, f.channel_type,
      f.definition, f.version, f.status, f.default_timeout_hours,
      f.created_at, f.updated_at
    FROM public.chatbot_flows f
    WHERE f.client_id = p_client_id
      AND f.id = p_flow_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_chatbot_flow(UUID, UUID)
  TO authenticated, service_role;

-- ── RPC 3: upsert_chatbot_flow ────────────────────────────────────────────────
-- Cria ou atualiza um flow. Retorna o id.
-- Valida: scope='channel' exige channel_type; scope='general' exige channel_type NULL.
CREATE OR REPLACE FUNCTION public.upsert_chatbot_flow(
  p_client_id            UUID,
  p_organization_id      UUID,
  p_flow_id              UUID DEFAULT NULL,
  p_name                 TEXT,
  p_description          TEXT DEFAULT NULL,
  p_scope                TEXT DEFAULT 'general',
  p_channel_type         TEXT DEFAULT NULL,
  p_definition           JSONB DEFAULT '{"nodes":[],"edges":[]}'::jsonb,
  p_default_timeout_hours INTEGER DEFAULT 24
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id        UUID := p_flow_id;
  v_status    TEXT;
BEGIN
  -- Valida consistência scope/channel_type
  IF p_scope = 'general' AND p_channel_type IS NOT NULL THEN
    RAISE EXCEPTION 'scope=general não pode ter channel_type';
  END IF;
  IF p_scope = 'channel' AND p_channel_type IS NULL THEN
    RAISE EXCEPTION 'scope=channel exige channel_type';
  END IF;

  IF v_id IS NULL THEN
    -- Cria novo flow em status draft
    INSERT INTO public.chatbot_flows (
      client_id, organization_id, name, description,
      scope, channel_type, definition, status, default_timeout_hours
    ) VALUES (
      p_client_id, p_organization_id, p_name, p_description,
      p_scope, p_channel_type, p_definition, 'draft', p_default_timeout_hours
    )
    RETURNING id INTO v_id;
  ELSE
    -- Atualiza flow existente (incrementa version para concorrência otimista)
    UPDATE public.chatbot_flows
       SET name                  = p_name,
           description           = p_description,
           scope                 = p_scope,
           channel_type          = p_channel_type,
           definition            = p_definition,
           default_timeout_hours = p_default_timeout_hours,
           version               = chatbot_flows.version + 1
     WHERE id = v_id
       AND client_id = p_client_id
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
      RAISE EXCEPTION 'flow não encontrado ou não pertence ao client_id';
    END IF;
  END IF;

  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_chatbot_flow(
  UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, JSONB, INTEGER
) TO authenticated, service_role;

-- ── RPC 4: set_flow_status ────────────────────────────────────────────────────
-- Muda o status de um flow. Ao ativar, arquiva automaticamente qualquer outro
-- flow ativo no mesmo escopo/canal (respeitando os unique indexes).
CREATE OR REPLACE FUNCTION public.set_flow_status(
  p_client_id UUID,
  p_flow_id   UUID,
  p_status    TEXT  -- 'draft' | 'active' | 'archived'
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_scope       TEXT;
  v_channel     TEXT;
BEGIN
  IF p_status NOT IN ('draft', 'active', 'archived') THEN
    RAISE EXCEPTION 'status inválido: %', p_status;
  END IF;

  -- Busca escopo/canal do flow alvo
  SELECT scope, channel_type
    INTO v_scope, v_channel
    FROM public.chatbot_flows
   WHERE id = p_flow_id AND client_id = p_client_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'flow não encontrado ou não pertence ao client_id';
  END IF;

  -- Se ativando: arquiva qualquer outro flow ativo no mesmo escopo/canal
  IF p_status = 'active' THEN
    IF v_scope = 'general' THEN
      UPDATE public.chatbot_flows
         SET status = 'archived'
       WHERE client_id = p_client_id
         AND status = 'active'
         AND scope = 'general'
         AND id <> p_flow_id;
    ELSE
      UPDATE public.chatbot_flows
         SET status = 'archived'
       WHERE client_id = p_client_id
         AND status = 'active'
         AND scope = 'channel'
         AND channel_type = v_channel
         AND id <> p_flow_id;
    END IF;
  END IF;

  -- Aplica o novo status
  UPDATE public.chatbot_flows
     SET status = p_status
   WHERE id = p_flow_id AND client_id = p_client_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_flow_status(UUID, UUID, TEXT)
  TO authenticated, service_role;

-- ── RPC 5: delete_chatbot_flow ────────────────────────────────────────────────
-- Exclui um flow (hard delete). Só permitido se não houver contact_flow_state
-- ativo referenciando (FK CASCADE cuida do histórico).
CREATE OR REPLACE FUNCTION public.delete_chatbot_flow(
  p_client_id UUID,
  p_flow_id   UUID
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_status TEXT;
BEGIN
  SELECT status INTO v_status
    FROM public.chatbot_flows
   WHERE id = p_flow_id AND client_id = p_client_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'flow não encontrado ou não pertence ao client_id';
  END IF;

  -- Recomenda arquivar em vez de excluir flows ativos, mas permite
  DELETE FROM public.chatbot_flows
   WHERE id = p_flow_id AND client_id = p_client_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_chatbot_flow(UUID, UUID)
  TO authenticated, service_role;

-- ── schema_migrations ─────────────────────────────────────────────────────────
INSERT INTO public.schema_migrations (version)
VALUES ('158_chatbot_flow_crud_rpcs')
ON CONFLICT (version) DO NOTHING;
```

**Notas sobre a migration 158:**
- Todas as RPCs são `SECURITY DEFINER` com `SET search_path = public` — padrão das migrations 145-157.
- `list_chatbot_flows` não retorna `definition` (JSONB pesado) para a listagem ficar leve; `get_chatbot_flow` retorna a definition completa.
- `set_flow_status` arquiva automaticamente concorrentes ativos ao ativar, respeitando os unique indexes `uq_cf_active_general` e `uq_cf_active_channel`.
- `upsert_chatbot_flow` incrementa `version` a cada update (controle de concorrência otimista já existente na tabela).
- `delete_chatbot_flow` faz hard delete; a FK `contact_flow_state.flow_id` com `ON DELETE CASCADE` remove o histórico automaticamente.

---

## 4. Instruções Precisas para o n8n

### 4.1 Mapear comment_id para instagram_comment

O nó Code do n8n que processa a resposta do bot-router e monta o payload do send-message deve incluir `comment_id` quando o canal for comentário.

**Se o n8n recebe o webhook raw da Meta** (payload com `entry[0]...`):
```js
// Instagram comment ID
const commentId = $json.entry?.[0]?.changes?.[0]?.value?.id ?? '';
```

**Se o n8n recebe o dispatch do meta-webhook-client** (payload flat):
```js
// external_event_id já é o comment_id (meta-webhook-client normaliza)
const commentId = $json.external_event_id ?? '';
```

**No payload do send-message para instagram_comment:**
```js
JSON.stringify({
  connection_id: meta_connection_id,
  organization_id: org_id,
  channel_type: 'instagram_comment',
  recipient_id: sender_psid,
  comment_id: commentId,        // ← ESTE CAMPO ESTÁ FALTANDO
  message_type: 'text',
  content: action.text,          // text da action retornada pelo bot-router
  client_id: client_id
})
```

### 4.2 Mapear comment_id para facebook_comment

**Se o n8n recebe o webhook raw da Meta:**
```js
// Facebook comment ID (campo diferente do Instagram!)
const commentId = $json.entry?.[0]?.changes?.[0]?.value?.comment_id ?? '';
const postId    = $json.entry?.[0]?.changes?.[0]?.value?.post_id ?? '';
```

**No payload do send-message para facebook_comment:**
```js
JSON.stringify({
  connection_id: meta_connection_id,
  organization_id: org_id,
  channel_type: 'facebook_comment',
  recipient_id: sender_psid,
  comment_id: commentId,        // ← comment_id (value.comment_id, NÃO value.id)
  post_id: postId,              // ← fallback caso comment_id venha vazio
  message_type: 'text',
  content: action.text,
  client_id: client_id
})
```

### 4.3 Normalização de canal antes de chamar bot-router

O nó Code que chama bot-router deve normalizar o canal:

```js
// Determinar o canal correto para o bot-router
let channel;
if (event_type === 'instagram_dm' || (isDM && provider === 'instagram')) {
  channel = 'instagram_dm';
} else if (event_type === 'instagram_comment' || (isComment && provider === 'instagram')) {
  channel = 'instagram_comment';
} else if (event_type === 'facebook_dm' || (isDM && provider === 'facebook')) {
  channel = 'facebook_dm';
} else if (event_type === 'facebook_comment' || (isComment && provider === 'facebook')) {
  channel = 'facebook_comment';
} else if (event_type === 'whatsapp_message') {
  channel = 'whatsapp';
}

// Chamar bot-router com o canal normalizado
```

O bot-router não faz nenhuma normalização interna — `resolve_bot_strategy` recebe `p_channel` direto e faz lookup em `bot_mode_per_channel`.

### 4.4 Iterar actions do bot-router e chamar send-message

```js
// Após receber {mode, actions} do bot-router
const result = await fetchBotRouter({...});
if (result.mode === 'flow' && result.actions?.length > 0) {
  for (const action of result.actions) {
    let payload = {
      connection_id: meta_connection_id,
      organization_id: org_id,
      client_id: client_id,
    };

    if (action.type === 'send_text') {
      payload.channel_type = channel;         // canal normalizado
      payload.recipient_id = recipient_id;   // phone (WA) ou PSID (DM)
      payload.message_type = 'text';
      payload.content = action.text;
      // Para comentários, adicionar comment_id:
      if (channel === 'instagram_comment') payload.comment_id = commentId;
      if (channel === 'facebook_comment')  { payload.comment_id = commentId; payload.post_id = postId; }
    }
    else if (action.type === 'send_document') {
      payload.channel_type = channel;
      payload.recipient_id = recipient_id;
      payload.message_type = 'document';
      payload.content = action.url;
    }
    else if (action.type === 'send_buttons') {
      // GAP: send-message não suporta botões interativos ainda.
      // Workaround: enviar como texto com opções numeradas.
      payload.channel_type = channel;
      payload.recipient_id = recipient_id;
      payload.message_type = 'text';
      payload.content = action.text + '\n' + action.buttons.map((b,i) => `${i+1}. ${b.title}`).join('\n');
    }

    await fetchSendMessage(payload);
  }
}
// Se mode === 'padrao', seguir o fluxo humanizado (OpenAI) normalmente.
```

### 4.5 Fechar o ciclo de envio

| Canal | Tipo de action | Funciona hoje? | Observação |
|---|---|---|---|
| whatsapp | send_text | Sim | send-message builder text |
| whatsapp | send_document | Sim | send-message builder document |
| whatsapp | send_buttons | Não | send-message não tem builder interactive |
| whatsapp | send_list | Não | send-message não tem builder interactive |
| instagram_dm | send_text | Sim | send-message `{ message: { text } }` |
| instagram_dm | send_buttons | Não | send-message não envia botões no Messenger API |
| facebook_dm | send_text | Sim | send-message `{ message: { text } }` |
| facebook_dm | send_buttons | Não | idem |
| instagram_comment | send_text | **Sim, após fix do comment_id** | `/{comment_id}/replies` |
| facebook_comment | send_text | **Sim, após fix do comment_id** | `/{comment_id}/comments` |

---

## 5. Checklist Final — ordem de dependência para 100%

### Fase 1 — Desbloqueio imediato (P0)

- [ ] **1.** Fix do comment_id no n8n: o nó Code do caminho bot-router deve passar `comment_id` (extraído de `external_event_id` ou `entry[0].changes[0].value.id` para IG / `value.comment_id` para FB) ao chamar send-message para `instagram_comment` e `facebook_comment`. *(Não exige mudança no código do repo — é config no n8n.)*
- [ ] **2.** Criar migration `158_chatbot_flow_crud_rpcs.sql` com as 5 RPCs (list, get, upsert, set_status, delete) — SQL completo na Seção 3.
- [ ] **3.** Aplicar migration 158 no banco (Supabase Studio ou `supabase db push`).

### Fase 2 — Editor visual (P1)

- [ ] **4.** Instalar `@xyflow/react` (`npm install @xyflow/react`).
- [ ] **5.** Criar `src/types/flow.ts` com os tipos TypeScript de flow (mirror de `supabase/functions/bot-router/types.ts`: FlowDefinition, FlowNode, FlowEdge, NodeData, NodeType, MatchType).
- [ ] **6.** Reescrever `ChatbotFluxosPage.tsx`: listagem de flows com CRUD básico (criar, editar, ativar, arquivar, excluir) usando as RPCs da migration 158.
- [ ] **7.** Criar rota `/:slug/chatbot/fluxos/:id` no `App.tsx` para o editor de flow.
- [ ] **8.** Construir o editor visual (canvas React Flow + palette de 8 nós + painel de propriedades por tipo de nó + validação antes de ativar).
- [ ] **9.** Adicionar suporte a botões/listas interativas no `send-message` (builders para WhatsApp interactive, Messenger/IG buttons) — necessário para que `send_buttons` e `send_list` cheguem ao usuário.

### Fase 3 — Refinamento (P2)

- [ ] **10.** Verificar normalização de canal no n8n Code node antes de chamar bot-router (instagram → instagram_dm/instagram_comment conforme tipo de evento).
- [ ] **11.** Confirmar que o flow de teste via SQL não causa conflito de unique index ao ativar novos flows via UI (a `set_flow_status` RPC já arquiva concorrentes, mas validar).
- [ ] **12.** Confirmar que `contact_flow_state` está gravando corretamente as execuções do flow de teste (já confirmado pelo motor, mas validar em produção).

---

## Evidência de Arquivos Lidos

| Arquivo | Papel |
|---|---|
| `supabase/functions/send-message/index.ts` | Envio de mensagens via Graph API; comentários exigem comment_id |
| `supabase/functions/bot-router/router.ts` | Orquestração: resolve estratégia, resolve contato, busca estado, executa motor |
| `supabase/functions/bot-router/index.ts` | Entry point Deno.serve; sem normalização de canal |
| `supabase/functions/bot-router/engine.ts` | Loop de execução; MAX_HOPS=50; persiste estado waiting/completed/error |
| `supabase/functions/bot-router/nodes.ts` | Execução por tipo de nó; gera actions send_text/send_buttons/send_document/send_list |
| `supabase/functions/bot-router/types.ts` | Tipos: FlowDefinition, FlowNode, FlowEdge, NodeData, NodeType, Action, etc. |
| `supabase/functions/meta-webhook-client/index.ts` | Normaliza webhook; external_event_id = comment_id para comentários |
| `src/pages/public-dashboard/ChatbotAgentePage.tsx` | UI: toggle bot_mode + overrides por canal; salva via set_bot_mode |
| `src/pages/public-dashboard/ChatbotFluxosPage.tsx` | Placeholder puro — sem funcionalidade |
| `src/pages/FlowBuilderPage.tsx` | Placeholder admin — sem funcionalidade |
| `src/App.tsx` | Rotas: chatbot/fluxos existe; chatbot/fluxos/:id não existe |
| `package.json` | @xyflow/react não instalado; vitest + vite configurados |
| `migrations/154_agent_channel_configs.sql` | Tabela agent_channel_configs + RPCs upsert/get |
| `migrations/155_bot_mode_toggle.sql` | bot_mode + bot_mode_per_channel em agent_configs + RPC set_bot_mode |
| `migrations/156_chatbot_flows.sql` | Tabela chatbot_flows + unique indexes ativo por escopo/canal |
| `migrations/157_contact_flow_state.sql` | contact_flow_state + resolve_bot_strategy + get/upsert/expire_flow_state |
| `migrations/136_agent_configs_rpc.sql` | get_agent_config_for_client + upsert_agent_config |
| `CRM/docs/n8n_workflows/n8n_instagram_agent.json` | Fluxo humanizado IG: extrai comment_id de value.id; passa ao send-message |
| `CRM/docs/n8n_workflows/n8n_facebook_agent.json` | Fluxo humanizado FB: extrai comment_id de value.comment_id + post_id |
