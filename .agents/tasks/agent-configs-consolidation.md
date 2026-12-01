# Relatório de Consolidação: agent_configs

**Objetivo**: Mover `bot_active` de `client_ai_settings` (Banco B), e `auto_assign`, `fallback_assign_after_mins`, `queue_message`, `handoff_keywords` de `client_queue_rules` para `agent_configs` (Banco A). Eliminar duplicidade de `handoff_keywords`.

---

## 1. Resumo Executivo

A consolidação envolve **dois bancos diferentes** (A e B), o que torna a operação mais delicada:

- `client_ai_settings.bot_active` está no **Banco B** (Supabase individual de cada cliente) — lido e escrito diretamente pela UI via `useDynamicClient` (conexão com o Banco B). O campo equivalente `agent_configs.is_active` já existe no **Banco A**, mas não é lido por todos os lugares.
- `client_queue_rules.auto_assign`, `fallback_assign_after_mins`, `queue_message`, `handoff_keywords` estão no **Banco A** — lidos via RPCs `get_client_attendance_config` e `upsert_client_attendance_config`.
- `agent_configs.handoff_keywords` já existe no Banco A (migration 106). O campo em `client_queue_rules.handoff_keywords` foi adicionado na migration 139 — duplicidade confirmada.

**Decisão de design**: `bot_active` no Banco B (`ai_settings.bot_active`) tem duas responsabilidades diferentes:
1. Toggle global do agente IA na sidebar/página do cliente (Banco B → UI)  
2. Contexto lido pela RPC `get_agent_context_by_phone` e `get_client_knowledge_context` (Banco A → n8n)

A consolidação elimina a escrita duplicada (Banco A `is_active` + Banco B `bot_active`) tornando `agent_configs.is_active` a fonte de verdade no Banco A, e mantendo `ai_settings.bot_active` no Banco B **como campo sincronizado** (não removido — é a fonte que o Banco B lê diretamente).

---

## 2. Inventário Completo de Arquivos Impactados

### 2.1 `bot_active` de `client_ai_settings` (Banco B)

#### Reads (lê `client_ai_settings.bot_active` ou `ai_settings.bot_active`)

| Arquivo | O que faz | O que muda |
|---|---|---|
| `C8 Control/src/pages/public-dashboard/ChatbotAgentePage.tsx` L541–552 | Lê `dc.from("client_ai_settings").select("bot_active")` | Passar a ler `agent_configs.is_active` via RPC `get_agent_config_for_client` (já carregado no mesmo paralelo) |
| `C8 Control/src/pages/public-dashboard/PublicDashboardSidebar.tsx` L103–105 | `BotToggle` lê `client_ai_settings.bot_active` via `useDynamicClient` | Manter leitura de `ai_settings.bot_active` (Banco B) — é o acesso rápido da sidebar |
| `C8 Control/src/pages/public-dashboard/WhatsAppPage.tsx` L41–43 | Lê `ai_settings.bot_active` (Banco B) | Sem alteração necessária — lê do Banco B corretamente |
| `CRM/src/pages/public-dashboard/PublicDashboardSidebar.tsx` L74–79 | `BotToggle` Maestria lê `ai_settings.bot_active` | Sem alteração necessária — Maestria usa Banco B direto |
| `CRM/src/pages/public-dashboard/WhatsAppPage.tsx` L41–43 | Idem | Sem alteração |
| `CRM/migrations/130_agent_webhook_context.sql` (RPC `get_agent_context_by_phone`) L58–63 | Lê `client_ai_settings.bot_active` do Banco A para verificar se bot está ativo | Mudar para ler `agent_configs.is_active` |
| `CRM/migrations/106_agent_configs_knowledge_base.sql` (RPC `get_client_knowledge_context`) L145–155 | Inclui `bot_active` de `client_ai_settings` no retorno | Mudar para ler `agent_configs.is_active` como `bot_active` |
| `CRM/docs/n8n_workflows/n8n_instagram_agent.json` L108–122 | Faz GET direto em `client_ai_settings` selecionando `bot_active,auto_assign,system_prompt,handoff_message` | Após consolidação, precisará usar a RPC `get_agent_context_by_instagram_id` (a criar) ou ajustar campos |
| `CRM/docs/n8n_workflows/n8n_facebook_agent.json` L109–124 | Faz GET em `client_ai_settings` selecionando `bot_active,auto_assign,...` | Idem — queries antigas deixam de funcionar |

