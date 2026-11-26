# Chatbot Flow Builder — Design Técnico (Fase 1)

**Produto:** C8 Control  
**Data:** 2025  
**Status:** Aprovado para implementação  
**Stack travada:** PostgreSQL (Supabase), TypeScript (Deno Edge Functions), React Flow (frontend), n8n (dispatcher), Meta Cloud API (WhatsApp/Instagram/Facebook)

---

## Visão Geral

O Chatbot Flow Builder adiciona ao C8 Control a capacidade de criar fluxos conversacionais determinísticos configurados inteiramente no frontend — sem alterar o n8n. O modelo de execução é opt-in: por padrão todo cliente continua no modo `n8n` (fluxo humanizado com IA). Quando o operador ativa o modo `flow` para um cliente ou canal, o n8n passa a ser apenas um executor de mensagens — ele faz uma única chamada POST para a Edge Function `bot-router`, recebe uma lista de actions e as entrega via Meta API. O estado da conversa vive na tabela `contact_flow_state` no Banco A.

A resolução de qual fluxo executar segue precedência: **canal específico → geral → fallback n8n**. Isso permite que um cliente use fluxo determinístico no WhatsApp e mantenha o bot humanizado no Instagram sem nenhuma configuração extra além de um toggle.

O formato interno dos fluxos é React Flow–compatible: nós com `id`, `type`, `data`, `position` e arestas com `id`, `source`, `target`, `sourceHandle`. Essa escolha permite que o builder visual (Fase 2) carregue e salve o `definition JSONB` diretamente, sem conversão.

---

## Seção 1 — Schema JSON de um Fluxo

### 1.1 Estrutura raiz

O campo `definition` em `chatbot_flows` armazena um objeto JSON com exatamente duas chaves de nível superior:

```json
{
  "nodes": [ /* NodeObject[] */ ],
  "edges": [ /* EdgeObject[] */ ]
}
```

### 1.2 NodeObject

```json
{
  "id":       "string único dentro do fluxo (ex: 'node_1')",
  "type":     "tipo do nó (ver lista abaixo)",
  "position": { "x": 100, "y": 200 },
  "data":     { /* campos específicos do tipo */ }
}
```

O campo `position` é exigido apenas para compatibilidade com React Flow; o motor de execução o ignora.

### 1.3 Tipos de nó e campos de `data`

#### `trigger_keyword`
Ponto de entrada do fluxo. Disparado quando o texto da mensagem casa com uma keyword.

```json
{
  "keywords":   ["documento", "pdf", "recibo"],
  "match_type": "contains",
  "scope":      "general"
}
```

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `keywords` | `string[]` | sim | Uma ou mais palavras/frases |
| `match_type` | `exact \| contains \| starts_with \| regex` | sim | Estratégia de matching |
| `scope` | `general \| channel` | sim | Herdado do fluxo pai; aqui apenas documentado |

Não produz actions. Saída: única aresta sem `sourceHandle`.

#### `send_message`
Envia texto simples. Suporta variáveis.

```json
{
  "text": "Olá {{contact.name}}, tudo bem? 😊"
}
```

| Campo | Tipo | Obrigatório |
|---|---|---|
| `text` | `string` | sim |

Não espera resposta. Saída: única aresta sem `sourceHandle`.

#### `send_buttons`
Envia mensagem interativa com até 3 botões. Pode aguardar resposta.

```json
{
  "text":            "Como posso te ajudar?",
  "buttons": [
    { "id": "btn_0", "title": "Ver documento" },
    { "id": "btn_1", "title": "Falar com humano" },
    { "id": "btn_2", "title": "Cancelar" }
  ],
  "wait_for_reply":  true
}
```

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `text` | `string` | sim | Corpo da mensagem |
| `buttons` | `Array<{id,title}>` | sim | Máximo 3 itens; `id` é o `sourceHandle` da aresta de saída |
| `wait_for_reply` | `boolean` | sim | `true` = pausa o fluxo aguardando `button_reply` |

Quando `wait_for_reply=true`, o motor salva estado e retorna. Na retomada, o `payload` do `button_reply` é comparado com `btn_0`, `btn_1`, etc. para selecionar a aresta de saída. Saída: uma aresta por botão cujo `sourceHandle` = `btn_N`.

#### `question`
Envia uma pergunta em texto livre e sempre aguarda resposta.

```json
{
  "text":             "Qual é o seu e-mail?",
  "save_response_to": "email",
  "timeout_hours":    24
}
```

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `text` | `string` | sim | Pergunta enviada |
| `save_response_to` | `string` | sim | Nome da variável em `state.variables` onde a resposta é salva |
| `timeout_hours` | `integer` | não | TTL do estado de espera; padrão = 24h do fluxo |

Saídas: aresta principal (sem `sourceHandle`) quando a resposta chega; aresta com `sourceHandle="timeout"` quando o estado expira.

#### `condition`
Avalia uma variável e ramifica o fluxo.

```json
{
  "variable":  "{{var.email}}",
  "operator":  "contains",
  "value":     "@"
}
```

| Campo | Tipo | Obrigatório | Operadores válidos |
|---|---|---|---|
| `variable` | `string` | sim | Referência `{{var.X}}` ou `{{contact.X}}` |
| `operator` | `string` | sim | `eq \| not_eq \| contains \| starts_with \| regex \| gt \| lt \| is_empty \| is_not_empty` |
| `value` | `string` | sim (exceto `is_empty`/`is_not_empty`) | Valor comparado (sempre string; para `gt`/`lt` converte para número) |

Saídas: aresta com `sourceHandle="yes"` (condição verdadeira) e `sourceHandle="no"` (falsa).

#### `send_document`
Envia um arquivo via URL.

```json
{
  "url":      "https://storage.supabase.co/bucket/arquivo.pdf",
  "filename": "contrato.pdf",
  "caption":  "Segue o documento solicitado."
}
```

| Campo | Tipo | Obrigatório |
|---|---|---|
| `url` | `string` | sim |
| `filename` | `string` | sim |
| `caption` | `string` | não |

Não espera resposta. Saída: única aresta sem `sourceHandle`.

#### `set_variable`
Atribui um valor a uma variável de fluxo.

```json
{
  "variable": "origem",
  "value":    "whatsapp_fluxo_doc"
}
```

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `variable` | `string` | sim | Nome sem `{{var.}}` |
| `value` | `string` | sim | Literal ou expressão `{{contact.X}}` / `{{var.X}}` |

