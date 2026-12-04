# Auditoria: Sistema de Chat/Atendimento do Maestria

**Data:** Julho 2025  
**Escopo:** CRM (`c:\automacoes\CRM`) — Banco A (Maestria/agência)

---

## Sumário Executivo

O Maestria tem a **infraestrutura de banco** pronta para omnichannel multi-atendentes (migrations 104 e 107 aplicadas), mas a **tela de configurações** está incompleta: falta uma seção dedicada para ativar/desativar bot por canal, configurar handoff, atribuição de atendentes e regras de distribuição. A Edge Function `meta-webhook-agency` usa uma chave de webhook errada (`metaInboundAgencyWebhookUrl`) que não existe no `N8nConfig`, quando deveria usar as 3 chaves por canal (`whatsappAgentWebhookUrl`, `instagramAgentWebhookUrl`, `facebookAgentWebhookUrl`) já definidas. A tela "Meu Agente" no C8 Control existe e é funcional mas o equivalente no Maestria **não existe** — não há configuração de system prompt, handoff, ou canais de atendimento para a agência em si.

---

## 1. O que já existe no Maestria para atendimento

### 1.1 Tabelas no Banco A

**Migration 104** (`migrations/104_omnichannel_agency.sql`) criou:

| Tabela | Propósito |
|--------|-----------|
| `whatsapp_conversations` | Expandida com colunas de omnichannel: `channel_type`, `omni_status`, `priority`, `sentiment`, `lead_score`, `assigned_agent_id`, `tags`, SLA, bot context, `handoff_summary` |
| `whatsapp_messages` | Expandida com `sender_type`, `channel_type`, `delivery_status`, `reply_to_id`, `message_type`, `is_bot_response`, `n8n_execution_id` |
| `omni_agents` | Atendentes da agência (profile_id, status online/busy/away/offline, carga atual, max simultâneas, canais que atende) |
| `omni_distribution_rules` | Regras de distribuição de conversas (round_robin, least_busy, manual, broadcast) |
| `omni_handoffs` | Registro de cada transferência com contexto completo (resumo, últimas mensagens, intent_detected) |
| `omni_timeline_events` | Histórico de eventos por conversa (bot_responded, handoff_requested, agent_assigned, etc.) |

**Migration 107** (`migrations/107_multi_agents_c8control.sql`) adicionou:

| Tabela | Propósito |
|--------|-----------|
| `omni_queue_entries` | Fila de espera de conversas aguardando atendente humano (para a agência) |
| `client_agents` | Atendentes dos clientes C8 Control (não da agência) |
| `client_agent_sessions` | Disponibilidade em tempo real dos atendentes C8 Control |
| `client_queue_rules` | Regras de distribuição por cliente C8 Control |
| `client_queue_entries` | Fila de espera para clientes C8 Control |

**Conclusão:** As tabelas `omni_agents`, `omni_queue_entries`, `omni_distribution_rules` **já existem** para a agência. A infraestrutura está pronta.

### 1.2 RPCs existentes

- `get_conversation_summary(p_conversation_id)` — retorna contexto completo para handoff
- `assign_conversation(p_conversation_id, p_agent_id, ...)` — atribui conversa, atualiza carga, cria timeline
- `get_agent_context_by_phone(p_phone_number_id)` — usada pelo n8n para buscar contexto (migration 130)
- `get_next_available_agent(p_client_id, p_channel_type, p_rule_type)` — próximo agente disponível (C8 Control; equivalente para agência não existe como RPC separado)

### 1.3 Páginas no Maestria

| Página | Rota | Estado |
|--------|------|--------|
| `WhatsApp.tsx` | `/whatsapp` | **Fully mock** — dados hardcoded no localStorage. Funcional visualmente mas sem persistência real no banco |
| `MensagensPage.tsx` (C8 Control client) | `/mensagens` | Placeholder estrutural (estado "Fase 3") — sem conexão ao banco ainda |
| `ChatbotAgentePage.tsx` (C8 Control) | `/chatbot/agente` | Implementada mas **limitada** — só salva `bot_active` no `client_ai_settings`. Campos de identidade, tom, objetivo estão desabilitados como "Fase 4" |
| `ChatbotCanaisPage.tsx` (C8 Control) | `/chatbot/canais` | Funcional — exibe status das conexões Meta do cliente |
| `ChatbotConhecimentoPage.tsx` (C8 Control) | `/chatbot/conhecimento` | Base de conhecimento para clientes C8 |
| `HumanAgentPage.tsx` | `/meta-review/human-agent` | Demo estático para revisão Meta — não é tela de uso real |
| `AtendimentoPage.tsx` (C8 Control) | `/atendimento` | Dashboard de KPIs de conversas — exibe métricas, não é caixa de entrada |

