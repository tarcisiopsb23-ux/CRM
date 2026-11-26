# Arquitetura do Módulo de Chat Multi-Atendentes — C8 Control

**Data:** Investigação realizada em outubro de 2026  
**Projeto:** C8 Control (`c:\automacoes\C8 Control`)  
**Banco de referência:** Banco A = CRM (`c:\automacoes\CRM`), Banco B = instância individual de cada cliente

---

## Resumo Executivo

O projeto já tem uma base de dados completa para o módulo de chat. As migrations 104–107 e 130 criaram todas as tabelas necessárias (conversas, mensagens, contatos, agentes, fila, handoff, timeline), o Edge Function `meta-webhook-client` já recebe e persiste mensagens da Meta, e o `send-message` já envia. As páginas de frontend (`MensagensPage`, `MensagensHistoricoPage`) existem mas são **placeholders estruturais** com comentários "Fase 3". O hook `useOmnichannelChat.ts` usa **mock data em localStorage** — é um protótipo visual, não conectado ao banco. O Supabase Realtime **não está em uso em lugar nenhum** no frontend; a única estratégia de atualização é polling a cada 10s (no `useChat.ts` interno da agência). O módulo precisa ser construído conectando o frontend real ao banco real, com Realtime para notificações instantâneas.

---

## 1. Inventário Completo

### 1.1 Tabelas existentes no Banco A (CRM)

#### Migrations 104–107: Infraestrutura omnichannel completa

**`client_channel_contacts`** (migration 105)
- `id`, `client_id`, `organization_id`, `display_name`, `phone`, `email`, `tags[]`, `notes`, `metadata`, `crm_contact_id`, `lead_id`, `is_blocked`, `created_at`, `updated_at`

**`client_contact_identities`** (migration 105)
- `id`, `client_id`, `organization_id`, `contact_id`, `channel_type` (whatsapp|instagram_dm|facebook_dm|instagram_comment|facebook_comment), `external_user_id`, `display_name`, `username`, `metadata`
- UNIQUE(`client_id`, `channel_type`, `external_user_id`) — lookup rápido por número/PSID

**`client_channel_conversations`** (migration 105)
- `id`, `client_id`, `organization_id`, `channel_type`, `meta_connection_id`, `external_account_id`, `contact_id`
- `status`: open | bot_active | waiting_human | human_active | waiting_customer | resolved | closed
- `priority`: low | medium | high | urgent
- `sentiment`: positive | neutral | negative
- `lead_score` (0–100), `tags[]`, `is_vip`, `assigned_agent_id`, `assigned_team`
- `bot_active` (BOOLEAN), `bot_context` (JSONB), `bot_session_id`
- `sla_limit_mins`, `sla_started_at`, `sla_breached`
- `handoff_summary`, `handoff_at`, `last_message_at`, `resolved_at`, `closed_at`

**`client_channel_messages`** (migration 105)
- `id`, `client_id`, `organization_id`, `conversation_id`, `external_message_id`
- `direction`: inbound | outbound
- `sender_type`: customer | bot | human | system | automation
- `sender_agent_id` (TEXT/UUID), `sender_name`
- `channel_type`, `message_type`: text|image|video|audio|document|sticker|reaction|template|interactive|comment
- `content`, `media_url`, `media_type`, `media_caption`
- `template_name`, `template_params` (JSONB)
- `delivery_status`: pending | sent | delivered | read | failed
- `reply_to_id`, `n8n_execution_id`, `meta_timestamp`, `metadata`
- UNIQUE(`client_id`, `external_message_id`)

**`client_channel_events`** (migration 105) — idempotência de webhooks
- `id`, `client_id`, `organization_id`, `meta_connection_id`
- `external_event_id`, `channel_type`, `event_type`, `raw_payload`
- `processing_status`: pending | processed | failed | skipped

**`client_channel_handoffs`** (migration 105) — registro de transferências
- `id`, `client_id`, `organization_id`, `conversation_id`
- `from_type`, `from_agent_id`, `to_agent_id`, `to_team`
- `reason`, `summary`, `last_n_messages` (JSONB), `customer_data` (JSONB)
- `intent_detected`, `lead_score_at_transfer`, `accepted_at`