Não produz actions. Saída: única aresta sem `sourceHandle`.

#### `go_to_flow`
Abandona o fluxo atual e inicia outro fluxo por ID. Não compartilha `state.variables`.

```json
{
  "flow_id": "uuid-do-fluxo-destino"
}
```

| Campo | Tipo | Obrigatório |
|---|---|---|
| `flow_id` | `UUID` | sim |

O motor termina o fluxo atual (`status='completed'`), inicia novo fluxo a partir do nó `trigger_keyword` do destino com `input_message` vazia.

### 1.4 EdgeObject

```json
{
  "id":           "edge_1",
  "source":       "node_id_origem",
  "target":       "node_id_destino",
  "sourceHandle": "btn_0"
}
```

`sourceHandle` é opcional para arestas únicas (nós que têm apenas uma saída). É obrigatório quando o nó de origem tem múltiplas saídas:

| Tipo do nó | `sourceHandle` possíveis |
|---|---|
| `send_buttons` (wait) | `btn_0`, `btn_1`, `btn_2` |
| `condition` | `yes`, `no` |
| `question` | *(padrão, sem handle)*, `timeout` |
| demais | *(padrão, sem handle)* |

### 1.5 Referência de variáveis

O motor resolve expressões `{{...}}` antes de gerar qualquer action ou avaliar condições.

| Variável | Fonte | Disponível em |
|---|---|---|
| `{{contact.name}}` | `omni_contacts.display_name` | todos os nós |
| `{{contact.phone}}` | `omni_contacts.phone` | todos os nós |
| `{{contact.email}}` | `omni_contacts.email` (se existir) | todos os nós |
| `{{contact.external_id}}` | `omni_contacts.external_id` | todos os nós |
| `{{var.X}}` | `contact_flow_state.variables.X` | todos os nós após `set_variable` ou `question` |

Variável não encontrada é substituída por string vazia `""`. O motor não lança erro.

### 1.6 Exemplo completo — "keyword 'documento' → pergunta email → envia PDF"

```json
{
  "nodes": [
    {
      "id":       "n1",
      "type":     "trigger_keyword",
      "position": { "x": 100, "y": 100 },
      "data": {
        "keywords":   ["documento", "pdf", "recibo"],
        "match_type": "contains",
        "scope":      "general"
      }
    },
    {
      "id":       "n2",
      "type":     "send_message",
      "position": { "x": 100, "y": 250 },
      "data": {
        "text": "Olá {{contact.name}}! Vou te enviar o documento agora. Preciso do seu e-mail para registrar. 📧"
      }
    },
    {
      "id":       "n3",
      "type":     "question",
      "position": { "x": 100, "y": 400 },
      "data": {
        "text":             "Qual é o seu e-mail?",
        "save_response_to": "email",
        "timeout_hours":    24
      }
    },
    {
      "id":       "n4",
      "type":     "condition",
      "position": { "x": 100, "y": 550 },
      "data": {
        "variable": "{{var.email}}",
        "operator": "contains",
        "value":    "@"
      }
    },
    {
      "id":       "n5",
      "type":     "send_document",
      "position": { "x": 300, "y": 700 },
      "data": {
        "url":      "https://storage.example.com/docs/contrato.pdf",
        "filename": "contrato.pdf",
        "caption":  "Segue o documento solicitado, {{contact.name}}. Qualquer dúvida é só chamar!"
      }
    },
    {
      "id":       "n6",
      "type":     "send_message",
      "position": { "x": -100, "y": 700 },
      "data": {
        "text": "E-mail inválido. Por favor, informe um e-mail válido com @ (ex: nome@dominio.com)."
      }
    },
    {
      "id":       "n7",
      "type":     "go_to_flow",
      "position": { "x": 100, "y": 850 },
      "data": {
        "flow_id": "00000000-0000-0000-0000-000000000000"
      }
    },
    {
      "id":       "n8",
      "type":     "send_message",
      "position": { "x": 100, "y": 700 },
      "data": {
        "text": "Sua solicitação expirou. Digite 'documento' novamente quando quiser. 👋"
      }
    }
  ],
  "edges": [
    { "id": "e1", "source": "n1", "target": "n2" },
    { "id": "e2", "source": "n2", "target": "n3" },
    { "id": "e3", "source": "n3", "target": "n4" },
    { "id": "e4", "source": "n3", "target": "n8", "sourceHandle": "timeout" },
    { "id": "e5", "source": "n4", "target": "n5", "sourceHandle": "yes" },
    { "id": "e6", "source": "n4", "target": "n6", "sourceHandle": "no" },
    { "id": "e7", "source": "n5", "target": "n7" },
    { "id": "e8", "source": "n6", "target": "n3" }
  ]
}
```

Fluxo em palavras: a keyword dispara → `send_message` de boas-vindas → `question` aguarda e-mail → `condition` valida o `@` → se válido envia PDF e vai para outro fluxo; se inválido volta para a pergunta; se expirou envia mensagem de encerramento.

---

## Seção 2 — Modelo de Dados no Banco A

### 2a. Tabela `chatbot_flows` — Migration 156