### 1.4 Edge Functions

- `meta-webhook-agency` — recebe eventos da Meta, faz lookup via `meta_connections`, persiste em `whatsapp_messages`, dispara n8n
- `meta-webhook-client` — versão para clientes C8 Control, roteia para webhook n8n por canal (`whatsappAgentWebhookUrl`, etc.)

### 1.5 Hooks existentes

- `useOmnichannelChat.ts` — gerencia estado local da página WhatsApp.tsx; **totalmente mockado** com dados no localStorage
- `useWhatsAppSession.ts`, `useWhatsAppTemplates.ts` — hooks de sessão e templates

---

## 2. Campos faltando em N8nConfig para os 3 webhooks da agência

### Problema crítico: inconsistência de chaves

A `meta-webhook-agency` (linha 324) usa:
```typescript
const webhookUrl = (n8nCfg?.config as Record<string, string> | null)?.metaInboundAgencyWebhookUrl;
```

Mas `N8nConfig` em `src/types/settings.ts` define:
```typescript
whatsappAgentWebhookUrl?: string;
instagramAgentWebhookUrl?: string;
facebookAgentWebhookUrl?: string;
```

A chave `metaInboundAgencyWebhookUrl` **não existe** no tipo `N8nConfig` nem no `FIELD_DEFS` do `N8nSection.tsx`. Isso significa que a Edge Function nunca vai encontrar a URL e nunca vai disparar o n8n da agência.

**Correção necessária:** `meta-webhook-agency` deve ler por canal (igual a `meta-webhook-client`):
```typescript
if (event.event_type === 'whatsapp_message')  webhookUrl = cfg.whatsappAgentWebhookUrl;
if (event.event_type === 'instagram_dm' || 'instagram_comment') webhookUrl = cfg.instagramAgentWebhookUrl;
if (event.event_type === 'facebook_dm'  || 'facebook_comment')  webhookUrl = cfg.facebookAgentWebhookUrl;
```

### Campos já presentes (corretos)

Os 3 campos já existem em `N8nConfig` e já aparecem na seção "Chat & Atendimento Omnichannel" do `N8nSection.tsx`:

| Campo | Label | Status |
|-------|-------|--------|
| `whatsappAgentWebhookUrl` | Webhook: WhatsApp Agent | ✅ Definido e exibido na UI |
| `instagramAgentWebhookUrl` | Webhook: Instagram Agent | ✅ Definido e exibido na UI |
| `facebookAgentWebhookUrl` | Webhook: Facebook Agent | ✅ Definido e exibido na UI |

---

## 3. O que precisa ser adicionado na tela de configurações do Maestria

### 3.1 Nova seção: "Atendimento & Chatbot" em `SettingsPage.tsx`

A tela de Configurações do Maestria não tem **nenhuma** seção para:
- Ativar/desativar bot da agência
- Configurar regras de distribuição de conversas (`omni_distribution_rules`)
- Gerenciar atendentes (`omni_agents`)
- Configurar handoff automático

Precisa de um componente `ChatAttendanceSection.tsx` com:

**a) Toggle do bot por canal:**
- WhatsApp Bot: ativo/inativo
- Instagram Bot: ativo/inativo
- Facebook Bot: ativo/inativo

**b) Regras de distribuição:**
- Tipo de distribuição: Round Robin / Menor Carga / Manual
- Auto-atribuição: sim/não
- Tempo de SLA padrão (minutos)
- Horário de atendimento humano (início/fim + dias)

**c) Mensagens automáticas:**
- Mensagem de fila ("Aguardando atendente...")
- Mensagem fora do horário