**`client_channel_timeline`** (migration 105) — eventos de timeline
- `id`, `client_id`, `organization_id`, `conversation_id`
- `event_type`, `actor_type`, `actor_id`, `actor_name`, `metadata` (JSONB)

**`agent_configs`** (migration 106)
- `id`, `client_id`, `organization_id`, `is_active`
- `agent_name`, `agent_role`, `agent_description`
- `tone`, `formality` (1–5), `use_emojis`, `response_length`
- `objective`, `instructions` (prompt livre)
- `behavior_use_knowledge`, `behavior_collect_data`, `behavior_update_crm`, `behavior_create_deal`, `behavior_handoff`
- `respond_outside_hours`, `outside_hours_message`
- `handoff_keywords[]`, `handoff_after_mins`
- `handles_whatsapp`, `handles_instagram`, `handles_facebook`, `handles_comments`

**`client_knowledge_faqs`**, **`client_knowledge_policies`**, **`client_knowledge_services`**, **`client_knowledge_schedules`** (migration 106) — base de conhecimento

**`client_message_templates`** (migration 106) — templates WhatsApp aprovados

**`client_quick_replies`** (migration 106) — respostas rápidas dos atendentes

**`client_agents`** (migration 107) — atendentes vinculados ao cliente
- `id`, `client_id`, `organization_id`, `crm_user_id`, `display_name`, `avatar_url`
- `handles_whatsapp`, `handles_instagram`, `handles_facebook`, `handles_comments`
- `max_simultaneous` (default 5), `teams[]`, `is_active`

**`client_agent_sessions`** (migration 107) — presença em tempo real
- `id`, `client_id`, `organization_id`, `agent_id`
- `status`: online | busy | away | lunch | offline
- `current_load`, `last_seen_at`, `conversations_today`, `resolutions_today`
- UNIQUE(`agent_id`) — uma sessão por agente

**`client_queue_rules`** (migration 107) — regras de distribuição
- `rule_type`: round_robin | least_busy | manual | broadcast | random
- `auto_assign`, `notify_on_assign`, `reassign_after_mins`
- `queue_message`, `human_hours_start/end`, `human_days[]`

**`client_queue_entries`** (migration 107) — fila de espera
- `id`, `client_id`, `organization_id`, `conversation_id`
- `queue_position`, `channel_type`, `preferred_agent_id`
- `reason`, `bot_summary`, `customer_intent`
- `queued_at`, `assigned_at`, `assigned_agent_id`

#### RPCs já criadas

| RPC | Onde | O que faz |
|-----|------|-----------|
| `get_next_available_agent(client_id, channel_type, rule_type)` | migration 107 | Retorna próximo agente disponível (round-robin ou least_busy) |
| `assign_client_conversation(conversation_id, agent_id, ...)` | migration 107 | Atribui conversa, decrementa/incrementa carga, registra timeline |
| `set_agent_status(agent_id, status)` | migration 107 | Upsert em client_agent_sessions |
| `get_client_conversation_summary(conversation_id, last_n)` | migration 105 | Retorna conversa + mensagens + contato + handoffs + timeline |
| `get_client_knowledge_context(client_id)` | migration 106 | Contexto completo do agente para o n8n/LLM |
| `get_agent_context_by_phone(phone_number_id)` | migration 130 | Resolve cliente + bot_active + knowledge para o n8n pelo phone_number_id |

### 1.2 Edge Functions existentes

| Função | O que faz |
|--------|-----------|
| `meta-webhook-client` | Recebe webhooks da Meta (WA/IG/FB), normaliza, persiste em `client_channel_*`, dispara n8n |
| `send-message` | Envia mensagens via Graph API (texto, mídia, templates) para WA/IG/FB |
| `get-meta-connections` | Retorna conexões Meta de um cliente (usada pelo ChatbotCanaisPage) |
| `meta-credential-provider` | Resolve access tokens da Meta sem expô-los no frontend |
| `meta-webhook-agency` | Gateway similar ao client, mas para tabelas da agência (`whatsapp_*`) |