#### Writes (escreve `client_ai_settings.bot_active` ou `ai_settings.bot_active`)

| Arquivo | O que faz | O que muda |
|---|---|---|
| `C8 Control/src/pages/public-dashboard/ChatbotAgentePage.tsx` L652–666 | Salva `bot_active` em `client_ai_settings` via `dc` (Banco B) + `is_active` em `agent_configs` via `upsert_agent_config_v2` (Banco A) | Após consolidação: remover escrita duplicada no Banco B (ou manter como espelho) |
| `C8 Control/src/pages/public-dashboard/PublicDashboardSidebar.tsx` L118–121 | Escreve `bot_active` em `client_ai_settings` via `dc` | Idem — a decidir: espelhar para Banco B ou não |
| `C8 Control/src/pages/public-dashboard/WhatsAppPage.tsx` L51–54 | Escreve `ai_settings.bot_active` no Banco B | Manter — é escrita direta no Banco B |
| `CRM/src/pages/public-dashboard/PublicDashboardSidebar.tsx` L95–98 | Escreve `ai_settings.bot_active` no Banco B | Manter |

---

### 2.2 `auto_assign`, `fallback_assign_after_mins`, `queue_message`, `handoff_keywords` de `client_queue_rules`

#### Reads via RPC

| Arquivo | RPC chamada | Campos lidos |
|---|---|---|
| `C8 Control/src/pages/public-dashboard/ChatbotCanaisPage.tsx` L160–192 | `get_client_attendance_config` | `auto_assign`, `fallback_assign_after_mins`, `queue_message`, `handoff_keywords` (tudo de `client_queue_rules`) |
| `CRM/docs/n8n_workflows/n8n_instagram_agent.json` L120 | GET REST direto em `client_ai_settings` | `auto_assign` (campo inexistente! — campo real está em `client_queue_rules`) |
| `CRM/docs/n8n_workflows/n8n_facebook_agent.json` L121 | GET REST direto em `client_ai_settings` | `auto_assign` (idem — campo inexistente em `client_ai_settings`) |
| `CRM/docs/n8n_workflows/n8n_instagram_agent.json` L428 | (wait node) | `fallback_assign_after_mins` do payload do evento inbound |

#### Writes via RPC

| Arquivo | RPC chamada | Campos escritos |
|---|---|---|
| `C8 Control/src/pages/public-dashboard/ChatbotCanaisPage.tsx` L270–285 | `upsert_client_attendance_config` | `auto_assign`, `fallback_assign_after_mins`, `queue_message`, `handoff_keywords`, horários |
| `C8 Control/src/pages/public-dashboard/ChatbotCanaisPage.tsx` L216–224 | `upsert_agent_channel_config` | `auto_assign` (via `p_auto_assign`) |
| `CRM/src/components/settings/ChatAttendanceSection.tsx` L136–139 | Upsert direto em `omni_distribution_rules` | `fallback_assign_after_mins`, `queue_message`, `whatsapp_bot_active` etc. (tabela da agência, não `client_queue_rules`) |

**Nota**: `ChatAttendanceSection.tsx` (Maestria) usa `omni_distribution_rules` — tabela da **agência** — não `client_queue_rules`. Não é impactada pela consolidação do Banco A de clientes.

---

### 2.3 RPCs impactadas no Banco A

| RPC | Migration | O que usa de `client_queue_rules` | O que muda |
|---|---|---|---|
| `get_agent_context_by_phone` | 130 | Lê `client_ai_settings.bot_active` | Trocar para `agent_configs.is_active` |
| `get_client_attendance_config` | 139 | JOIN em `client_queue_rules` para `auto_assign`, `fallback_assign_after_mins`, `queue_message`, `outside_hours_message`, horários, `handoff_keywords` | Trocar JOIN para `agent_configs` |
| `upsert_client_attendance_config` | 139 | INSERT/UPDATE em `client_queue_rules` | Trocar para INSERT/UPDATE em `agent_configs` |
| `get_client_knowledge_context` | 106 | Lê `client_ai_settings.bot_active` | Trocar para `agent_configs.is_active` |
| `get_agent_channel_config` | 132 | JOIN em `client_queue_rules` para `auto_assign`, `rule_type` | Trocar JOIN para `agent_configs` |
| `upsert_agent_channel_config` | 132 | UPDATE/INSERT em `client_queue_rules.auto_assign` | Trocar para UPDATE em `agent_configs.auto_assign` |
| `get_agent_config_for_client` | 136 | Não usa `client_queue_rules` — faz SELECT * em `agent_configs` | Passa a retornar os novos campos automaticamente |
| `upsert_agent_config_v2` | 137 | Não usa `client_queue_rules` — salva em `agent_configs` | Adicionar parâmetros `p_auto_assign`, `p_fallback_assign_after_mins`, `p_queue_message` |

