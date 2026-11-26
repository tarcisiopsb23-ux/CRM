# Flow Builder Channel Integration — Findings Report

**Objetivo:** Suporte a "flow personalizado por canal com keyword trigger, fallback para IA padrão se nenhuma keyword bater."

---

## Sumário Executivo

A funcionalidade está **70% pronta** na infra. O `bot-router` já faz exatamente o que o usuário quer: sempre checa keywords do `trigger_keyword` e retorna `{mode:'padrao'}` se nenhuma bater. O problema é que o **`resolve_bot_strategy` precisa de `bot_mode='flow'` globalmente** para sequer olhar para flows — se um canal estiver com `bot_mode='padrao'`, o router descarta tudo antes de checar keywords. A solução mínima requer:

1. **Nova coluna** `custom_flow_enabled BOOLEAN DEFAULT false` em `agent_channel_configs` (e `agency_channel_configs`)
2. **Alterar `resolve_bot_strategy`** para consultar essa coluna por-canal, independente do `bot_mode` global em `agent_configs`
3. **Alterar `get_bot_channel_context`** para retornar `custom_flow_enabled` no bloco `meta`
4. **n8n**: após "Buscar Contexto do Bot", inserir nó que chama `bot-router` **apenas se** `custom_flow_enabled=true`; se `mode='padrao'` (keyword não bateu), segue fluxo IA normal
5. **UI**: adicionar toggle "Ativar Flow Personalizado neste canal" na aba do canal em `ChatbotAgentePage.tsx`

Nenhuma mudança no motor de fluxo (`engine.ts`, `nodes.ts`) é necessária — ele já funciona corretamente.

---

## Questão 1: Campos existentes nas tabelas

### `agent_channel_configs` (migration 154)
Colunas existentes: `id`, `client_id`, `organization_id`, `channel_type`, `is_enabled`, `agent_name`, `agent_role`, `agent_description`, `tone`, `formality`, `use_emojis`, `response_length`, `objective`, `instructions`, `behavior_use_knowledge`, `behavior_collect_data`, `behavior_create_opportunity`, `behavior_handoff`, `handoff_keywords`, `handoff_after_mins`, `respond_outside_hours`, `outside_hours_message`, `created_at`, `updated_at`.

**Não existe** nenhum campo `bot_mode`, `custom_flow_enabled` ou similar. Esta tabela é puramente de configuração de identidade/personalidade do agente por canal.

### `agency_channel_configs` (migration 166)
Espelho da anterior para contas da agência (vinculada a `meta_connection_id`). Mesmas colunas, sem `bot_mode` ou `custom_flow_enabled`.

### `agent_configs` (migration 155 — `155_bot_mode_toggle.sql`)
**É aqui que `bot_mode` vive**, como campo **global**:
- `bot_mode TEXT NOT NULL DEFAULT 'padrao'` — CHECK `('padrao', 'flow')`
- `bot_mode_per_channel JSONB NOT NULL DEFAULT '{}'` — ex: `{"whatsapp":"flow","instagram_dm":"padrao"}`

Este é um override por canal mas ainda ligado ao objeto `agent_configs` **global** do cliente, não à tabela `agent_channel_configs`.

### `chatbot_flows` (migration 156)
Campos: `id`, `organization_id`, `client_id`, `name`, `description`, `scope` (`'general'/'channel'`), `channel_type`, `definition` (JSONB), `version`, `status` (`'draft'/'active'/'archived'`), `default_timeout_hours`.

Índice único garante **máximo 1 flow ativo geral** por `client_id` e **máximo 1 flow ativo por canal** por `(client_id, channel_type)`.

**Não existe** campo de keywords no nível da tabela — keywords ficam **dentro** do `definition` JSONB como nós `trigger_keyword` com `{keywords: string[], match_type: 'exact'|'contains'|'starts_with'|'regex'}`.

### `resolve_bot_strategy` (migration 157)
Assinatura: `resolve_bot_strategy(p_client_id UUID, p_channel TEXT) RETURNS JSONB`