### 1.3 Páginas existentes no C8 Control

| Rota | Arquivo | Estado |
|------|---------|--------|
| `/:slug/mensagens` | `MensagensPage.tsx` | **Placeholder** — estrutura HTML, sem dados |
| `/:slug/mensagens/historico` | `MensagensHistoricoPage.tsx` | **Placeholder** — estrutura HTML, sem dados |
| `/:slug/atendimento` | `AtendimentoPage.tsx` | **Funcional** — KPIs de conversas via `client_conversation_kpis` view |
| `/:slug/chatbot/canais` | `ChatbotCanaisPage.tsx` | **Funcional** — mostra status das conexões Meta |
| `/:slug/chatbot/agente` | `ChatbotAgentePage.tsx` | **Parcial** — toggle bot_active funcional, demais campos "Fase 4" |
| `/:slug/chatbot/conhecimento` | `ChatbotConhecimentoPage.tsx` | A verificar |

### 1.4 Hooks existentes

| Hook | Estado |
|------|--------|
| `useChat.ts` | **Funcional** — chat interno da agência (chat_conversations/messages), com polling 10s |
| `useOmnichannelChat.ts` | **Protótipo** — mock data em localStorage, NÃO conectado ao banco |
| `useClientConversationKpis.ts` | **Funcional** — KPIs de conversas via `client_conversation_kpis` view |
| `ChatContext.tsx` | **Funcional** — provider para o chat interno da agência |

### 1.5 Componentes de chat existentes

- `ChatPanel.tsx` — painel flutuante de chat interno da agência
- `ConversationList.tsx` — lista de conversas do chat interno
- `MessageThread.tsx` — thread de mensagens com scroll e load-more
- `MessageInput.tsx` — input de envio de mensagens
- `NewConversationModal.tsx` — modal para criar conversa direta/grupo
- `components/whatsapp/ConversationKpiDashboard.tsx` — dashboard de KPIs

**Importante:** O `ConversationList`, `MessageThread` e `MessageInput` são do chat interno (agência↔agência). O novo módulo de atendimento ao cliente final é diferente — precisa de componentes específicos.

---

## 2. Gap Analysis — O que falta criar

### 2.1 Frontend — Componentes e páginas

| O que falta | Prioridade | Dependência |
|-------------|-----------|-------------|
| `useOmnichannelInbox.ts` — hook real substituindo useOmnichannelChat mock | Alta | Banco A pronto |
| `OmnichannelInboxPage.tsx` — caixa de entrada real substituindo MensagensPage placeholder | Alta | hook acima |
| `OmnichannelConversationThread.tsx` — thread de mensagens do cliente (inbound+outbound, bot+human, mídia) | Alta | hook acima |
| `OmnichannelMessageInput.tsx` — input com suporte a mídia, templates, respostas rápidas | Alta | send-message EF |
| `OmnichannelContactPanel.tsx` — painel lateral com dados do contato, pipeline CRM, timeline | Média | hook acima |
| `AgentStatusToggle.tsx` — toggle online/offline/busy do atendente | Alta | set_agent_status RPC |
| `OmnichannelConversationHistoryPage.tsx` — substituição do MensagensHistoricoPage placeholder | Média | hook acima |
| Toggle bot por canal no ChatbotCanaisPage | Alta | agent_configs / bot_active |

### 2.2 Backend — O que já existe vs o que falta

| Item | Status |
|------|--------|
| Tabelas de conversas/mensagens/contatos | ✅ Pronto (migration 105) |
| Tabelas de agentes/sessões/fila | ✅ Pronto (migration 107) |
| RPCs de distribuição e assignment | ✅ Pronto (migration 107) |
| Edge Function recepção webhook | ✅ Pronto (meta-webhook-client) |
| Edge Function envio de mensagens | ✅ Pronto (send-message) |
| Supabase Realtime habilitado nas tabelas | ❌ **Falta** — as tabelas precisam de `REPLICA IDENTITY FULL` e a EF de setup Realtime |
| RPC `get_inbox_conversations` com paginação + filtros | ❌ **Falta** — o frontend precisará de uma RPC otimizada (ou query direta eficiente) |
| Toggle bot por canal (agent_configs.handles_whatsapp/instagram/facebook) | ✅ Schema existe, ❌ UI não expõe por canal |
| Webhook n8n URL configurada em `organization_integrations` | ⚠️ Schema OK, config real depende do n8n estar configurado |