---

### 2.4 Workflows n8n impactados

| Arquivo | Problema atual | O que muda |
|---|---|---|
| `docs/n8n_workflows/n8n_instagram_agent.json` | Faz GET em `client_ai_settings` buscando `bot_active,auto_assign` — esses campos não existem nessa tabela corretamente (`auto_assign` especialmente não existe em `client_ai_settings`) | Criar RPC `get_agent_context_by_instagram_id` similar à `get_agent_context_by_phone`, retornando `bot_active`, `auto_assign`, `fallback_assign_after_mins`, `handoff_keywords` de `agent_configs` |
| `docs/n8n_workflows/n8n_facebook_agent.json` | Idem — GET em `client_ai_settings` para `bot_active,auto_assign` | Idem — usar nova RPC |
| `docs/n8n_workflows/n8n_whatsapp_agent.json` | Usa `get_agent_context_by_phone` (RPC 130) — correto | Atualizar RPC 130 para ler `agent_configs.is_active` ao invés de `client_ai_settings.bot_active` |
| `docs/n8n_workflows/meta_inbound_client.json` | Usa `get_client_knowledge_context` | Atualizar RPC 106 para ler `agent_configs.is_active` como `bot_active` |
| `docs/n8n_workflows/meta_inbound_agency.json` | Usa `omni_distribution_rules.whatsapp_bot_active` (tabela da agência) — não impactado | Sem mudança |

---

## 3. Colunas a Adicionar em `agent_configs`

```sql
-- Migração para agent_configs no Banco A
ALTER TABLE public.agent_configs 
  ADD COLUMN IF NOT EXISTS auto_assign              BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fallback_assign_after_mins INTEGER   DEFAULT 2,
  ADD COLUMN IF NOT EXISTS queue_message             TEXT;
-- handoff_keywords já existe (migration 106)
-- is_active já existe (migration 106) — é o bot_active consolidado
```

**Observação**: `outside_hours_message`, `human_hours_start`, `human_hours_end`, `human_days` já existem em `client_queue_rules` e foram adicionados na migration 139. Esses campos são de horário de atendimento e fazem sentido permanecer onde estão — ou também migrar para `agent_configs` por coerência. Recomendo migrar todos juntos para uma única tabela.

---

## 4. RPCs a Criar / Atualizar

### 4.1 Novas RPCs a criar

**`get_agent_context_by_instagram_id(p_instagram_account_id TEXT)`**
- Similar à `get_agent_context_by_phone`
- JOIN em `meta_connections` por `instagram_account_id`
- Retorna `client_id`, `org_id`, `bot_active` (de `agent_configs.is_active`), `auto_assign`, `fallback_assign_after_mins`, `handoff_keywords`, FAQs, serviços, políticas, etc.
- Elimina os 2 nós separados no workflow Instagram

**`get_agent_context_by_page_id(p_facebook_page_id TEXT)`**
- Idem para Facebook

### 4.2 RPCs a atualizar

**`get_agent_context_by_phone`** (migration 130 → nova migration 145)
```sql
-- Trocar de:
SELECT COALESCE(bot_active, true) FROM client_ai_settings WHERE client_id = v_client_id
-- Para:
SELECT COALESCE(is_active, true) FROM agent_configs WHERE client_id = v_client_id
```

**`get_client_knowledge_context`** (migration 106 → nova migration 145)
```sql
-- Trocar de:
'bot_active', bot_active FROM client_ai_settings
-- Para:
'bot_active', is_active FROM agent_configs WHERE client_id = p_client_id
```