**d) Configuração de handoff:**
- Palavras-chave que disparam handoff para humano
- Tempo máximo sem resposta humana antes de re-atribuir

### 3.2 Página "Atendimento" no Maestria (equivalente à `WhatsApp.tsx`)

A `WhatsApp.tsx` é **inteiramente mock** (dados hardcoded). Precisa ser conectada ao banco:
- Ler `whatsapp_conversations` com os novos campos de omnichannel (migration 104)
- Usar Supabase Realtime para atualizações em tempo real
- Persistir envio de mensagens em `whatsapp_messages`
- Conectar a `omni_agents` para assignment de conversas

---

## 4. Existência das tabelas omni_agents, omni_agent_sessions e omni_queue_*

| Tabela | Existe? | Onde |
|--------|---------|------|
| `omni_agents` | ✅ Sim | Migration 104, `public.omni_agents` |
| `omni_agent_sessions` | ❌ Não | Não foi criada. A migration 104 tem os campos de sessão diretamente na `omni_agents` (`status`, `current_load`, `last_active_at`) sem tabela separada |
| `omni_queue_entries` | ✅ Sim | Migration 107, `public.omni_queue_entries` |
| `omni_distribution_rules` | ✅ Sim | Migration 104, `public.omni_distribution_rules` |
| `omni_handoffs` | ✅ Sim | Migration 104, `public.omni_handoffs` |
| `omni_timeline_events` | ✅ Sim | Migration 104, `public.omni_timeline_events` |

**Nota:** `omni_agents` combina o papel de "registro de atendente" e "sessão de disponibilidade" em uma tabela só. Se a implementação precisar de múltiplas sessões ou histórico de sessões, seria necessário separar (como foi feito para C8 Control com `client_agent_sessions`).

---

## 5. O que é necessário para multi-atendentes no Maestria

A infraestrutura de banco **já está completa** (migration 104+107). O que falta é o **frontend** e a **lógica de n8n**:

### 5.1 Frontend (Maestria — página WhatsApp.tsx)
- Painel de supervisão: lista de atendentes com status (online/busy/away/offline) via `omni_agents`
- Assignment dropdown conectado ao banco (hoje é mock)
- Filtro "Minhas Conversas" vs "Inbox Geral" usando `assigned_agent_id`
- Atualização de status do atendente (`UPDATE omni_agents SET status = ...`)
- Fila visível: conversas com `omni_status = 'waiting_human'` buscadas de `omni_queue_entries`

### 5.2 RPC faltante para a agência
Existe `get_next_available_agent` para clientes C8 Control (`client_agents`), mas não existe equivalente para a agência usando `omni_agents`. Faltaria:
```sql
CREATE FUNCTION public.get_next_available_omni_agent(
  p_organization_id UUID,
  p_channel_type TEXT DEFAULT 'whatsapp',
  p_rule_type TEXT DEFAULT 'round_robin'
) RETURNS UUID
```

### 5.3 Lógica n8n para a agência
- O workflow n8n da agência precisa chamar `assign_conversation()` quando faz handoff
- Precisa atualizar `omni_agents.current_load` quando atribui/libera conversas
- Precisa registrar eventos em `omni_timeline_events`

---

## 6. Diferenças entre o sistema de chat do Maestria e do C8 Control

| Aspecto | Maestria (Banco A) | C8 Control (Banco B) |
|---------|--------------------|----------------------|
| **Tabela de atendentes** | `omni_agents` (vincula `profile_id` da agência) | `client_agents` (vincula `crm_user_id` do usuário C8) |
| **Sessões de atendente** | Sem tabela separada — status está em `omni_agents` | `client_agent_sessions` separada (mais granular) |
| **Fila de espera** | `omni_queue_entries` | `client_queue_entries` |
| **Regras de distribuição** | `omni_distribution_rules` | `client_queue_rules` |
| **Conversas** | `whatsapp_conversations` (expandida na migration 104) | `client_channel_conversations` |
| **Mensagens** | `whatsapp_messages` (expandida) | `client_channel_messages` |
| **Handoff** | `omni_handoffs` | Campo `handoff_at`, `handoff_summary` na conversa |
| **Timeline** | `omni_timeline_events` | `client_channel_timeline` |
| **RPC de auto-assign** | `assign_conversation()` | `assign_client_conversation()` |
| **RPC próximo agente** | ❌ Não existe | `get_next_available_agent()` |
| **Config do bot** | `client_ai_settings.bot_active` (toggle simples) | `agent_configs` completo (identidade, tom, comportamentos) |
| **Config por canal** | ❌ Não existe na agência | `agent_configs` tem `handles_whatsapp`, `handles_instagram`, etc. + overrides por canal (migration 137) |
| **Página funcional** | `WhatsApp.tsx` — mock total (localStorage) | C8 tem `ChatbotAgentePage`, `ChatbotCanaisPage` — parcialmente funcionais |
| **Webhook n8n** | `meta-webhook-agency` usa chave errada (`metaInboundAgencyWebhookUrl`) | `meta-webhook-client` usa as 3 chaves corretas por canal |