Lógica atual:
1. Lê `bot_mode` e `bot_mode_per_channel` de `public.agent_configs WHERE client_id = p_client_id`
2. Resolve `v_effective_mode := COALESCE(bot_mode_per_channel ->> p_channel, bot_mode, 'padrao')`
3. Se `v_effective_mode = 'padrao'` → retorna `{mode:'padrao'}` **imediatamente** (sem checar flows)
4. Se `'flow'`: busca flow ativo canal-específico primeiro, depois geral
5. Se não encontra flow ativo → `{mode:'padrao'}`
6. Se encontra: `{mode:'flow', flow_id: ..., definition: ...}`

**Conclusão crítica**: Se `bot_mode_per_channel` não tem override para o canal e `bot_mode = 'padrao'`, o router nunca chega a checar flows. O usuário precisa setar `bot_mode='flow'` globalmente (ou por canal) para que o flow personalizado entre na jogada. Isso contradiz o requisito de "flow padrão sempre funciona, flow personalizado é ativado apenas se keyword bater".

---

## Questão 2: Bot-Router Edge Function

**Arquivo:** `c:\automacoes\C8 Control\supabase\functions\bot-router\router.ts`

### O que `resolve_bot_strategy` retorna

```
{mode:'padrao'}                                     // bot_mode = padrao ou sem flow ativo
{mode:'flow', flow_id: UUID, definition: JSONB}    // flow ativo encontrado
```

### Fluxo do router (router.ts)

```
1. Validação campos obrigatórios
2. resolve_bot_strategy → se mode='padrao', retorna {mode:'padrao'} IMEDIATAMENTE
3. upsert_omni_contact_identity
4. get_active_flow_state → estado running/waiting existente?
5a. Estado waiting válido → retomada com handle
5b. Sem estado → filtra nós trigger_keyword do definition, checa matchKeyword()
    Se NENHUM trigger bater → retorna {mode:'padrao'}
    Se algum bater → cria estado, executa motor
6. executeFlowWithHandle → retorna {mode:'flow', actions}
```

### O que já funciona corretamente

A lógica de keyword matching (`matchKeyword()`) e o fallback para `{mode:'padrao'}` quando nenhuma keyword bate já estão implementados em **5b**. O motor (`engine.ts`, `nodes.ts`) está completo e correto.

### O que precisa mudar

O gargalo está no **passo 2**: se `resolve_bot_strategy` retorna `{mode:'padrao'}`, o router sai antes de checar keywords. Para o novo comportamento, precisamos que o router seja chamado **condicionalmente** no n8n (apenas quando `custom_flow_enabled=true` no canal), e que `resolve_bot_strategy` retorne o flow quando o canal tiver um flow ativo — independente do `bot_mode` global.

**Opção A (mínima — recomendada):** Adicionar `custom_flow_enabled` em `agent_channel_configs`. Alterar `resolve_bot_strategy` para: se `custom_flow_enabled=true` para aquele canal, busca flow ativo e retorna mesmo que `bot_mode='padrao'`. O n8n chama o bot-router somente se `custom_flow_enabled=true`. Se `mode='padrao'` (nenhuma keyword bateu), cai para IA padrão.

**Opção B (alternativa):** Usar `bot_mode_per_channel` já existente. Setar `{instagram_dm: 'flow'}` quando o usuário ativar flow personalizado no canal. Funciona, mas mistura dois conceitos (modo de operação vs ativação de flow por canal) e o UX atual do `bot_mode_per_channel` já aparece na UI como dropdown separado.

**Decisão: Opção A** — mais limpa, semântica separada, não quebra UI existente.

---

## Questão 3: UI — Canais e Modo do Bot

### UI existente (`ChatbotAgentePage.tsx`)

**Localização:** `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotAgentePage.tsx`

O componente já tem:
- **Card "Modo do Bot"** com Select global (`botMode: 'padrao'|'flow'`)
- Quando `botMode='flow'`, exibe substituições por canal com Select por canal (linha ~912–920)
- Ambos leem/escrevem via `get_agent_config_for_client` / `set_bot_mode` em `agent_configs`

**O que NÃO existe:** Toggle de "Flow Personalizado ativo para este canal" dentro da aba de configuração de cada canal (componente `ChannelTab`).

### O que a UI precisa

