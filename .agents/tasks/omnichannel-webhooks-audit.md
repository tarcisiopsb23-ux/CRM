# Omnichannel Webhooks Audit
**Data:** 2025-07  
**Scope:** C8 Control inbox actions + Maestria attendance webhook gaps

---

## Resumo executivo

**C8 Control:** Das 6 ações investigadas, 3 têm implementação real, 2 são funcionalmente incompletas (sem disparo de webhook para o n8n), e 1 é um placeholder explícito. Nenhuma ação do frontend dispara webhook de automação para o n8n — o hook `useOmnichannelInbox` só escreve no banco via RPC/PostgREST; não existe chamada a `dispatch-webhook` ou a qualquer URL de automação.

**Maestria:** A EF `meta-webhook-agency` já despacha eventos de *mensagem inbound* para os 3 webhooks n8n de canal (WhatsApp/Instagram/Facebook). Mas **nenhum** dos 5 webhooks de eventos de atendimento (handoff, resolução, transferência, mensagem outbound, fila sem atendente) está implementado. O único campo do tipo "webhook de atendimento" em `N8nConfig` são os 3 URLs de agente de canal — que recebem mensagens inbound, não eventos de ciclo de vida do atendimento.

---

## Ponto 1 — Estado das ações no C8 Control

Fontes lidas: `src/hooks/useOmnichannelInbox.ts`, `src/pages/public-dashboard/OmnichannelInboxPage.tsx`, `supabase/functions/send-message/index.ts`, `migrations/107_multi_agents_c8control.sql`.

### 1.1 Envio de mensagem

**Estado: FUNCIONAL — sem webhook de automação**

`OmnichannelInboxPage.tsx` → `handleSend()` → `sendMessage()` (hook) → `fetch(VITE_SUPABASE_URL/functions/v1/send-message)`.

A EF `send-message` (linha 245–260 do arquivo):
- Envia via Meta Graph API (WhatsApp/Instagram/Facebook)
- Persiste a mensagem em `client_channel_messages` (`sender_type: "human"`)
- **Não dispara nenhum webhook n8n de saída**

Não há chamada a `dispatch-webhook` nem a `whatsappAgentWebhookUrl` / qualquer URL de atendimento. Se o n8n precisar processar mensagens enviadas por humanos (log de CRM, métricas, etc.), não há como — o evento nunca chega ao n8n.

### 1.2 Assumir conversa

**Estado: FUNCIONAL (parcial) — sem webhook de automação**

`assignConversation(conversationId, agentId)` → `supabase.rpc("assign_client_conversation", ...)`.

A RPC `assign_client_conversation` (migration 107):
- Atualiza `client_channel_conversations` (status → `human_active`, `bot_active → false`)
- Remove da fila (`client_queue_entries`)
- Insere registro de timeline (`handoff_accepted` ou `agent_assigned`)
- Incrementa/decrementa `client_agent_sessions.current_load`
- **Não dispara webhook externo**

Na `OmnichannelInboxPage`, o botão **"Assumir"** não aparece explicitamente na UI atual — a lógica de assumir conversa existe no hook mas não está exposta como botão na coluna central/esquerda. O Realtime de conversas vai atualizar o `assigned_agent_id` via subscrição.

### 1.3 Transferir conversa

**Estado: PLACEHOLDER EXPLÍCITO**

Código em `OmnichannelInboxPage.tsx` (linha ~490):
```tsx
<Button onClick={() => toast.info("Transferência de conversa estará disponível em breve.")}>
  Transferir
</Button>
```

O hook `useOmnichannelInbox.ts` tem `transferConversation()` implementado (chama `assign_client_conversation` com `p_from_bot: false`), mas o botão na UI só mostra um toast. **Nenhum webhook é disparado.**

### 1.4 Resolver conversa

**Estado: FUNCIONAL — sem webhook de automação**

`resolveConversation(conversationId)` → `supabase.from("client_channel_conversations").update({ status: "resolved", resolved_at: ... })`.

Implementação real — escreve diretamente no banco. O Realtime propaga. Porém **nenhum webhook é disparado** para o n8n. Pós-atendimento (pesquisa de satisfação, atualização de CRM, relatórios) precisa de webhook e não existe.

### 1.5 Toggle bot on/off por conversa

**Estado: FUNCIONAL — sem webhook de automação**

Dois pontos de ativação na UI:
1. Header da coluna central: `<Switch checked={conv.bot_active} onCheckedChange={(v) => onToggleBot(v)} />`
2. Painel direito: segunda `<Switch>` com `onCheckedChange={onToggleBot}` (redundância intencional)

Ambos chamam `handleToggleBot()` → `toggleBotForConversation()` → `supabase.from("client_channel_conversations").update({ bot_active: botActive })`.