### 2.3 Realtime — Gap crítico

O Supabase Realtime não está ativo em nenhum lugar do frontend. Para notificações instantâneas (nova mensagem chega → aparece na tela sem polling), é necessário:

1. Habilitar `REPLICA IDENTITY FULL` nas tabelas `client_channel_messages` e `client_channel_conversations`
2. Adicionar as tabelas à publicação `supabase_realtime` 
3. No frontend, usar `supabase.channel().on('postgres_changes', ...)` para escutar inserções em `client_channel_messages`

Sem isso, o único caminho é polling (como está no useChat da agência — 10s interval).

---

## 3. Arquitetura Proposta

### 3.1 Fluxo de dados completo

```
[Cliente final — WhatsApp/IG/FB]
         │
         ▼
[Meta Graph API Webhook]
         │ POST /functions/v1/meta-webhook-client
         ▼
[Edge Function: meta-webhook-client]
   ├── Valida assinatura HMAC
   ├── Normaliza payload (WhatsApp/IG/FB)
   ├── Lookup meta_connections → client_id
   ├── Idempotência: client_channel_events
   ├── Upsert contato: client_channel_contacts + client_contact_identities
   ├── Upsert conversa: client_channel_conversations
   ├── INSERT mensagem: client_channel_messages
   └── POST n8n webhook (assíncrono, fire-and-forget)
         │
         ▼
[n8n Workflow: meta_inbound_client]
   ├── Chama get_agent_context_by_phone → bot_active?
   ├── Se bot_active=false → get_next_available_agent → assign_client_conversation
   └── Se bot_active=true  → chama LLM com contexto → send-message EF → responde
         │
         ▼ (Realtime)
[Frontend: OmnichannelInboxPage]
   ├── supabase.channel() escuta client_channel_messages INSERT
   ├── Atualiza lista de conversas em tempo real
   └── Atualiza thread da conversa ativa em tempo real
         │
         ▼ (Atendente responde)
[OmnichannelMessageInput → send-message EF]
   └── Persiste em client_channel_messages + envia via Graph API
```

### 3.2 Schema de dados — Banco A (já criado)

As tabelas essenciais já existem. O único DDL que falta é:

```sql
-- Habilitar Realtime nas tabelas críticas
ALTER TABLE public.client_channel_messages REPLICA IDENTITY FULL;
ALTER TABLE public.client_channel_conversations REPLICA IDENTITY FULL;

ALTER PUBLICATION supabase_realtime ADD TABLE public.client_channel_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.client_channel_conversations;
```

### 3.3 Arquitetura do hook principal: `useOmnichannelInbox`

O hook substituirá o mock `useOmnichannelChat.ts` e conectará ao banco real:

```typescript
// Responsabilidades:
// 1. Carrega conversas do cliente (paginadas, com filtros por canal/status)
// 2. Escuta Realtime em client_channel_messages → atualiza lista e thread
// 3. Carrega mensagens da conversa ativa (paginadas, com load-more)
// 4. Envia mensagens via send-message EF
// 5. Gerencia status do agente via set_agent_status RPC
// 6. Atribui/transfere conversas via assign_client_conversation RPC

// Tabelas usadas:
// - client_channel_conversations (lista)
// - client_channel_messages (thread)
// - client_channel_contacts (painel do contato)
// - client_agent_sessions (status do agente atual)
// - client_quick_replies (atalhos no input)
```

### 3.4 Toggle bot por canal

O toggle bot on/off por canal existe em dois níveis:

**Nível global:** `client_channel_conversations.bot_active` — controla se o bot responde naquela conversa específica. Quando o atendente assume, vira `false`. Quando devolve ao bot, vira `true`.