**`get_client_attendance_config`** (migration 139 → nova migration 145)
```sql
-- Trocar JOIN client_queue_rules para campos em agent_configs:
SELECT
  COALESCE(ac.handles_whatsapp, true),
  COALESCE(ac.handles_instagram, true),
  COALESCE(ac.handles_facebook, true),
  COALESCE(ac.auto_assign, false),                   -- NOVO CAMPO
  COALESCE(ac.fallback_assign_after_mins, 2),        -- NOVO CAMPO
  ac.queue_message,                                   -- NOVO CAMPO
  ac.outside_hours_message,
  ac.human_hours_start::TEXT,
  ac.human_hours_end::TEXT,
  COALESCE(ac.human_days, ARRAY['seg','ter','qua','qui','sex']),
  COALESCE(ac.handoff_keywords, '{}')                -- JÁ EXISTE
FROM agent_configs ac WHERE ac.client_id = p_client_id
```

**`upsert_client_attendance_config`** (migration 139 → nova migration 145)
- Remover INSERT em `client_queue_rules`
- Adicionar parâmetros nos campos de `agent_configs`: `auto_assign`, `fallback_assign_after_mins`, `queue_message`

**`get_agent_channel_config`** (migration 132 → nova migration 145)
- Remover JOIN em `client_queue_rules`
- Ler `auto_assign` diretamente de `agent_configs`

**`upsert_agent_channel_config`** (migration 132 → nova migration 145)
- Remover UPDATE/INSERT em `client_queue_rules`
- Atualizar `agent_configs.auto_assign` no mesmo upsert

**`upsert_agent_config_v2`** (migration 137 → nova migration 145)
- Adicionar parâmetros: `p_auto_assign BOOLEAN DEFAULT NULL`, `p_fallback_assign_after_mins INTEGER DEFAULT NULL`, `p_queue_message TEXT DEFAULT NULL`

---

## 5. Ordem de Implementação Segura

### Fase 1 — Adicionar colunas em `agent_configs` (sem quebrar nada)

**Migration 145 (Banco A)**
1. `ALTER TABLE agent_configs ADD COLUMN IF NOT EXISTS auto_assign BOOLEAN NOT NULL DEFAULT false`
2. `ALTER TABLE agent_configs ADD COLUMN IF NOT EXISTS fallback_assign_after_mins INTEGER DEFAULT 2`
3. `ALTER TABLE agent_configs ADD COLUMN IF NOT EXISTS queue_message TEXT`
4. Migrar dados existentes: `UPDATE agent_configs ac SET auto_assign = qr.auto_assign, fallback_assign_after_mins = qr.fallback_assign_after_mins, queue_message = qr.queue_message FROM client_queue_rules qr WHERE qr.client_id = ac.client_id`

### Fase 2 — Atualizar RPCs (compatibilidade dupla temporária)

**Migration 145 — atualizar RPCs** (manter `client_queue_rules` intocado por enquanto):
- `get_client_attendance_config` → ler de `agent_configs` (mantém interface idêntica)
- `upsert_client_attendance_config` → escrever em `agent_configs` + manter escrita espelho em `client_queue_rules` por compatibilidade
- `get_agent_channel_config` → ler de `agent_configs`
- `upsert_agent_channel_config` → escrever em `agent_configs`
- `get_agent_context_by_phone` → ler `is_active` de `agent_configs` em vez de `bot_active` de `client_ai_settings`
- `get_client_knowledge_context` → idem

### Fase 3 — Atualizar frontends

**C8 Control `ChatbotAgentePage.tsx`**:
- Remover segunda chamada `dc.from("client_ai_settings").select("bot_active")`
- Ler `is_active` do retorno de `get_agent_config_for_client` (já retorna `*` de `agent_configs`)
- Remover escrita duplicada em `client_ai_settings` após salvar `agent_configs`
- `p_is_active` já é enviado para `upsert_agent_config_v2` como `form.bot_active` — nada muda no param

**C8 Control `PublicDashboardSidebar.tsx` (BotToggle)**:
- Manter leitura/escrita em `client_ai_settings` (Banco B) por enquanto — é a fonte de verdade do Banco B
- Adicionar sincronização: ao mudar `bot_active` no Banco B, chamar RPC do Banco A para atualizar `agent_configs.is_active`

**C8 Control `ChatbotCanaisPage.tsx`**:
- Sem mudança na interface — `upsert_client_attendance_config` continua com os mesmos parâmetros
- O que muda é apenas a implementação da RPC (fase 2)