Escreve no banco. O `meta-webhook-client` lê `bot_active` ao receber próxima mensagem inbound — portanto o toggle tem efeito real na próxima mensagem. **Nenhum webhook de notificação é disparado no ato do toggle.**

### 1.6 Handoff bot → humano

**Estado: APENAS NO N8N — o frontend não o detecta**

Não existe lógica de detecção de handoff no frontend do C8 Control. A EF `meta-webhook-client` despacha *todas* as mensagens inbound para o webhook n8n do canal (WhatsApp/Instagram/Facebook). Cabe ao fluxo n8n:
- Verificar se a mensagem contém palavras-chave de handoff (lista em `client_queue_rules.handoff_keywords`, lida via RPC `get_client_attendance_config`)
- Chamar `assign_client_conversation` via a API do Supabase para mudar o status

O frontend reage via Realtime — quando o status da conversa muda para `human_active`, a UI atualiza automaticamente. **Correto por design**, mas depende 100% do n8n estar configurado corretamente.

---

## Tabela-resumo — C8 Control

| Ação | Implementação | Webhook n8n disparado? |
|------|--------------|------------------------|
| Envio de mensagem | ✅ Funcional (EF send-message + Graph API) | ❌ Não |
| Assumir conversa | ✅ RPC funcional / ⚠️ Botão não exposto na UI | ❌ Não |
| Transferir conversa | ⚠️ Hook pronto, botão é placeholder | ❌ Não |
| Resolver conversa | ✅ Funcional (UPDATE direto) | ❌ Não |
| Toggle bot por conversa | ✅ Funcional (dois pontos na UI) | ❌ Não |
| Handoff bot→humano | ✅ Processado no n8n via inbound | N/A — é tarefa do n8n |

---

## Ponto 2 — Webhooks de atendimento necessários no Maestria

Fontes lidas: `src/components/settings/ChatAttendanceSection.tsx`, `src/types/settings.ts` (`N8nConfig`), `supabase/functions/meta-webhook-agency/index.ts`, `supabase/functions/meta-webhook-client/index.ts`.

### Estado atual dos webhooks de atendimento

A `N8nConfig` (em `settings.ts`) tem exatamente 3 campos de webhook de chat:
```typescript
whatsappAgentWebhookUrl?: string;   // URL do workflow n8n_whatsapp_agent
instagramAgentWebhookUrl?: string;  // URL do workflow n8n_instagram_agent
facebookAgentWebhookUrl?: string;   // URL do workflow n8n_facebook_agent
```

Esses 3 campos recebem **mensagens inbound** (cliente → bot). São disparados por:
- `meta-webhook-agency/index.ts` — para mensagens inbound da agência
- `meta-webhook-client/index.ts` — para mensagens inbound dos clientes C8

**Nenhum dos webhooks de eventos de ciclo de vida do atendimento existe.**

### Análise dos 6 webhooks solicitados

#### 1. Handoff bot → humano
**Existe?** ❌ Não  
**Quem deveria disparar:** O n8n (após detectar keyword de handoff) ou o frontend ao confirmar handoff, chamaria um webhook de notificação para alertar atendentes disponíveis.  
**Impacto da ausência:** Atendentes não recebem notificação push quando um cliente solicita humano — dependem do Realtime da UI estar aberta.

#### 2. Nova mensagem na fila (sem atendente)
**Existe?** ❌ Não  
**Quem deveria disparar:** `meta-webhook-agency` ou `meta-webhook-client` ao criar conversa com `status: "waiting_human"`, antes ou depois de despachar para o agente n8n.  
**Impacto da ausência:** Sem notificação automática quando conversa entra na fila humana. Necessário para o timer de fallback (`fallback_assign_after_mins`) poder ser disparado pelo n8n.

#### 3. Atribuição automática / fallback round-robin
**Existe?** ❌ Não  
**Quem deveria disparar:** Um job periódico ou trigger no banco após `fallback_assign_after_mins` expirar, chamando um webhook n8n para executar `get_next_available_omni_agent` + `assign_client_conversation`.  
**Impacto da ausência:** O campo `fallback_assign_after_mins` está configurável na UI (`ChatAttendanceSection`) mas o mecanismo de disparo do fallback não existe. O campo é dado morto.

#### 4. Mensagem enviada por humano (outbound)
**Existe?** ❌ Não  
**Quem deveria disparar:** A EF `send-message` após persistir em `client_channel_messages` (quando `client_id` presente), ou `whatsapp_messages` (agência).  
**Impacto da ausência:** n8n não consegue fazer log de atendimento, CRM sync, ou análise de qualidade de resposta.