Dentro de cada aba de canal (componente `ChannelTab`, dentro de `ChatbotAgentePage.tsx`), adicionar um toggle/switch:

> **"Ativar Flow Personalizado neste canal"** (`custom_flow_enabled: boolean`)

Quando ativado, exibir informação contextual: "O bot usará keyword triggers do flow ativo para este canal. Se nenhuma keyword bater, usa IA padrão."

Este toggle precisa ser salvo em `agent_channel_configs.custom_flow_enabled` (nova coluna) via `upsert_agent_channel_config` (que precisará de um novo parâmetro `p_custom_flow_enabled`).

---

## Questão 4: `get_bot_channel_context` (migration 167)

**Assinatura:** `get_bot_channel_context(p_connection_id UUID, p_channel TEXT) RETURNS JSONB`

### O que retorna atualmente

Para lado cliente:
```json
{
  "side": "client",
  "system_prompt": "...",
  "system_message": "...",
  "behaviors": {"use_knowledge", "collect_data", "create_opportunity", "handoff"},
  "handoff": {"enabled", "keywords", "after_mins", "outside_hours_msg"},
  "tools_context": {"faqs", "services", "policies"},
  "meta": {
    "client_id", "organization_id", "channel", "bot_active", "connection_id"
  }
}
```

**O que falta:** O bloco `meta` não inclui `custom_flow_enabled`. O n8n usa este RPC como "Buscar Contexto do Bot" e decide o fluxo baseado no que retorna.

### O que precisa mudar

Adicionar `custom_flow_enabled` ao bloco `meta` lendo da coluna `agent_channel_configs.custom_flow_enabled` (ou `agency_channel_configs.custom_flow_enabled`).

---

## Questão 5: Minimum Change List

### 5a. DB — `agent_channel_configs` precisa de nova coluna

**Arquivo novo:** `migrations/172_custom_flow_per_channel.sql`

```sql
-- agent_channel_configs (clientes)
ALTER TABLE public.agent_channel_configs
  ADD COLUMN IF NOT EXISTS custom_flow_enabled BOOLEAN NOT NULL DEFAULT false;

-- agency_channel_configs (agência)
ALTER TABLE public.agency_channel_configs
  ADD COLUMN IF NOT EXISTS custom_flow_enabled BOOLEAN NOT NULL DEFAULT false;
```

O `bot_mode_per_channel` em `agent_configs` **pode continuar existindo** para clientes que usam o flow como modo primário (sem fallback IA). O novo `custom_flow_enabled` per-canal em `agent_channel_configs` serve especificamente para o caso de uso "tenta flow se keyword bater, senão usa IA".

### 5b. RPCs que precisam mudar

#### `resolve_bot_strategy` — alterar lógica de decisão

Adicionar branch: se `agent_channel_configs.custom_flow_enabled = true` para o canal solicitado, busca flow ativo (canal-específico → geral) e retorna `{mode:'flow', flow_id, definition}`, **independente** do `bot_mode` global. Manter lógica existente como fallback.

Nova lógica (pseudo-SQL):
```sql
-- 1. Checa custom_flow_enabled per-canal (nova lógica)
SELECT custom_flow_enabled INTO v_custom_flow
FROM public.agent_channel_configs
WHERE client_id = p_client_id AND channel_type = p_channel;

IF v_custom_flow = true THEN
  -- busca flow ativo canal-específico → geral (lógica existente)
  -- retorna {mode:'flow', flow_id, definition} se encontrar
  -- retorna {mode:'padrao'} se não encontrar flow ativo
END IF;

-- 2. Lógica existente de bot_mode (não alterada)
...
```

#### `get_bot_channel_context` — adicionar `custom_flow_enabled` no retorno

No bloco `meta` de ambos os lados (cliente e agência), adicionar:
```json
"custom_flow_enabled": v_client_chan.custom_flow_enabled
```

Lê de `agent_channel_configs.custom_flow_enabled` (cliente) ou `agency_channel_configs.custom_flow_enabled` (agência).

#### `upsert_agent_channel_config` — novo parâmetro

Adicionar `p_custom_flow_enabled BOOLEAN DEFAULT false` e incluir no INSERT/UPDATE.