---

## 7. Conclusões e Recomendações

### Crítico (bloqueante para funcionamento)

1. **Corrigir `meta-webhook-agency`**: substituir `metaInboundAgencyWebhookUrl` pela lógica por canal, idêntica a `meta-webhook-client`. Sem isso, o n8n nunca é disparado pela agência.

2. **Criar seção de configurações de Atendimento no Maestria** (`SettingsPage.tsx`): incluir toggle de bot por canal, regras de distribuição, e configurações de handoff — análogas ao que já existe para C8 Control.

### Importante (para paridade com C8 Control)

3. **Criar `get_next_available_omni_agent()` RPC**: equivalente do `get_next_available_agent` para a agência (usa `omni_agents` em vez de `client_agents`).

4. **Separar sessões em `omni_agent_sessions`**: para paridade com `client_agent_sessions` e suporte a histórico de presença por atendente.

5. **Conectar `WhatsApp.tsx` ao banco**: substituir o mock de localStorage por Supabase queries reais em `whatsapp_conversations` e `whatsapp_messages`, com Realtime subscriptions.

6. **Criar tela de configuração "Meu Agente" para a agência**: equivalente à `ChatbotAgentePage.tsx` do C8 Control — configurar `agent_configs` por organização (atualmente só existe por `client_id`), ou criar `agency_agent_configs` separada.

### Desejável (melhorias futuras)

7. **Estender `agent_configs` para o Maestria**: adicionar `organization_id` sem `client_id` para configuração de agente da própria agência (hoje a tabela exige `client_id` NOT NULL).

8. **Implementar `MensagensPage.tsx` no C8 Control**: atualmente é placeholder — conectar ao banco do cliente C8.

---

## Apêndice: Mapeamento de arquivos relevantes

```
src/pages/WhatsApp.tsx                       — Página principal de atendimento do Maestria (mock)
src/hooks/useOmnichannelChat.ts              — Hook de estado local (mock — localStorage)
src/components/settings/N8nSection.tsx       — Configurações n8n (3 webhooks de chat já existem)
src/types/settings.ts                        — N8nConfig (whatsappAgentWebhookUrl, etc.)
src/pages/SettingsPage.tsx                   — Tela de configurações (sem seção de atendimento)
src/pages/public-dashboard/ChatbotAgentePage.tsx   — Meu Agente (C8 Control) — só bot_active funcional
src/pages/public-dashboard/MensagensPage.tsx       — Mensagens (C8 Control) — placeholder
supabase/functions/meta-webhook-agency/index.ts    — EF da agência (bug: chave errada)
supabase/functions/meta-webhook-client/index.ts    — EF do cliente (funcional, chaves corretas)
migrations/104_omnichannel_agency.sql        — Tabelas omni_agents, omni_handoffs, omni_timeline, etc.
migrations/107_multi_agents_c8control.sql    — omni_queue_entries, client_agents, etc.
migrations/106_agent_configs_knowledge_base.sql    — agent_configs, FAQs, políticas, serviços
migrations/130_agent_webhook_context.sql     — get_agent_context_by_phone (para n8n)
migrations/132_agent_channel_config_rpcs.sql — ensure_client_agent, get/upsert_agent_channel_config
migrations/137_agent_configs_channel_overrides.sql — Overrides de canal (whatsapp_tone, etc.)
```