#### 5. Conversa resolvida
**Existe?** ❌ Não  
**Quem deveria disparar:** EF ou trigger de banco ao `status = 'resolved'` em `client_channel_conversations`.  
**Impacto da ausência:** Pós-atendimento automático (pesquisa CSAT, atualização de CRM, relatório) não funciona.

#### 6. Transferência entre atendentes
**Existe?** ❌ Não  
**Quem deveria disparar:** O frontend ao confirmar transferência, após chamar `assign_client_conversation`.  
**Impacto da ausência:** Atendente receptor não recebe notificação push/email sobre nova conversa atribuída.

---

## Recomendações de implementação

### Maestria — onde adicionar cada webhook

#### Opção A: Campos na N8nConfig (settings.ts) — recomendado para simplicidade

Adicionar em `N8nConfig`:
```typescript
// Webhooks de ciclo de vida do atendimento omnichannel
omniHandoffWebhookUrl?: string;       // bot → humano (notificar atendentes)
omniQueueWebhookUrl?: string;         // nova conversa na fila humana
omniFallbackWebhookUrl?: string;      // fallback round-robin expirou
omniOutboundWebhookUrl?: string;      // atendente enviou mensagem
omniResolvedWebhookUrl?: string;      // conversa resolvida
omniTransferWebhookUrl?: string;      // conversa transferida entre atendentes
```

Configurados no mesmo bloco "Chat & Atendimento Omnichannel" da `ChatAttendanceSection.tsx`.

**Justificativa:** Segue o padrão já estabelecido para os 3 URLs de agente de canal. Evita criar nova seção de configuração e novo tipo de integração.

#### Opção B: Seção separada em ChatAttendanceSection (subseção "Automações de Atendimento")
Para melhor UX/separação visual, manter as 3 URLs de canal no bloco atual e criar subseção nova "Automações de Atendimento" com os 6 campos acima.

**Recomendação:** Opção A para os 3 campos mais críticos (handoff, queue, resolved). Opção B quando todos os 6 forem implementados.

### C8 Control — mudanças de código necessárias

#### Prioridade 1 — Ação mais crítica: disparo de webhook ao resolver conversa

Em `useOmnichannelInbox.ts`, função `resolveConversation`:
```typescript
const resolveConversation = useCallback(async (conversationId: string) => {
  // ... UPDATE existente ...
  // ADICIONAR: chamar supabase.functions.invoke("dispatch-webhook", { event: "conversation.resolved", data: { conversationId, ... } })
}, [clientId]);
```

A EF `dispatch-webhook` já existe e tem a lógica de HMAC + entrega. Basta chamá-la.

#### Prioridade 2 — Botão "Transferir" (hoje placeholder)

Substituir `toast.info(...)` por modal de seleção de agente + chamada real a `transferConversation()`. Após confirmação:
```typescript
await transferConversation(conversationId, selectedAgentId, reason);
// ADICIONAR: disparo de webhook "conversation.transferred"
```

#### Prioridade 3 — Disparo na EF send-message ao enviar mensagem por humano

Em `supabase/functions/send-message/index.ts`, após `await admin.from(msgTable).insert(insertData)` (linha ~260), adicionar chamada fire-and-forget ao webhook `omniOutboundWebhookUrl` se `client_id` presente.

#### Prioridade 4 — Toggle bot: notificação ao desativar o bot

No `useOmnichannelInbox.ts`, função `toggleBotForConversation`, quando `botActive = false` (bot desativado = handoff manual), disparar webhook de handoff.

#### Prioridade 5 — Mecanismo de fallback round-robin

O campo `fallback_assign_after_mins` já existe em `omni_distribution_rules` e `client_queue_rules`. Falta:
1. Um Supabase Cron Job ou trigger de banco que detecte conversas em `waiting_human` há mais de N minutos
2. Ou: `meta-webhook-client` ao criar conversa `waiting_human` dispara `omniFallbackWebhookUrl` com delay no payload para o n8n agendar internamente

---

## Resumo das lacunas por sistema

| Sistema | Lacuna | Criticidade |
|---------|--------|-------------|
| C8 Control | Botão "Transferir" é placeholder | Alta |
| C8 Control | Resolver conversa não dispara webhook | Alta |
| C8 Control | Envio de mensagem não notifica n8n | Média |
| C8 Control | Botão "Assumir" não está exposto na UI | Média |
| C8 Control | Toggle bot não dispara notificação | Baixa |
| Maestria | Nenhum webhook de ciclo de vida (handoff/resolve/transfer/queue) | Alta |
| Maestria | `fallback_assign_after_mins` configurável mas sem mecanismo de disparo | Alta |
| Maestria | `N8nConfig` sem campos para webhooks de atendimento | Alta |
| Maestria | `ChatAttendanceSection` sem campos de URL para automações | Alta |