#### `upsert_agency_channel_config` — novo parâmetro

Idem.

#### `get_agent_channel_configs` — incluir no retorno

Adicionar `'custom_flow_enabled', custom_flow_enabled` ao `jsonb_build_object`.

#### `get_agency_channel_configs` — incluir no retorno

Idem.

**Observação:** Migration individual necessária para bancos já provisionados. `bank_b_full_schema.sql` **não** precisa mudar pois `agent_channel_configs` é Banco A (não está no schema do Banco B).

### 5c. Edge Function `bot-router` — mudança mínima (zero)

O `bot-router` **não precisa mudar**. Ele já:
- Checa keywords dos nós `trigger_keyword` antes de executar
- Retorna `{mode:'padrao'}` se nenhuma keyword bater
- Retorna `{mode:'flow', actions}` se bater e executar

A decisão de **chamar ou não o bot-router** fica no n8n, condicionada em `custom_flow_enabled`.

### 5d. n8n — mudanças nos workflows

Aplica-se ao **Instagram Agent** (novo — `Instagram Agent.json`), ao `n8n_instagram_agent.json` (legado), e ao `n8n_whatsapp_agent.json`.

#### Situação atual nos workflows

**Instagram Agent.json (novo):** Já tem estrutura semi-pronta:
- Nó `Buscar Contexto do Bot IGDM` → chama `get_bot_channel_context` → `Bot Ativo? IGDM` → `Buscar Perfil Meta IGDM` → ... → `Parsear Info IGDM` → `Agente_IG_DM` (AI Agent)
- Nó `Buscar Configurações Flow IGDM` existe e chama o `bot-router`, mas está **desconectado** (conexões `Flow Padrão? IGDM` têm branches vazias)
- `Flow Padrão? IGDM` checa `$json.mode === 'flow'` mas não está conectado a nenhum nó de saída

**n8n_whatsapp_agent.json e n8n_instagram_agent.json (legados):** Não têm nenhuma chamada ao `bot-router`. Usam `get_agent_context_by_phone` / `get_agent_context_by_instagram_id` (RPCs antigas) e seguem diretamente para OpenAI.

#### Mudanças necessárias (por workflow)

**Instagram Agent.json (novo — IGDM path):**

1. Após `Bot Ativo? IGDM` (branch true), antes de `Buscar Perfil Meta IGDM`, inserir nó:
   - **`If: Custom Flow Ativo? IGDM`**: condição `$json.meta.custom_flow_enabled === true`
   - Branch true (custom flow ativo): segue para `Buscar Configurações Flow IGDM` (bot-router) → `Flow Padrão? IGDM`
   - Branch false (sem custom flow): segue direto para `Buscar Perfil Meta IGDM` → fluxo IA normal

2. Conectar `Flow Padrão? IGDM`:
   - Branch true (`mode='flow'`): novo nó `Executar Ações Flow IGDM` que processa `$json.actions` e envia respostas
   - Branch false (`mode='padrao'`, nenhuma keyword bateu): segue para `Buscar Perfil Meta IGDM` → fluxo IA normal

3. Corrigir o `jsonBody` de `Buscar Configurações Flow IGDM` — atualmente usa `channel_type}_comment` (errado para DM). Deve ser `instagram_dm`.

**n8n_whatsapp_agent.json (legado):**

Padrão similar: após `wa-if-bot-active` (branch true), antes de `wa-get-history`:
1. Nó `If: Custom Flow Ativo? WA`: condição em `$json.custom_flow_enabled` (do get_bot_channel_context) ou `$('wa-get-context').first().json.custom_flow_enabled`
2. Branch true: chamar bot-router → `If mode=flow` → executar ações OU cair para IA
3. Branch false: segue para `wa-get-history` como hoje

**n8n_instagram_agent.json (legado):** Mesmo padrão, após `ig-if-bot-active`.

**Observação crítica:** Os workflows legados (`n8n_whatsapp_agent.json`, `n8n_instagram_agent.json`) usam RPCs antigas (`get_agent_context_by_phone`, `get_agent_context_by_instagram_id`) que **não retornam** `custom_flow_enabled`. Esses nós precisam ser substituídos por chamadas a `get_bot_channel_context` (migration 167), que já retorna o contexto completo incluindo (após a alteração) `custom_flow_enabled`.