**Nível de canal:** `agent_configs.handles_whatsapp`, `handles_instagram`, `handles_facebook` — controla se o bot atende um canal inteiro. Hoje a `ChatbotCanaisPage` só mostra status da conexão; precisa adicionar toggles que escrevem em `agent_configs`.

**Nível de atendimento humano:** A `ChatbotCanaisPage` deve exibir, para cada canal conectado:
- Toggle "Bot ativo" → grava `agent_configs.handles_whatsapp/instagram/facebook`
- Opção "Atendimento humano" → `client_queue_rules.auto_assign` + modos de fallback

### 3.5 Janela de 24h do WhatsApp

A Meta exige que mensagens fora da janela de 24h usem templates aprovados. A lógica já existe via:
- `client_message_templates` — armazena templates aprovados
- `send-message` EF já suporta `message_type: "template"` com `template_name` + `template_params`

O que falta é: no `OmnichannelMessageInput`, quando `last_message_at` for `> 24h` atrás, bloquear o campo de texto livre e mostrar o seletor de templates.

### 3.6 Distribuição automática (n8n)

Quando `bot_active = false` numa conversa nova, o n8n deve:
1. Chamar `get_next_available_agent(client_id, channel_type, rule_type)`
2. Se retornar `null` → inserir em `client_queue_entries` para fila de espera
3. Se retornar um `agent_id` → chamar `assign_client_conversation`

Isso já é o design das RPCs da migration 107. O n8n precisa consumir `get_agent_context_by_phone` (migration 130) que já retorna `bot_active`. Se `bot_active=false`, o workflow desvia para a lógica de distribuição.

---

## 4. Plano de Implementação

### Fase 1 — Realtime + hook real (2 dias)

**Dependências:** nenhuma (pode ser feito imediatamente)

1. **Migration 131:** Habilitar `REPLICA IDENTITY FULL` + adicionar tabelas à publicação Realtime
   - Arquivo: `c:\automacoes\CRM\migrations\131_realtime_inbox.sql`
   - Tabelas: `client_channel_messages`, `client_channel_conversations`

2. **`useOmnichannelInbox.ts`** — hook principal substituindo o mock
   - Arquivo: `c:\automacoes\C8 Control\src\hooks\useOmnichannelInbox.ts`
   - Usa `supabase.channel().on('postgres_changes', ...)` para Realtime
   - Carrega conversas com filtro por `client_id`, paginação, filtros por status/canal
   - Carrega mensagens da conversa ativa, paginadas (cursor em `created_at`)
   - Expõe `sendMessage(content, type, mediaUrl?)` → chama `send-message` EF
   - Expõe `setMyStatus(status)` → chama `set_agent_status` RPC
   - Expõe `assignConversation(conversationId, agentId)` → chama `assign_client_conversation` RPC

3. **Testes:** `src/test/useOmnichannelInbox.test.tsx` — testa os principais fluxos com mock do supabase

### Fase 2 — UI: Caixa de Entrada (3 dias)

**Dependência:** Fase 1

4. **`OmnichannelInboxPage.tsx`** — substitui `MensagensPage.tsx`
   - Layout 3 colunas: lista de conversas | thread | painel do contato
   - Filtros: por canal (WA/IG/FB), por status (bot/aguardando/humano), busca por nome/telefone
   - Badge de não-lido em tempo real (via Realtime)
   - Indicador de agente atual e status

5. **`OmnichannelConversationList.tsx`** — lista esquerda
   - Item: avatar do contato, nome, última mensagem truncada, timestamp, canal icon, badge não-lido
   - Seções colapsáveis: Aguardando Atribuição | Em Atendimento | Bot Ativo

6. **`OmnichannelMessageThread.tsx`** — coluna central
   - Mensagens com tipo visual diferente: customer (esquerda), bot (esquerda roxo), human/atendente (direita)
   - Suporte a mídia: imagem (preview), áudio (player), documento (link)
   - Eventos de timeline interpolados na thread (ex: "Bot transferiu para Carlos às 14:30")
   - Indicador de janela 24h expirada