```sql
-- ── Migration 156: Tabela chatbot_flows ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.chatbot_flows (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_id       UUID        NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  name            TEXT        NOT NULL,
  description     TEXT,

  -- Escopo: 'general' se aplica a todos os canais; 'channel' se aplica a canal específico
  scope           TEXT        NOT NULL DEFAULT 'general'
                  CHECK (scope IN ('general', 'channel')),

  -- Somente preenchido quando scope = 'channel'
  channel_type    TEXT
                  CHECK (channel_type IS NULL OR channel_type IN (
                    'whatsapp',
                    'instagram_dm', 'instagram_comment',
                    'facebook_dm',  'facebook_comment'
                  )),

  -- Definição React Flow-compatible (nós + arestas)
  definition      JSONB       NOT NULL DEFAULT '{"nodes":[],"edges":[]}',

  -- Versão interna para controle de concorrência otimista
  version         INTEGER     NOT NULL DEFAULT 1,

  -- Ciclo de vida
  status          TEXT        NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft', 'active', 'archived')),

  -- TTL padrão para estados de espera deste fluxo (em horas)
  default_timeout_hours INTEGER NOT NULL DEFAULT 24,

  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Garante que scope='general' não tem channel_type, e scope='channel' tem
  CONSTRAINT chk_scope_channel CHECK (
    (scope = 'general' AND channel_type IS NULL) OR
    (scope = 'channel' AND channel_type IS NOT NULL)
  )
);

-- Trigger updated_at (reutiliza função existente update_updated_at_column)
DROP TRIGGER IF EXISTS trg_chatbot_flows_updated_at ON public.chatbot_flows;
CREATE TRIGGER trg_chatbot_flows_updated_at
  BEFORE UPDATE ON public.chatbot_flows
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Índices
CREATE INDEX IF NOT EXISTS idx_cf_client_status
  ON public.chatbot_flows(client_id, status);

CREATE INDEX IF NOT EXISTS idx_cf_client_scope_channel
  ON public.chatbot_flows(client_id, scope, channel_type);

-- RLS
ALTER TABLE public.chatbot_flows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cf_auth" ON public.chatbot_flows;
CREATE POLICY "cf_auth" ON public.chatbot_flows
  FOR ALL TO authenticated
  USING  (organization_id = get_user_organization_id())
  WITH CHECK (organization_id = get_user_organization_id());

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chatbot_flows TO authenticated;
GRANT ALL ON public.chatbot_flows TO service_role;

INSERT INTO public.schema_migrations (version)
VALUES ('156_chatbot_flows')
ON CONFLICT (version) DO NOTHING;
```

**Invariantes:**
- `status = 'active'` + `scope = 'general'`: existe no máximo 1 por `client_id`. Aplicado via constraint parcial `UNIQUE (client_id) WHERE (scope='general' AND status='active')`.
- `status = 'active'` + `scope = 'channel'`: existe no máximo 1 por `(client_id, channel_type)`. Aplicado via constraint parcial `UNIQUE (client_id, channel_type) WHERE (scope='channel' AND status='active')`.
- Ambas as constraints são adicionadas na DDL completa da migration (omitidas acima para clareza, mas obrigatórias na implementação):

```sql
CREATE UNIQUE INDEX IF NOT EXISTS uq_cf_active_general
  ON public.chatbot_flows(client_id)
  WHERE (scope = 'general' AND status = 'active');

CREATE UNIQUE INDEX IF NOT EXISTS uq_cf_active_channel
  ON public.chatbot_flows(client_id, channel_type)
  WHERE (scope = 'channel' AND status = 'active');
```

### 2b. Campos de toggle em `agent_configs` — Migration 155

```sql
-- ── Migration 155: bot_mode toggle em agent_configs ──────────────────────────
ALTER TABLE public.agent_configs
  ADD COLUMN IF NOT EXISTS bot_mode TEXT NOT NULL DEFAULT 'n8n'
    CHECK (bot_mode IN ('n8n', 'flow')),
  ADD COLUMN IF NOT EXISTS bot_mode_per_channel JSONB NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.agent_configs.bot_mode IS
  'Modo padrão do bot para este cliente: n8n = fluxo humanizado IA, flow = motor de fluxos determinísticos';

COMMENT ON COLUMN public.agent_configs.bot_mode_per_channel IS
  'Sobrescreve bot_mode por canal. Ex: {"whatsapp":"flow","instagram_dm":"n8n"}. Canais ausentes herdam bot_mode.';

INSERT INTO public.schema_migrations (version)
VALUES ('155_bot_mode_toggle')
ON CONFLICT (version) DO NOTHING;
```

**Semântica de `bot_mode_per_channel`:**

O objeto é um mapa `channel_type → mode`. Apenas canais explicitamente listados são sobrescritos; os demais herdam `bot_mode`. Exemplos:

```json
// Cliente usa flow em tudo
{ "bot_mode": "flow", "bot_mode_per_channel": {} }

// Cliente usa flow só no WhatsApp, IA no resto
{ "bot_mode": "n8n", "bot_mode_per_channel": { "whatsapp": "flow" } }

// Canal específico desativado do flow mesmo com bot_mode='flow' global
{ "bot_mode": "flow", "bot_mode_per_channel": { "instagram_comment": "n8n" } }
```

A função `resolve_bot_strategy` (Seção 2d) implementa essa lógica de precedência: verifica `bot_mode_per_channel[channel]` primeiro; se ausente, usa `bot_mode`; default é `n8n`.

### 2c. Tabela `contact_flow_state` — Migration 157

```sql
-- ── Migration 157: contact_flow_state ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.contact_flow_state (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_id       UUID        NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  contact_id      UUID        NOT NULL REFERENCES public.omni_contacts(id) ON DELETE CASCADE,
  flow_id         UUID        NOT NULL REFERENCES public.chatbot_flows(id) ON DELETE CASCADE,
  current_node_id TEXT        NOT NULL,
  variables       JSONB       NOT NULL DEFAULT '{}',

  -- running = motor em execução (raro, mas possível em concorrência)
  -- waiting  = aguardando resposta do usuário
  -- completed = fluxo terminou normalmente
  -- expired   = TTL expirou enquanto waiting
  -- error     = MAX_HOPS atingido ou erro inesperado
  status          TEXT        NOT NULL DEFAULT 'running'
                  CHECK (status IN ('running', 'waiting', 'completed', 'expired', 'error')),

  channel         TEXT        NOT NULL
                  CHECK (channel IN (
                    'whatsapp',
                    'instagram_dm', 'instagram_comment',
                    'facebook_dm',  'facebook_comment'
                  )),

  -- Quando este estado de espera expira
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '24 hours'),

  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Trigger updated_at
DROP TRIGGER IF EXISTS trg_cfs_updated_at ON public.contact_flow_state;
CREATE TRIGGER trg_cfs_updated_at
  BEFORE UPDATE ON public.contact_flow_state
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Constraint: um contato só pode ter UM estado ativo (running ou waiting) por canal
-- Estados terminais (completed, expired, error) são arquivos históricos — sem restrição.
CREATE UNIQUE INDEX IF NOT EXISTS uq_cfs_active_state
  ON public.contact_flow_state(client_id, contact_id, channel)
  WHERE (status IN ('running', 'waiting'));

-- Índices
CREATE INDEX IF NOT EXISTS idx_cfs_client_contact_channel
  ON public.contact_flow_state(client_id, contact_id, channel);

CREATE INDEX IF NOT EXISTS idx_cfs_expires_at
  ON public.contact_flow_state(expires_at)
  WHERE (status = 'waiting');

-- RLS
ALTER TABLE public.contact_flow_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cfs_auth" ON public.contact_flow_state;
CREATE POLICY "cfs_auth" ON public.contact_flow_state
  FOR ALL TO authenticated
  USING  (organization_id = get_user_organization_id())
  WITH CHECK (organization_id = get_user_organization_id());

-- O motor acessa via service_role (Edge Function com SUPABASE_SERVICE_KEY)
-- Authenticated apenas lê para o painel de monitoramento
GRANT SELECT ON public.contact_flow_state TO authenticated;
GRANT ALL ON public.contact_flow_state TO service_role;

INSERT INTO public.schema_migrations (version)
VALUES ('157_contact_flow_state')
ON CONFLICT (version) DO NOTHING;
```