### Fase 4 — Criar RPCs de contexto por Instagram/Facebook

- `get_agent_context_by_instagram_id` (nova migration)
- `get_agent_context_by_page_id` (nova migration)
- Atualizar workflows n8n para usar essas RPCs ao invés de GET REST em `client_ai_settings`

### Fase 5 — Remover `handoff_keywords` de `client_queue_rules` (última)

**Migration 146**: 
```sql
ALTER TABLE public.client_queue_rules DROP COLUMN IF EXISTS handoff_keywords;
```
Executar após confirmar que nenhuma query ainda lê essa coluna.

---

## 6. Views de Compatibilidade (Opcional)

Se for necessário manter compatibilidade com workflows antigos que fazem GET REST direto em `client_ai_settings`:

```sql
-- View de compatibilidade: expõe bot_active e auto_assign de agent_configs
-- como se fossem campos de client_ai_settings
CREATE OR REPLACE VIEW public.client_ai_settings_compat AS
  SELECT
    cas.*,
    COALESCE(ac.is_active, cas.bot_active) AS bot_active_v2,
    COALESCE(ac.auto_assign, false)         AS auto_assign,
    ac.handoff_keywords
  FROM public.client_ai_settings cas
  LEFT JOIN public.agent_configs ac ON ac.client_id = cas.client_id;
```

**Recomendação**: Não criar a view. Os workflows n8n de Instagram e Facebook fazem GET em `client_ai_settings` buscando `auto_assign` — campo que **não existe** nessa tabela. Isso já é um bug atual. A correção correta é criar as RPCs unificadas `get_agent_context_by_instagram_id` e `get_agent_context_by_page_id`.

---

## 7. Mapa de Tabelas: Antes × Depois

| Campo | Onde está HOJE | Onde vai ficar | Nota |
|---|---|---|---|
| `bot_active` | `client_ai_settings` (Banco B) + `agent_configs.is_active` (Banco A) | Fonte de verdade: `agent_configs.is_active` (Banco A). `ai_settings.bot_active` (Banco B) permanece como campo de UI local | Duas tabelas, dois bancos — sincronização necessária |
| `auto_assign` | `client_queue_rules` (Banco A) | `agent_configs` (Banco A) | Migration + migração de dados |
| `fallback_assign_after_mins` | `client_queue_rules` (Banco A) | `agent_configs` (Banco A) | Idem |
| `queue_message` | `client_queue_rules` (Banco A) | `agent_configs` (Banco A) | Idem |
| `handoff_keywords` | `agent_configs` (Banco A) **e** `client_queue_rules` (Banco A) | `agent_configs` (Banco A) apenas | Remover de `client_queue_rules` na fase 5 |

---

## 8. Bugs Encontrados Durante a Investigação

1. **Instagram/Facebook n8n workflows consultam `client_ai_settings.auto_assign`** — esse campo **não existe** nessa tabela. Os workflows estão operando com `auto_assign = undefined`, fazendo fallback para `true` implicitamente. Isso é um bug ativo independente da consolidação.

2. **`ChatbotAgentePage.tsx` salva `bot_active` em dois lugares** (Banco A `is_active` via RPC + Banco B `bot_active` via `dc.from("client_ai_settings")`). Se uma das escritas falhar, os dois bancos ficam dessincronizados.

3. **`meta-webhook-client` cria conversas com `bot_active: true`** hardcoded — não consulta `agent_configs.is_active`. Isso significa que mesmo com o agente desativado, novas conversas são criadas com `bot_active = true` e o n8n receberá o evento. A verificação do bot ativo é feita no n8n ao receber o webhook (lendo `client_channel_conversations.bot_active`), não no webhook em si.

4. **`get_agent_context_by_phone`** (migration 130) lê `client_ai_settings.bot_active` do Banco A — esse campo existe no Banco A porque `client_ai_settings` é uma tabela do Banco A (espelho/config dos clientes). Mas o campo `bot_active` nessa tabela é atualizado pelo `ChatbotAgentePage` ao salvar, e pelo `BotToggle` da sidebar. Há uma discrepância: o BotToggle salva no Banco B (`ai_settings`), mas a RPC que o n8n WhatsApp usa lê do Banco A (`client_ai_settings`). São duas entidades independentes.