7. **`OmnichannelMessageInput.tsx`** — input de envio
   - Campo texto com shortcut de respostas rápidas (`/ola`, `/preco` → expande via `client_quick_replies`)
   - Botão mídia (imagem/documento)
   - Botão Template (quando janela 24h expirada)
   - Nota interna (whisper) — toggle que muda o sender_type para "system"
   - Botão "Transferir" → modal de transfer

8. **`OmnichannelContactPanel.tsx`** — coluna direita
   - Dados do contato (nome, telefone, canal)
   - Tags editáveis
   - Botão "Ver no CRM" (se crm_contact_id existir)
   - Status da conversa + bot_active toggle por conversa
   - Últimas N mensagens da timeline de eventos

### Fase 3 — UI: Gestão de Agentes + Histórico (1.5 dias)

**Dependência:** Fase 1

9. **`AgentStatusToggle.tsx`** — componente de presença
   - Dropdown: Online / Ocupado / Ausente / Almoço / Offline
   - Chama `set_agent_status` ao mudar
   - Exibe carga atual (`current_load / max_simultaneous`)

10. **`OmnichannelHistoryPage.tsx`** — substitui `MensagensHistoricoPage.tsx`
    - Lista de conversas com `status IN ('resolved','closed')`
    - Filtros: canal, período (`resolved_at`), busca por nome/telefone
    - Click → abre thread em modo read-only
    - Exportar (futuro)

### Fase 4 — Toggle bot por canal no ChatbotCanaisPage (1 dia)

**Dependência:** Banco A (já pronto)

11. **Expandir `ChatbotCanaisPage.tsx`**
    - Em cada card (WhatsApp/IG/FB), adicionar:
      - Toggle "Bot ativo neste canal" → grava `agent_configs.handles_whatsapp/instagram/facebook`
      - Seção "Atendimento humano" com opções:
        - "Ativar multi-atendentes C8 Control" → habilita `client_queue_rules.auto_assign = true`
        - "Ignorar bot — tratar diretamente no canal" → `agent_configs.handles_* = false` + aviso
    - Requer `agent_configs` para o cliente (cria se não existir via upsert)

### Fase 5 — Atendente no painel do cliente como agente (0.5 dia)

**Dependência:** Fase 2

12. **Registro automático do `client_crm_user` como `client_agent`**
    - Quando um usuário C8 Control abre o módulo de mensagens pela primeira vez, verificar se existe `client_agents` para ele; se não, criar automaticamente com defaults
    - Criar via RPC ou diretamente no hook `useOmnichannelInbox` no mount

---

## 5. Decisões de Design

### 5.1 Realtime vs polling

**Decisão:** Usar Supabase Realtime para novas mensagens.  
**Razão:** O polling de 10s (como no `useChat` interno) cria latência perceptível num chat de atendimento ao cliente. Um cliente enviando mensagem espera resposta do atendente imediatamente; com polling, o atendente verá a mensagem só até 10s depois. Com Realtime, a latência cai para ~300ms. O custo é mínimo (Supabase Realtime é incluso nos planos Pro).  
**Implementação:** `supabase.channel('inbox-{clientId}').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'client_channel_messages', filter: `client_id=eq.{clientId}` }, handler)`. A segurança é garantida pelo RLS — o JWT do cliente C8 só vê registros do próprio `client_id`.

### 5.2 Arquitetura do hook: um hook central ou separados por recurso

**Decisão:** Um hook central `useOmnichannelInbox` que encapsula tudo.  
**Razão:** O modelo do `useChat.ts` (já existente) funciona bem — um hook monolítico com estado compartilhado entre lista e thread. Quebrar em vários hooks causaria props-drilling ou acoplamento via Context desnecessário neste estágio. Pode ser refatorado depois se crescer demais.

### 5.3 Onde persistir o status online/offline do atendente