### 2d. RPCs necessárias

Todas devem seguir o padrão `SECURITY DEFINER SET search_path = public`, `LANGUAGE plpgsql`, com grants para `authenticated`, `anon` e `service_role` conforme uso.

---

#### `resolve_bot_strategy`

```
FUNCTION public.resolve_bot_strategy(
  p_client_id   UUID,
  p_channel     TEXT
) RETURNS JSONB
```

**Retorno:**
```json
{ "mode": "n8n" }
// ou
{ "mode": "flow", "flow_id": "uuid-ou-null" }
```

**Algoritmo:**
1. Lê `bot_mode` e `bot_mode_per_channel` de `agent_configs WHERE client_id = p_client_id`.
2. Determina o modo efetivo: `bot_mode_per_channel->>p_channel` se não nulo, senão `bot_mode`, senão `'n8n'`.
3. Se modo = `'n8n'`: retorna `{"mode":"n8n"}`.
4. Se modo = `'flow'`:
   a. Busca fluxo ativo canal-específico: `chatbot_flows WHERE client_id=p_client_id AND scope='channel' AND channel_type=p_channel AND status='active' LIMIT 1`.
   b. Se não encontrado, busca fluxo ativo geral: `chatbot_flows WHERE client_id=p_client_id AND scope='general' AND status='active' LIMIT 1`.
   c. Se não encontrado: retorna `{"mode":"n8n"}` (fallback — sem fluxo configurado).
   d. Se encontrado: retorna `{"mode":"flow","flow_id":"uuid"}`.

**Chamada:** `service_role` (Edge Function). Não exposta ao `authenticated` diretamente.

---

#### `get_active_flow_state`

```
FUNCTION public.get_active_flow_state(
  p_client_id  UUID,
  p_contact_id UUID,
  p_channel    TEXT
) RETURNS SETOF public.contact_flow_state
```

Retorna a linha de `contact_flow_state` com `status IN ('running','waiting')` para o triplo `(client_id, contact_id, channel)`, ou zero linhas se inexistente. Chamada pelo motor antes de iniciar um novo fluxo.

---

#### `upsert_flow_state`

```
FUNCTION public.upsert_flow_state(
  p_id              UUID,          -- se null, insere novo; se não null, atualiza
  p_organization_id UUID,
  p_client_id       UUID,
  p_contact_id      UUID,
  p_flow_id         UUID,
  p_current_node_id TEXT,
  p_variables       JSONB,
  p_status          TEXT,
  p_channel         TEXT,
  p_expires_at      TIMESTAMPTZ
) RETURNS UUID                    -- retorna o id do registro
```

Usa `INSERT ... ON CONFLICT (id) DO UPDATE`. Quando `p_id IS NULL`, insere e retorna o novo `id`. O motor chama esta função após cada transição de estado para persistir: qual nó está aguardando, quais variáveis foram coletadas, novo `expires_at`.

**Concorrência:** se dois eventos chegam simultaneamente para o mesmo `(client_id, contact_id, channel)` e tentam inserir, a `UNIQUE INDEX uq_cfs_active_state` previne duplicata. O segundo será rejeitado com `unique_violation`; o motor na Edge Function captura esse erro e relê o estado existente.

---

#### `expire_flow_states`

```
FUNCTION public.expire_flow_states() RETURNS INTEGER
```

Marca como `'expired'` todos os registros com `status='waiting'` e `expires_at < now()`. Retorna o número de registros expirados. Chamada pelo cron job do Supabase via `pg_cron` ou por endpoint administrativo.

```sql
-- Implementação de referência (não final):
UPDATE public.contact_flow_state
SET status = 'expired', updated_at = now()
WHERE status = 'waiting' AND expires_at < now();
```

---

## Seção 3 — Contrato bot-router

### 3.1 Request (n8n → bot-router)

`POST {SUPABASE_URL}/functions/v1/bot-router`

Headers:
```
Authorization: Bearer {SUPABASE_SERVICE_KEY}
Content-Type: application/json
```

Body:
```json
{
  "event_type":    "message | comment | story_reply",
  "channel":       "whatsapp | instagram_dm | instagram_comment | facebook_dm | facebook_comment",
  "client_id":     "uuid",
  "organization_id": "uuid",
  "contact": {
    "external_id": "string",
    "name":        "string",
    "phone":       "string | null"
  },
  "message": {
    "id":      "string",
    "text":    "string",
    "type":    "text | button_reply | interactive_reply",
    "payload": "string | null"
  },
  "timestamp": "2025-01-01T12:00:00Z"
}
```

**Validação de entrada no bot-router:**
- `client_id` e `organization_id`: obrigatórios, formato UUID v4. Falha → HTTP 400.
- `channel`: deve ser um dos 5 valores válidos. Falha → HTTP 400.
- `contact.external_id`: obrigatório. Falha → HTTP 400.
- `message.text`: pode ser vazio string `""` para eventos de botão (usar `message.payload` nesse caso).
- `timestamp`: ISO8601, ignorado se inválido (não fatal).

### 3.2 Response shapes

**Modo n8n:**
```json
HTTP 200
{ "mode": "n8n" }
```

**Modo flow:**
```json
HTTP 200
{
  "mode": "flow",
  "actions": [
    {
      "type": "send_text",
      "text": "Olá João!"
    },
    {
      "type": "send_buttons",
      "text": "Como posso ajudar?",
      "buttons": [
        { "id": "btn_0", "title": "Ver documento" },
        { "id": "btn_1", "title": "Falar com atendente" }
      ]
    },
    {
      "type": "send_document",
      "url":      "https://storage.example.com/arquivo.pdf",
      "caption":  "Segue o documento.",
      "filename": "arquivo.pdf"
    },
    {
      "type": "send_list",
      "text": "Escolha uma opção:",
      "button_label": "Ver opções",
      "sections": [
        {
          "title": "Serviços",
          "rows": [
            { "id": "row_0", "title": "Corte", "description": "R$ 30" }
          ]
        }
      ]
    }
  ]
}
```