O novo **Instagram Agent.json** já usa `get_bot_channel_context` no path IGDM — apenas precisa que o `meta` inclua `custom_flow_enabled` e que os nós sejam conectados corretamente.

### 5e. UI — `ChatbotAgentePage.tsx`

**Arquivo:** `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotAgentePage.tsx`

Adicionar ao tipo `ChannelConfig` (interface local):
```typescript
custom_flow_enabled: boolean;  // novo campo
```

Dentro do componente `ChannelTab` (renderizado por canal nas tabs), adicionar um `Switch` com `Label`:
```tsx
<div className="flex items-center justify-between">
  <div>
    <p className="text-sm font-medium">Flow Personalizado ativo</p>
    <p className="text-xs text-muted-foreground">
      Verifica keywords do flow ativo para este canal. 
      Se nenhuma bater, usa IA padrão.
    </p>
  </div>
  <Switch
    checked={cfg.custom_flow_enabled}
    onCheckedChange={v => onChange({ custom_flow_enabled: v })}
  />
</div>
```

Deve ficar visualmente separado das configurações de personalidade, idealmente em uma seção "Fluxo Personalizado" com borda/card interno.

No `saveMutation`, passar `p_custom_flow_enabled: configs[ch].custom_flow_enabled` ao chamar `upsert_agent_channel_config`.

No load, ler `remote[ch].custom_flow_enabled ?? false`.

---

## Arquivos a criar/modificar

| Arquivo | Ação |
|---|---|
| `migrations/172_custom_flow_per_channel.sql` | CRIAR — ADD COLUMN `custom_flow_enabled` em ambas as tabelas, atualizar `upsert_*`, `get_*`, `resolve_bot_strategy`, `get_bot_channel_context` |
| `migrations/bank_b_full_schema.sql` | NÃO ALTERAR — `agent_channel_configs` é Banco A |
| `supabase/functions/bot-router/router.ts` | NÃO ALTERAR |
| `supabase/functions/bot-router/engine.ts` | NÃO ALTERAR |
| `src/pages/public-dashboard/ChatbotAgentePage.tsx` | MODIFICAR — toggle `custom_flow_enabled` por canal |
| `c:\automacoes\CRM\docs\n8n_workflows\Instagram Agent.json` | MODIFICAR — conectar nós de flow e adicionar If |
| `c:\automacoes\CRM\docs\n8n_workflows\n8n_whatsapp_agent.json` | MODIFICAR — adicionar bot-router path |
| `c:\automacoes\CRM\docs\n8n_workflows\n8n_instagram_agent.json` | MODIFICAR — adicionar bot-router path |

---

## Riscos e Observações

1. **`resolve_bot_strategy` lê de `agent_configs`**, não de `agent_channel_configs`. A nova lógica precisa ser um JOIN ou consulta adicional. Sugestão: tornar a RPC agnóstica ao `bot_mode` global quando `custom_flow_enabled=true` per-canal.

2. **`bot_mode_per_channel` em `agent_configs` continua válido** para clientes que querem o flow como modo padrão do canal (sem fallback para IA). Os dois mecanismos coexistem: `bot_mode_per_channel='flow'` = sempre tenta flow; `custom_flow_enabled=true` = tenta flow se keyword bater, senão IA.

3. **Instagram Agent.json (novo) tem o path IGDM semi-implementado** com `Buscar Configurações Flow IGDM` desconectado — isso é trabalho pendente do time, não um bug. A nova feature se integra a esse caminho existente.

4. **Keywords ficam dentro do `definition` JSONB** como nós `trigger_keyword`. Não há exposição de keywords na UI de configuração de canal — o usuário configura keywords no flow builder (página separada). Isso é correto e não precisa mudar.

5. **Deduplicação de eventos Meta** (mencionada nas mensagens originais do usuário sobre dois eventos chegando) é um problema separado, resolvido na migration 170 (`resolve_meta_webhook_payload`). Não impacta esta feature.
