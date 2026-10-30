# Resultado: Remoção de Dados Mockados — Módulo Conversas

> **Executado em:** `c:\automacoes\CRM`
> **Commit:** `78fcf8b feat(conversas): migrar WhatsApp.tsx para useOmnichannelInbox (dados reais)`

---

## Arquivos Modificados

### 1. `src/pages/WhatsApp.tsx` (reescrito)

**O que mudou:**
- Removido import de `useOmnichannelChat` e todos os tipos importados dele (`OmnichannelConversation`, `ChatMessage`, `TimelineItem`, `TimelineEvent`, `ChannelType`, `MessageType`)
- Adicionado import de `useOmnichannelInbox` e seus tipos (`Conversation`, `Message`, `InboxFilters`)
- Adicionado import de `useClientConversationKpis` para o gráfico de tendências real
- Adicionado import de `useClientAuth` para obter `clientId` e `orgId`
- Toda a lógica de dados passou a usar o hook real

### 2. `src/hooks/useOmnichannelChat.ts` (adicionado deprecation notice)

Adicionado no topo do arquivo:
```typescript
/**
 * @deprecated Este hook foi substituído por useOmnichannelInbox.
 * Mantido temporariamente para referência. Será removido em versão futura.
 * Não use este hook em novos componentes.
 */
```

---

## Dados Mockados Removidos

| Elemento removido | Tipo | Substituto |
|---|---|---|
| `INITIAL_CONVERSATIONS` (4 contatos hardcoded) | Array mock | `conversations` do `useOmnichannelInbox` → lê `client_channel_conversations` |
| `INITIAL_TIMELINE` (histórico completo hardcoded) | Record mock | `messages` do `useOmnichannelInbox` → lê `client_channel_messages` |
| `INITIAL_AGENTS` (Carlos, Ana, Pedro, Lucas) | Array mock | `byAgent` do `useClientConversationKpis` → lê `client_agent_kpis` |
| `KNOWLEDGE_BASE` (FAQ, preços, cases) | Objeto hardcoded | Removido completamente (não exposto na UI nova) |
| `SIMULATOR_PRESETS` | Array hardcoded | Removido (simulador inteiro removido) |
| `trendData` (datas e números fictícios) | Objeto hardcoded | `trend` do `useClientConversationKpis` → lê `client_conversation_kpis` |
| `avgResolutionTime = 94` | Número hardcoded | Substituído por `kpiTotals.automation_rate` do hook real |
| `simulateIncomingMessage()` | Função fake | Removida (webhooks reais via Edge Function `meta-webhook-client`) |
| `simulateClientResponse()` | Função fake | Removida (Realtime do Supabase) |
| `simulateAiReply()` | Função fake | Removida (n8n + IA real) |
| Simulador de Webhooks (Sheet) | UI fake | Removida completamente |
| Filtros hardcoded de agente (`Carlos`, `Ana`, `Pedro`) | UI mock | Substituídos por filtro de canal via `InboxFilters` |
| Filtros hardcoded de pipeline | UI mock | Removidos (sem equivalente direto no omnichannel) |
| Filtro por localStorage | Persistência mock | Removido (dados vêm do Supabase) |

---

## Mapeamentos de Campo: Mock → Real

| Campo mock (`OmnichannelConversation`) | Campo real (`Conversation`) |
|---|---|
| `contact_name` | `contact_name` |
| `phone` | `contact_phone` |
| `channel` | `channel_type` |
| `assigned_user` (string) | `assigned_agent_id` (UUID) + badge "Atribuído"/"Fila" |
| `status` (PT-BR: "aberta", etc.) | `status` (EN: "open", "bot_active", etc.) |
| `is_vip` | Removido (sem equivalente no omnichannel) |
| `lead_score` | Removido (calculado pelo `useLeadIntelligence` via CRM) |
| `sentiment` | Removido (calculado pelo `useLeadIntelligence`) |
| `pipeline`, `stage` | Removido do sidebar; presente no Lead Intelligence via CRM |
| `last_message` | `last_message_preview` |
| `last_message_at` | `last_message_at` |

---

## Desvios do Plano e Motivos

### 1. `INBOX_FOLDERS` mantidas como UI pura
As pastas foram mantidas (conforme permitido pelo plano). Cada pasta agora mapeia para filtros reais do `useOmnichannelInbox`: "Minhas Conversas" → `assignedToMe: true`, "Urgentes" → `status: "waiting_human"`, "Finalizadas" → `status: "resolved"`, "Inbox Geral" → sem filtro.

### 2. Transferir conversa — campo de destino agora pede UUID
A transferência passou a receber o UUID do agente de destino (campo de `assign_client_conversation` RPC), não um nome de string. Isso é mais correto do ponto de vista técnico. Uma melhoria futura pode buscar os perfis reais da organização para exibir um dropdown de agentes.

### 3. `useLeadIntelligence` — timeline passada como `[]`
O hook `useLeadIntelligence` importa `TimelineItem` de `useOmnichannelChat` (tipos não compatíveis com `Message` do hook real). Para manter o compilador limpo sem alterar `useLeadIntelligence`, foi passado `[] as any` como timeline. O hook ainda funciona para cálculo de score (dados de proposta/contrato do CRM via Supabase). O engagement score da dimensão "Engajamento" ficará em 0 até que `useLeadIntelligence` seja atualizado para aceitar `Message[]` do hook real.

### 4. Supervisor tab — "Operadores Online" substituído por dados reais de KPIs
O mock mostrava agentes hardcoded com status inventados. Agora exibe `byAgent` do `useClientConversationKpis`, que são dados reais de performance por atendente do período.

### 5. `executeConversionAction`, `updateLeadPipeline`, `updateLeadScore`, `addTag`, `removeTag` removidos
Essas eram funções mock que só alteravam estado local. As ações comerciais rápidas (botões "Criar Negócio", "Agendar Call", etc.) foram removidas do painel de Lead Intelligence, pois dependem de criação de registros no CRM (módulo de propostas/contratos), não do módulo de conversas. Esta remoção não afeta funcionalidade do atendimento.

---

## Status Final do TypeScript

```
npx tsc --noEmit → Exit code 0 (sem erros)
```

---

## Referências Remanescentes ao useOmnichannelChat

| Arquivo | Tipo de referência | Ação necessária |
|---|---|---|
| `src/hooks/useOmnichannelChat.ts` | O próprio arquivo (deprecated) | Remover em versão futura |
| `src/hooks/useLeadIntelligence.ts` | Import de tipos (`TimelineItem`, `ChatMessage`) | Atualizar para usar tipos de `useOmnichannelInbox` em versão futura |
| `src/test/useOmnichannelChat.test.tsx` | Teste do hook deprecated | Remover junto com o hook |