**Erro interno:**
```json
HTTP 500
{ "mode": "n8n", "error": "internal_error", "message": "descrição interna" }
```

Em caso de erro, o router SEMPRE retorna `mode:'n8n'` no body para que o n8n continue o fluxo humanizado como fallback. O erro é logado internamente.

### 3.3 Algoritmo de resolução do router

```
1. Valida payload (campos obrigatórios + tipos). Se inválido → HTTP 400.

2. Chama `resolve_bot_strategy(client_id, channel)`.
   → Se {mode:"n8n"} → retorna {mode:"n8n"} imediatamente.

3. Se {mode:"flow", flow_id: uuid}:

   a. Resolve o contact_id:
      - Busca em omni_contacts por (client_id, external_id, channel).
      - Se não encontrado, insere via get_or_create_omni_conversation
        (já existente na migration 150) ou insert direto em omni_contacts.
      - Obtém contact_id.

   b. Chama get_active_flow_state(client_id, contact_id, channel).

   c. Se estado = waiting:
      - Verifica se message.type = 'button_reply':
          sourceHandle = message.payload (ex: "btn_0")
      - Verifica se estado expirou (expires_at < now()):
          marca status='expired', trata como nova mensagem (vai para passo d).
      - Se não expirou:
          Retoma o motor a partir do current_node_id com o sourceHandle resolvido.
          Vai para passo 4.

   d. Se estado = null ou expired:
      - Busca todos os nós trigger_keyword do fluxo flow_id (definition->nodes[type=trigger_keyword]).
      - Para cada trigger: testa matching contra message.text (case-insensitive).
      - Se nenhum trigger casou:
          - Busca fluxo geral ativo (se o fluxo atual era channel-specific).
          - Testa triggers do fluxo geral.
          - Se ainda sem match → retorna {mode:"n8n"}.
      - Se trigger casado:
          Cria novo contact_flow_state status='running'.
          Inicia motor a partir do nó após o trigger.
          Vai para passo 4.

4. Motor executa (Seção 4) → retorna lista de actions.

5. Se actions vazia e modo era flow:
   - Retorna {mode:"n8n"} (fluxo terminou sem ações — fallback silencioso).

6. Retorna {mode:"flow", actions:[...]}.
```

### 3.4 Wait for reply — ciclo de vida do estado

Quando o motor encontra um nó que requer resposta (`question` ou `send_buttons` com `wait_for_reply=true`):

1. Motor gera as actions pendentes (o texto/botões a enviar).
2. Chama `upsert_flow_state(... status='waiting', current_node_id=<nó_atual>, expires_at=now()+TTL)`.
3. Retorna as actions — o n8n as entrega ao usuário.
4. Na próxima mensagem do mesmo contato no mesmo canal, o router detecta `status='waiting'` no passo 3c e retoma exatamente do `current_node_id`, passando a resposta como `input_message`.

A janela de espera é determinada por `expires_at`. O TTL padrão é `default_timeout_hours` do fluxo (padrão 24h). Se o estado expirar antes da resposta, o router o marca como `'expired'` e trata a nova mensagem como gatilho fresco.

---

## Seção 4 — Motor de Fluxo

### 4.1 Pseudocódigo do loop de execução

```typescript
async function executeFlow(
  flowDefinition: FlowDefinition,
  startNodeId: string,
  state: FlowState,           // contact_flow_state atual
  inputMessage: IncomingMessage,
  sourceHandle?: string       // aresta de entrada quando retomando de wait
): Promise<Action[]> {

  const MAX_HOPS = 50;
  let hopCount = 0;
  const actions: Action[] = [];

  let currentNodeId = startNodeId;
  let currentHandle = sourceHandle;

  while (currentNodeId && hopCount < MAX_HOPS) {
    hopCount++;
    const node = findNode(flowDefinition.nodes, currentNodeId);
    if (!node) break; // nó não encontrado = fim silencioso

    const result = await executeNode(node, state, inputMessage, currentHandle);

    actions.push(...result.actions);

    if (result.wait) {
      // Nó de espera: persiste estado e retorna
      await upsertFlowState({
        ...state,
        current_node_id: node.id,
        status: 'waiting',
        variables: state.variables,
        expires_at: computeExpiry(flowDefinition.default_timeout_hours)
      });
      return actions;
    }

    if (result.done || !result.nextNodeId) {
      // Fluxo terminou normalmente
      await upsertFlowState({ ...state, status: 'completed' });
      return actions;
    }

    // Avança para o próximo nó
    currentNodeId = result.nextNodeId;
    currentHandle = undefined; // handle só relevante na retomada
  }

  if (hopCount >= MAX_HOPS) {
    // Loop guard ativado — não envia mais actions além das já coletadas
    await upsertFlowState({ ...state, status: 'error' });
    return []; // descarta actions parciais; n8n assume o fluxo humanizado
  }

  return actions;
}
```

### 4.2 Execução por tipo de nó

#### `trigger_keyword`

```typescript
// Matching realizado ANTES de iniciar o motor (no router, passo 3d)
// O motor nunca "executa" o trigger; começa no próximo nó após a aresta de saída.
// Algoritmo de matching:
function matchesKeyword(text: string, node: TriggerKeywordNode): boolean {
  const lower = text.toLowerCase();
  return node.data.keywords.some(kw => {
    const k = kw.toLowerCase();
    switch (node.data.match_type) {
      case 'exact':       return lower === k;
      case 'contains':    return lower.includes(k);
      case 'starts_with': return lower.startsWith(k);
      case 'regex':       return new RegExp(k, 'i').test(text);
    }
  });
}
```

Ao retomar de `go_to_flow`, o motor pula o nó trigger e começa pelo nó conectado via a única aresta de saída do trigger.

#### `send_message`

```typescript
result.actions.push({
  type: 'send_text',
  text: resolveVariables(node.data.text, state.variables, contact)
});
result.nextNodeId = getNextNodeId(edges, node.id);
result.wait = false;
```