**Decisão:** `client_agent_sessions` via RPC `set_agent_status`, chamada ao entrar e ao sair da aba.  
**Razão:** A tabela já existe e tem o design correto (UNIQUE por agent_id = uma sessão ativa). O frontend chama `set_agent_status('online')` no mount do componente de inbox e `set_agent_status('offline')` no unmount (via `useEffect` return). Para lidar com fechamento abrupto (tab close), pode-se adicionar um heartbeat a cada 2 minutos que atualiza `last_seen_at`; o n8n pode considerar agente como offline se `last_seen_at > 5 min`.

### 5.4 Como tratar a janela de 24h do WhatsApp

**Decisão:** Calcular no frontend com base em `last_message_at` da conversa (última mensagem *inbound* do cliente).  
**Razão:** A Meta restringe mensagens fora da janela de 24h a templates aprovados. A lógica é: se a última mensagem do cliente foi há mais de 24h, o campo de texto livre fica bloqueado e aparece o seletor de templates (`client_message_templates`). O `send-message` EF já suporta `message_type: "template"`. A verificação precisa ser na última mensagem `direction = 'inbound'` da conversa.

### 5.5 Bot on/off por conversa vs por canal

**Decisão:** Expor ambos os níveis de forma independente.  
- **Por canal** (ChatbotCanaisPage): `agent_configs.handles_whatsapp/instagram/facebook` — controla se o bot responde mensagens novas chegando naquele canal. Quando desligado, novas conversas chegam direto na fila humana.
- **Por conversa** (OmnichannelContactPanel): `client_channel_conversations.bot_active` — permite que um atendente tome conta de uma conversa específica sem desligar o bot para todos. O n8n verifica esse flag ao receber webhook.

### 5.6 Distribuição automática — onde vive a lógica

**Decisão:** No n8n, consumindo RPCs do Banco A.  
**Razão:** O usuário confirmou que o motor será n8n. As RPCs `get_next_available_agent` e `assign_client_conversation` já estão prontas no Banco A. O workflow n8n (`meta_inbound_client.json`) precisa ser atualizado para, quando `bot_active = false`, chamar `get_next_available_agent` e depois `assign_client_conversation`. Esse workflow ainda não existe na estrutura atual — `meta_inbound_client.json` precisa ser criado/atualizado.

### 5.7 Chat interno (agência) vs chat de atendimento ao cliente final

São dois sistemas **completamente separados**:
- **Chat interno** (`chat_conversations`, `chat_messages`): comunicação entre membros da equipe dentro do CRM. Já funcional com `useChat.ts` e os componentes `ChatPanel`, `MessageThread`, etc.
- **Chat de atendimento** (`client_channel_conversations`, `client_channel_messages`): comunicação com clientes finais via WhatsApp/IG/FB. É o que este módulo precisa construir.

Os componentes do chat interno **não devem ser reutilizados** para o chat de atendimento — os requisitos são diferentes (mídia, templates, timeline de eventos, janela 24h, transfer, etc.).

---

## 6. Próximos Passos Imediatos (ordem de execução)

```
1. Migration 131 — habilitar Realtime nas tabelas de mensagens
2. useOmnichannelInbox.ts — hook real com Realtime + envio via send-message EF
3. OmnichannelInboxPage.tsx — substituição do placeholder MensagensPage
   ├── OmnichannelConversationList.tsx
   ├── OmnichannelMessageThread.tsx
   ├── OmnichannelMessageInput.tsx (com template fallback 24h)
   └── OmnichannelContactPanel.tsx
4. AgentStatusToggle.tsx — presença do atendente
5. OmnichannelHistoryPage.tsx — substituição de MensagensHistoricoPage
6. Expandir ChatbotCanaisPage — toggles bot/atendimento humano por canal
7. n8n workflow meta_inbound_client — lógica de distribuição automática
```

**Estimativa de complexidade:**
- Itens 1–3: Alta (núcleo do módulo, ~5 dias)
- Itens 4–5: Baixa (~1.5 dias)
- Item 6: Média (~1 dia)
- Item 7: Média (~1 dia, depende da URL n8n estar configurada em `organization_integrations`)

**Total estimado:** ~8.5 dias de desenvolvimento para o módulo completo.