Falha possível: template de variável mal formado. Comportamento: substituir pela string vazia, não lançar erro.

#### `send_buttons`

```typescript
const resolvedText = resolveVariables(node.data.text, state.variables, contact);
const resolvedButtons = node.data.buttons; // títulos não têm variáveis no design Fase 1

result.actions.push({
  type: 'send_buttons',
  text: resolvedText,
  buttons: resolvedButtons
});

if (node.data.wait_for_reply) {
  result.wait = true;
  // current_node_id = node.id; expires_at calculado pelo executeFlow
} else {
  // Sem wait: avança pela primeira aresta (btn_0)
  result.nextNodeId = getNextNodeId(edges, node.id, 'btn_0');
}
```

Na retomada, o router fornece `sourceHandle = message.payload` (que é `btn_0`, `btn_1`, etc.). O motor usa esse handle para encontrar a aresta correta:

```typescript
result.nextNodeId = getNextNodeId(edges, node.id, incomingSourceHandle);
```

Se `incomingSourceHandle` não corresponde a nenhuma aresta (usuário digitou texto em vez de clicar), o motor trata como `sourceHandle = 'btn_0'` (primeiro botão) para não travar o fluxo.

#### `question`

```typescript
// Primeira passagem: envia pergunta e aguarda
if (!isResuming) {
  result.actions.push({
    type: 'send_text',
    text: resolveVariables(node.data.text, state.variables, contact)
  });
  result.wait = true;
  return result;
}

// Retomada: salva resposta na variável
state.variables[node.data.save_response_to] = inputMessage.text;
result.nextNodeId = getNextNodeId(edges, node.id); // aresta padrão (sem handle)
```

O motor distingue "primeira passagem" de "retomada" verificando se `state.current_node_id === node.id` antes de iniciar o nó: se sim, é retomada.

Aresta `timeout`: só usada pelo router quando o estado expirou antes de chegar a resposta. Nesse caso o router não retoma normalmente — marca `expired` e trata a mensagem como nova. A aresta `timeout` é um caminho de design para o builder visual mostrar o que acontece no timeout, mas não é percorrida em runtime por mensagem; é percorrida quando o cron de expiração dispara e o próximo evento chega.

**Implementação alternativa para timeout ativo:** se o requisito futuramente for "enviar mensagem de timeout proativamente sem o usuário mandar nada", o cron `expire_flow_states` pode retornar uma lista de estados expirados, e uma Edge Function separada percorre a aresta `timeout` e entrega as actions. Isso é Fase 2.

#### `condition`

```typescript
const left  = resolveVariables(node.data.variable, state.variables, contact);
const right = node.data.value ?? '';
const matched = evaluate(left, node.data.operator, right);
result.nextNodeId = getNextNodeId(edges, node.id, matched ? 'yes' : 'no');
```

```typescript
function evaluate(left: string, op: string, right: string): boolean {
  switch (op) {
    case 'eq':         return left === right;
    case 'not_eq':     return left !== right;
    case 'contains':   return left.toLowerCase().includes(right.toLowerCase());
    case 'starts_with':return left.toLowerCase().startsWith(right.toLowerCase());
    case 'regex':      return new RegExp(right, 'i').test(left);
    case 'gt':         return parseFloat(left) > parseFloat(right);
    case 'lt':         return parseFloat(left) < parseFloat(right);
    case 'is_empty':   return left.trim() === '';
    case 'is_not_empty': return left.trim() !== '';
    default:           return false; // operador desconhecido = falso
  }
}
```

`parseFloat` retorna `NaN` se não for número; `NaN > x` é `false` — o motor vai para `no`. Não lança erro.

#### `send_document`

```typescript
result.actions.push({
  type: 'send_document',
  url:      node.data.url,
  caption:  resolveVariables(node.data.caption ?? '', state.variables, contact),
  filename: node.data.filename
});
result.nextNodeId = getNextNodeId(edges, node.id);
```

URL é salva no `definition` JSONB como valor absoluto. O gestor do fluxo é responsável por garantir que a URL é pública e acessível. O motor não valida a URL (não é seu papel).

#### `set_variable`

```typescript
const value = resolveVariables(node.data.value, state.variables, contact);
state.variables[node.data.variable] = value;
result.nextNodeId = getNextNodeId(edges, node.id);
```

Mutação direta em `state.variables` que é persistida ao final da execução (ou a cada `upsert_flow_state`).

#### `go_to_flow`

```typescript
// Marca fluxo atual como completed
await upsertFlowState({ ...state, status: 'completed' });

// Carrega o fluxo destino
const targetFlow = await fetchFlow(node.data.flow_id);
if (!targetFlow || targetFlow.status !== 'active') {
  // Fluxo destino não existe ou não está ativo — termina silenciosamente
  return result;
}

// Inicia novo fluxo com estado zerado (sem herdar variables)
const newState = await createFlowState({
  client_id: state.client_id,
  contact_id: state.contact_id,
  flow_id: targetFlow.id,
  channel: state.channel,
  variables: {}
});

// Recursão: executa o fluxo destino
const triggerNode = findTriggerNode(targetFlow.definition);
const firstNodeId = getNextNodeId(targetFlow.definition.edges, triggerNode.id);
const subActions = await executeFlow(targetFlow.definition, firstNodeId, newState, inputMessage);
result.actions.push(...subActions);
```

Profundidade máxima de `go_to_flow` encadeado: 5 níveis. Controlado por contador de profundidade passado recursivamente. Exceder o limite = termina silenciosamente (sem erro visível ao usuário).

### 4.3 Resolução de variáveis

```typescript
function resolveVariables(
  template: string,
  variables: Record<string, string>,
  contact: ContactData
): string {
  return template
    .replace(/\{\{contact\.name\}\}/gi,        contact.name ?? '')
    .replace(/\{\{contact\.phone\}\}/gi,       contact.phone ?? '')
    .replace(/\{\{contact\.email\}\}/gi,       contact.email ?? '')
    .replace(/\{\{contact\.external_id\}\}/gi, contact.external_id ?? '')
    .replace(/\{\{var\.([^}]+)\}\}/gi, (_, varName) => variables[varName] ?? '');
}
```

A substituição é simples: sem avaliação de expressões, sem laços, sem lógica condicional na template. Expressões complexas pertencem ao nó `condition`.

### 4.4 Função auxiliar `getNextNodeId`

```typescript
function getNextNodeId(
  edges: Edge[],
  sourceNodeId: string,
  sourceHandle?: string
): string | undefined {
  const matching = edges.filter(e =>
    e.source === sourceNodeId &&
    (sourceHandle ? e.sourceHandle === sourceHandle : !e.sourceHandle)
  );
  return matching[0]?.target;
}
```

Se múltiplas arestas casam (design inválido), usa a primeira. O builder visual deve impedir isso.

### 4.5 Tratamento de erros do motor

| Situação | Comportamento | Status final |
|---|---|---|
| Nó não encontrado | Para o loop; retorna actions coletadas até aqui | `completed` |
| `MAX_HOPS` atingido | Descarta todas as actions; fallback n8n | `error` |
| `go_to_flow` para fluxo inativo | Para silenciosamente | `completed` |
| `go_to_flow` excede profundidade 5 | Para silenciosamente | `completed` |
| Erro de BD em `upsert_flow_state` | Loga; retorna actions sem persistir estado | *(não salvo)* |
| Variável não encontrada | Substitui por `""` | *(sem impacto)* |
| `parseFloat` de não-número em `condition` | Avalia como `false` (vai para `no`) | *(sem impacto)* |

Todos os erros são logados no `console.error` da Edge Function (visível nos Supabase Edge Function logs). Nenhum erro interno é exposto no response ao n8n além de `{mode:"n8n"}`.

---

## Seção 5 — Wiring do n8n

### 5.1 O único nó que muda

No workflow n8n existente que processa mensagens do WhatsApp/Instagram/Facebook, inserir **imediatamente após o Webhook node** e **antes de qualquer lógica de IA**:

```
[Webhook Meta] → [HTTP Request: bot-router] → [IF: mode == "flow"] 
                                                      |yes → [Loop: execute actions]
                                                      |no  → [fluxo humanizado existente]
```

### 5.2 Nó "HTTP Request: bot-router"

| Campo | Valor |
|---|---|
| Method | POST |
| URL | `={{$env.SUPABASE_URL}}/functions/v1/bot-router` |
| Authentication | Header Auth |
| Header Name | `Authorization` |
| Header Value | `=Bearer {{$env.SUPABASE_SERVICE_KEY}}` |
| Content-Type | `application/json` |

Body (JSON):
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
    "id":      "={{ $json.message.id }}",
    "text":    "={{ $json.message.text ?? '' }}",
    "type":    "={{ $json.message.type ?? 'text' }}",
    "payload": "={{ $json.message.payload ?? null }}"
  },
  "timestamp": "={{ $json.timestamp ?? new Date().toISOString() }}"
}
```

**Tratamento de erro do HTTP Request:** configurar "On Error: Continue". Se o bot-router retornar HTTP 5xx ou timeout, o nó retorna `{mode:"n8n"}` via valor padrão no IF node.

### 5.3 Nó "IF: mode == flow"

```
Condition: {{ $json.mode }} === "flow"
```

Branch `true` → execução de actions  
Branch `false` → fluxo humanizado existente (zero alterações)

### 5.4 Branch "flow" — Loop de execução de actions

```
[IF: mode==flow] → [Code: prepare actions] → [SplitInBatches: batchSize=1] → [Switch: action.type]
                                                                                   |send_text     → [HTTP Request: Meta send_text]
                                                                                   |send_buttons  → [HTTP Request: Meta send_interactive_buttons]
                                                                                   |send_document → [HTTP Request: Meta send_document]
                                                                                   |send_list     → [HTTP Request: Meta send_interactive_list]
                                              [SplitInBatches: loop back] ←────────────────────────
```

Nó "Code: prepare actions":
```javascript
// Extrai o array de actions da resposta do bot-router
return $input.first().json.actions.map(action => ({ json: action }));
```

### 5.5 Mapeamento action → Meta Cloud API

Endpoint base: `POST https://graph.facebook.com/v19.0/{PHONE_NUMBER_ID}/messages`

#### `send_text`
```json
{
  "messaging_product": "whatsapp",
  "recipient_type": "individual",
  "to": "{{ contact_phone }}",
  "type": "text",
  "text": { "body": "{{ action.text }}" }
}
```

#### `send_buttons`
```json
{
  "messaging_product": "whatsapp",
  "recipient_type": "individual",
  "to": "{{ contact_phone }}",
  "type": "interactive",
  "interactive": {
    "type": "button",
    "body": { "text": "{{ action.text }}" },
    "action": {
      "buttons": [
        { "type": "reply", "reply": { "id": "btn_0", "title": "{{ action.buttons[0].title }}" } },
        { "type": "reply", "reply": { "id": "btn_1", "title": "{{ action.buttons[1].title }}" } }
      ]
    }
  }
}
```

O n8n itera sobre `action.buttons` para montar o array dinamicamente (usar nó Code).

#### `send_document`
```json
{
  "messaging_product": "whatsapp",
  "to": "{{ contact_phone }}",
  "type": "document",
  "document": {
    "link":     "{{ action.url }}",
    "caption":  "{{ action.caption }}",
    "filename": "{{ action.filename }}"
  }
}
```

#### `send_list`
```json
{
  "messaging_product": "whatsapp",
  "to": "{{ contact_phone }}",
  "type": "interactive",
  "interactive": {
    "type": "list",
    "body":   { "text": "{{ action.text }}" },
    "action": {
      "button": "{{ action.button_label }}",
      "sections": "{{ action.sections }}"
    }
  }
}
```

**Nota sobre Instagram/Facebook:** a estrutura da mensagem interativa difere da API do WhatsApp. Para comentários e DMs do Instagram, a Meta usa o Messenger API. O n8n deve verificar `state.channel` antes de fazer a chamada e usar o endpoint e formato correto. Na Fase 1 o foco é WhatsApp; os outros canais usam apenas `send_text`.

### 5.6 O que o n8n NÃO faz

- Não interpreta o `definition` JSONB.
- Não mantém estado de conversa.
- Não avalia condições ou keywords.
- Não conhece os tipos de nó.
- Apenas: chama o router, lê a lista de actions, entrega ao Meta.

---

## Seção 6 — Outline da Fase 1 de Implementação

Sequência ordenada para ter o motor rodando end-to-end com um fluxo inserido manualmente no banco.

### Passo 1 — Migration 155: toggle de modo em `agent_configs`

Arquivo: `migrations/155_bot_mode_toggle.sql`

- `ADD COLUMN IF NOT EXISTS bot_mode TEXT NOT NULL DEFAULT 'n8n' CHECK (bot_mode IN ('n8n','flow'))`
- `ADD COLUMN IF NOT EXISTS bot_mode_per_channel JSONB NOT NULL DEFAULT '{}'`
- INSERT em `schema_migrations`

Verificação: `SELECT bot_mode, bot_mode_per_channel FROM agent_configs LIMIT 1;` deve retornar `n8n` e `{}`.

### Passo 2 — Migration 156: tabela `chatbot_flows`

Arquivo: `migrations/156_chatbot_flows.sql`

- CREATE TABLE IF NOT EXISTS com todas as colunas, constraints e CHECK.
- Unique indexes parciais para `active` (evitar fluxos ativos duplicados).
- Trigger `updated_at`.
- Índices de busca.
- RLS + grants.
- INSERT em `schema_migrations`.

### Passo 3 — Migration 157: `contact_flow_state` + RPCs

Arquivo: `migrations/157_contact_flow_state.sql`

- CREATE TABLE IF NOT EXISTS com todas as colunas.
- Unique index parcial em `(client_id, contact_id, channel) WHERE status IN ('running','waiting')`.
- Trigger `updated_at`. Índices. RLS + grants.
- CREATE OR REPLACE FUNCTION `resolve_bot_strategy`.
- CREATE OR REPLACE FUNCTION `get_active_flow_state`.
- CREATE OR REPLACE FUNCTION `upsert_flow_state`.
- CREATE OR REPLACE FUNCTION `expire_flow_states`.
- INSERT em `schema_migrations`.

### Passo 4 — Edge Function `bot-router`

Arquivo: `supabase/functions/bot-router/index.ts`

Estrutura de arquivos:
```
supabase/functions/bot-router/
  index.ts          ← handler principal (valida payload, chama router)
  router.ts         ← algoritmo de resolução de estratégia (Seção 3.3)
  engine.ts         ← motor de execução (Seção 4.1)
  nodes.ts          ← execute_node por tipo (Seção 4.2)
  variables.ts      ← resolveVariables (Seção 4.3)
  types.ts          ← interfaces TypeScript (FlowDefinition, Node, Edge, Action, etc.)
```

Implementar em ordem: `types.ts` → `variables.ts` → `nodes.ts` → `engine.ts` → `router.ts` → `index.ts`.

Dependências: apenas `@supabase/supabase-js` (já disponível no Deno runtime do Supabase).

### Passo 5 — Fluxo de teste inserido no banco

Usando o JSON da Seção 1.6, inserir diretamente via Supabase Dashboard SQL Editor:

```sql
-- 1. Ativar bot_mode=flow para o cliente de teste
UPDATE agent_configs
SET bot_mode = 'flow'
WHERE client_id = '<uuid-cliente-teste>';

-- 2. Inserir fluxo de teste
INSERT INTO chatbot_flows (
  id, organization_id, client_id, name, scope, definition, status
) VALUES (
  gen_random_uuid(),
  '<uuid-org>',
  '<uuid-cliente-teste>',
  'Fluxo Documento - Teste',
  'general',
  '{ ... json da seção 1.6 ... }',
  'active'
);
```

### Passo 6 — Atualização do n8n

Nós a adicionar/alterar no workflow existente de WhatsApp:

1. **Inserir** nó "HTTP Request" logo após o Webhook (antes do nó que chama `get_agent_context_by_phone`), configurado conforme Seção 5.2.
2. **Inserir** nó "IF" após o HTTP Request, conforme Seção 5.3.
3. **Conectar** a saída `false` do IF ao primeiro nó do fluxo humanizado existente (sem alterar nada a seguir).
4. **Construir** a branch `true` com o loop de actions (Seção 5.4).
5. **Testar** com "Execute Workflow" no n8n antes de ativar.

O workflow n8n de Instagram e Facebook segue o mesmo padrão; criar branches separadas por `channel` se os endpoints Meta diferirem.

### Passo 7 — Smoke test manual

Sequência de validação end-to-end:

1. Enviar "documento" pelo WhatsApp para o número configurado no cliente de teste.
2. Verificar no Supabase Dashboard:
   - `contact_flow_state` tem uma linha com `status='waiting'` para o contato.
   - `variables` está vazio (ainda não respondeu a pergunta).
3. Responder com um e-mail válido (ex: `teste@email.com`).
4. Verificar:
   - `contact_flow_state` atualizado: `status='completed'`.
   - `variables` contém `{"email":"teste@email.com"}`.
   - WhatsApp recebeu o PDF (verificar log do n8n — deve ter chamada `send_document` para a Meta API).
5. Responder novamente com "documento" (novo fluxo):
   - Nova linha em `contact_flow_state`.
6. Aguardar 25h sem responder (ou atualizar `expires_at` manualmente para o passado):
   - Executar `SELECT expire_flow_states()`.
   - Linha deve estar `status='expired'`.
   - Enviar nova mensagem → deve disparar fluxo novamente.

---

## Apêndice — Decisões de design e raciocínio

| Decisão | Escolha | Raciocínio |
|---|---|---|
| Schema JSON | React Flow-compatible | Permite carregar/salvar o canvas diretamente sem camada de conversão na Fase 2 |
| Estado de conversa | Tabela PostgreSQL (`contact_flow_state`) | Consistente com o resto do Banco A; transações garantem sem race condition com unique index parcial |
| TTL de estado | `expires_at` por linha | Permite TTLs diferentes por fluxo sem cron complexo; cron diário limpa resíduos |
| MAX_HOPS = 50 | Constante no motor | Previne loops infinitos (`go_to_flow` para si mesmo, `condition` → `condition`) sem custo de detecção de ciclos |
| Fallback para `n8n` em erros | Sempre | Garante que o cliente nunca fica sem resposta; degradação graciosa |
| `go_to_flow` sem herança de variáveis | Isolamento total | Simplifica o modelo mental; se precisar de variáveis compartilhadas, usa `set_variable` antes do `go_to_flow` com convenção de nomenclatura |
| Motor 100% na Edge Function | TypeScript/Deno | Sem lógica de fluxo no n8n; n8n é apenas executor de actions — substituível |
| Validação de botões WhatsApp (máx 3) | Não validar no motor | Decisão do builder visual (Fase 2); motor é agnóstico ao limite de plataforma |
