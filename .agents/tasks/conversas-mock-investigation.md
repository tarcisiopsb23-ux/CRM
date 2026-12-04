# Investigação: Módulo Conversas — Dados Mockados e Integração Real

> **Investigação realizada em:** `c:\automacoes\CRM` (Maestr.IA CRM) e `c:\automacoes\C8 Control`
> **Objetivo:** Mapear todos os dados mockados no módulo de conversas do CRM e documentar como o C8 Control implementa o fluxo real de mensagens/webhooks da Meta, para que o CRM possa ser conectado aos dados reais.

---

## Resumo Executivo

O CRM tem **dois sistemas de conversas completamente distintos**:

1. **Chat Interno** (`useChat` + tabelas `chat_conversations`) — **já conectado a dados reais** via Supabase. Funciona para mensagens entre colaboradores da agência.
2. **Omnichannel de Atendimento** (`useOmnichannelChat` + página `WhatsApp.tsx`) — **100% mockado**. Conversas, mensagens, agentes e toda a lógica estão em memória/localStorage sem nenhuma leitura de banco real.

O C8 Control já possui o hook substituto correto: `useOmnichannelInbox.ts`, que lê as tabelas `client_channel_*` do Supabase com Realtime e envia mensagens pela Edge Function `send-message`. Esse hook **já existe no CRM também** mas **não está sendo usado** pela página `WhatsApp.tsx`.

O fluxo real completo já existe no C8 Control. O CRM precisa **trocar um import** e **adaptar a UI** para consumir `useOmnichannelInbox` em vez de `useOmnichannelChat`.

---

## 1. Dados Mockados no Módulo Conversas do CRM

### 1.1 Arquivo Principal do Mock

**`c:\automacoes\CRM\src\hooks\useOmnichannelChat.ts`** — arquivo de ~900 linhas.

Este é o centro do problema. Contém:

| Elemento | Detalhes |
|---|---|
| `INITIAL_CONVERSATIONS` (array) | 4 conversas hardcoded: "Thiago Silva" (WhatsApp), "Mariana Costa" (Instagram), "Roberto Ramos" (Messenger), "Fernanda Souza" (WhatsApp) |
| `INITIAL_TIMELINE` (Record) | Histórico completo de mensagens para cada uma das 4 conversas — incluindo mensagens, eventos de sistema, whispers e notas internas — todos hardcoded |
| `INITIAL_AGENTS` (array) | 4 agentes mockados: Carlos, Ana, Pedro, Lucas — com status, contadores e métricas inventados |
| Persistência em `localStorage` | Chaves `c8_omnichannel_conversations` e `c8_omnichannel_timeline` — dados ficam no browser, não no banco |
| `simulateClientResponse()` | Função que, ao enviar uma mensagem, gera uma resposta automática hardcoded ("Entendido! Fico aguardando...") após 3 segundos |
| `simulateAiReply()` | Simula resposta da IA com lógica `if/else` embutida no frontend, sem chamar nenhuma API real |
| `simulateIncomingMessage()` | Cria conversas novas em memória — não persiste no banco, não passa pelo webhook |

**Linhas críticas do mock (início do arquivo):**
```typescript
// Initial Mock Data
const INITIAL_CONVERSATIONS: OmnichannelConversation[] = [
  { id: "conv-1", contact_name: "Thiago Silva", ... }
  // ...
];

const INITIAL_TIMELINE: Record<string, TimelineItem[]> = {
  "conv-1": [ /* histórico completo hardcoded */ ]
};

const INITIAL_AGENTS: AgentState[] = [
  { name: "Carlos", role: "Closer Comercial", status: "online", ... }
];
```

O mesmo arquivo `useOmnichannelChat.ts` existe no C8 Control (`c:\automacoes\C8 Control\src\hooks\useOmnichannelChat.ts`) e é **idêntico** — ambos os projetos têm o mock e nenhum dos dois usa esse hook para dados reais.

### 1.2 Página que Consome o Mock

**`c:\automacoes\CRM\src\pages\WhatsApp.tsx`** — página "Conversas" do CRM (91.918 bytes).

```typescript
// Linha 1 da página:
import { useOmnichannelChat, ... } from "@/hooks/useOmnichannelChat";
// ...
const { conversations, activeTimeline, sendMessage, simulateIncomingMessage, ... } = useOmnichannelChat();
```

A página importa diretamente `useOmnichannelChat` e usa todas as funções mockadas, incluindo o simulador de webhook ("Simulador" button) que não dispara webhooks reais.

Dados também hardcoded dentro da página `WhatsApp.tsx`:
- `KNOWLEDGE_BASE` — base de conhecimento falsa (FAQ, preços, cases)
- `INBOX_FOLDERS` — lista de pastas estática
- `SIMULATOR_PRESETS` — presets do simulador com nomes e telefones inventados
- `trendData` — gráfico de tendências com dados completamente fictícios (objeto literal com datas e números)
- `avgResolutionTime = 94` — tempo médio de resolução hardcoded

### 1.3 Componentes de Dashboard com Dados Mockados

**`c:\automacoes\CRM\src\components\dashboard\PendingConversations.tsx`** e **`PendingConversationsWidget.tsx`** — renderizam contagens de conversas pendentes. Ainda não investigados em detalhe, mas provavelmente usam mock ou leem de `client_conversation_kpis` (tabela de KPIs que também pode ter dados enviados pelo n8n).

**`c:\automacoes\CRM\src\components\whatsapp\ConversationKpiDashboard.tsx`** — dashboard de KPIs de conversas. Usa `useClientConversationKpis.ts` que lê a tabela `client_conversation_kpis` — **esta parte já usa dados reais**.

### 1.4 O que NÃO está mockado no CRM

- **Chat Interno** (`useChat.ts`): usa tabelas `chat_conversations`, `chat_messages`, `chat_participants`, `chat_read_receipts` — completamente real.
- **Configurações de Atendimento** (`ChatAttendanceSection.tsx`): lê e grava em `omni_distribution_rules` — real.
- **KPIs de conversas** (`useClientConversationKpis.ts`): lê `client_conversation_kpis` — real.
- **Meta Connections** (`useMetaConnections.ts`): lê `meta_connections_safe` view, gerencia tokens via Edge Functions — real.

---

## 2. Como o C8 Control Implementa o Fluxo Real

### 2.1 Arquitetura Geral

O C8 Control tem dois lados de conversas:

| Lado | Tabelas | Para quem |
|---|---|---|
| **Agência** | `whatsapp_contacts`, `whatsapp_conversations`, `whatsapp_messages`, `omni_contacts`, `omni_conversations`, `omni_messages` | Conversas da própria agência com seus contatos |
| **Cliente** | `client_channel_contacts`, `client_contact_identities`, `client_channel_conversations`, `client_channel_messages`, `client_channel_events` | Conversas dos clientes (tenants) gerenciadas pelo C8 Control |

Para o CRM (que é a agência), o lado relevante é o **lado cliente**: cada agência que usa o C8 Control é um "cliente", e suas conversas ficam nas tabelas `client_channel_*`.

### 2.2 Como as Meta Connections são Configuradas por Agência

A Meta Connection é o elo entre um ativo da Meta (página do Facebook, conta do Instagram, WABA do WhatsApp) e uma organização no banco.

**Tabela:** `meta_connections` (view segura: `meta_connections_safe`)

**Campos principais:**
```sql
id                          -- UUID da conexão
organization_id             -- qual organização (agência) possui esta conexão
client_id                   -- NULL = conexão global da agência; preenchido = específico de um cliente
use_agency_token            -- true = usa o System User Token da agência
provider                    -- "facebook" | "instagram" | "whatsapp" | "meta_multi"
connection_method           -- "oauth" | "manual" | "embedded_signup"
status                      -- "active" | "inactive" | "expired" | "error" | ...
facebook_page_id            -- ID da página do Facebook
instagram_account_id        -- ID da conta do Instagram
waba_id                     -- WhatsApp Business Account ID
whatsapp_phone_number_id    -- ID do número de telefone no WABA
access_token_encrypted      -- token criptografado com AES-GCM (nunca exposto)
```

**Fluxo de criação de uma Meta Connection:**

**Opção A — OAuth automatico:**
1. Usuário clica "Conectar automaticamente" em `MetaConnectionsList.tsx`
2. Inicia fluxo OAuth Meta via `initiateMetaOAuth()` em `src/lib/oauth.ts`
3. Meta redireciona de volta com `code`; Edge Function `oauth-exchange` troca pelo access token
4. Token é criptografado (AES-GCM, `CRYPTO_SECRET`) e armazenado em `meta_connections`

**Opção B — Manual (System User Token da agência):**
1. Owner/admin vai em Configurações → `AgencyMetaTokenSection.tsx`
2. Insere o System User Token da agência (obtido no Business Manager da Meta)
3. Token é enviado para Edge Function `meta-manual-connect` com `action: "set_agency_token"`
4. Armazenado em `organization_meta_credentials` (criptografado)
5. Ao criar conexão manual: `MetaManualConnectModal.tsx` → Edge Function `meta-manual-connect` com `action: "create"` e `use_agency_token: true`
6. Conexão criada sem token próprio — usa o token da agência

**Por que isso importa para o CRM:**
O CRM (Maestr.IA) é a **agência**. Cada cliente seu que quer atendimento omnichannel precisa de uma `meta_connection` vinculada ao `organization_id` da agência **e** ao `client_id` do cliente. Ou, se o CRM for gerenciar as conversas da própria agência, basta a conexão vinculada ao `organization_id`.

### 2.3 Como os Webhooks de Conversas são Recebidos e Processados

Há **dois webhooks** separados:

#### `meta-webhook-agency` — para conversas da agência
URL: `https://<project>.supabase.co/functions/v1/meta-webhook-agency`

Fluxo:
1. Meta envia POST para esta URL quando chega mensagem para qualquer ativo registrado
2. Valida assinatura HMAC-SHA256 (`META_APP_SECRET`)
3. Normaliza o payload: extrai `sender_id`, `sender_phone`, `content`, `media_url`
4. Faz lookup em `meta_connections` pelo `page_id` / `waba_id` / `instagram_account_id` → obtém `organization_id`
5. Busca ou cria contato em `whatsapp_contacts` (para WhatsApp) — chama `process_incoming_whatsapp_message` RPC
6. Persiste mensagem em `whatsapp_messages` (deduplicação por `external_id`)
7. Dispara webhook n8n da organização (campo `metaInboundAgencyWebhookUrl` em `organization_integrations`) — **assíncrono, não bloqueia**
8. Retorna `200` imediatamente (Meta exige resposta em < 20s)

#### `meta-webhook-client` — para conversas dos clientes
URL: `https://<project>.supabase.co/functions/v1/meta-webhook-client`

Fluxo completo (mais robusto):
1. Validação HMAC igual
2. Normaliza payload (suporta WhatsApp, Instagram DM, Facebook DM, comentários)
3. Lookup em `meta_connections` pelo asset → obtém `organization_id`
4. Busca `client_id` pelo `organization_id` na tabela `clients`
5. **Idempotência**: verifica `client_channel_events` para evitar reprocessamento
6. Registra evento em `client_channel_events` (status: `pending` → `processed`)
7. Upsert de contato via RPC `upsert_client_contact_identity` → tabela `client_channel_contacts` + `client_contact_identities`
8. Upsert de contato unificado via `upsert_omni_contact_identity` (para histórico agência+cliente)
9. Busca ou cria conversa ativa em `client_channel_conversations`
10. Persiste mensagem em `client_channel_messages`
11. Dispara webhook n8n específico do canal (`whatsappAgentWebhookUrl`, `instagramAgentWebhookUrl`, `facebookAgentWebhookUrl`)
12. Retorna `200`

### 2.4 Fluxo Completo: Meta → Webhook → Banco → UI

```
[Meta API]
    │
    │ POST (evento: nova mensagem recebida)
    ▼
[Edge Function: meta-webhook-client ou meta-webhook-agency]
    │
    ├── Valida HMAC-SHA256
    ├── Normaliza payload
    ├── Lookup meta_connections → organization_id + client_id
    ├── Idempotência (client_channel_events)
    ├── Upsert contato (client_channel_contacts + client_contact_identities)
    ├── Cria/atualiza conversa (client_channel_conversations)
    ├── Persiste mensagem (client_channel_messages)
    └── Dispara webhook n8n (fire-and-forget)
         │
         ▼
    [n8n Workflow do cliente]
         ├── Roda automações (IA, respostas automáticas, etc.)
         └── Chama Edge Function send-message para responder
              │
              ▼
         [send-message Edge Function]
              ├── Resolve token via meta-credential-provider
              └── POST para Meta Graph API
                   └── Mensagem enviada ao cliente

[Supabase Realtime]
    │
    │ Subscription: INSERT em client_channel_messages
    │              UPDATE em client_channel_conversations
    ▼
[Frontend: useOmnichannelInbox.ts]
    │
    ├── Atualiza lista de conversas em tempo real
    ├── Adiciona nova mensagem ao thread ativo
    └── Renderiza na UI (WhatsApp.tsx ou componente de inbox)
```

### 2.5 Tabelas de Banco Relevantes no C8 Control

| Tabela | Propósito |
|---|---|
| `meta_connections` | Conexões Meta por organização/cliente. Armazena IDs dos ativos (page_id, waba_id, etc.) e token criptografado |
| `organization_meta_credentials` | Token da agência (System User Token). Uma por organização |
| `meta_connections_safe` | View que omite tokens — usada pelo frontend |
| `client_channel_contacts` | Contatos externos (clientes finais) por `client_id` |
| `client_contact_identities` | Identidade de canal: `(contact_id, channel_type, external_user_id)` |
| `client_channel_conversations` | Conversas ativas. Status: open, bot_active, waiting_human, human_active, resolved, closed |
| `client_channel_messages` | Mensagens persistidas. `direction`: inbound/outbound; `sender_type`: customer/human/bot/system |
| `client_channel_events` | Log de eventos recebidos da Meta (para idempotência e auditoria) |
| `omni_distribution_rules` | Regras de atribuição, horários de atendimento, handoff keywords |
| `organization_integrations` | Configurações de integrações por organização (n8n webhook URLs, etc.) |

### 2.6 Como o Hook Real Funciona (useOmnichannelInbox)

**`c:\automacoes\CRM\src\hooks\useOmnichannelInbox.ts`** — este hook **já existe no CRM** (não apenas no C8 Control).

Ele:
- Lê conversas de `client_channel_conversations` com filtros (canal, status, assignedToMe, busca)
- Assina Realtime para INSERT/UPDATE em `client_channel_conversations` e `client_channel_messages`
- Carrega mensagens com paginação por cursor (30 por página)
- Envia mensagens via Edge Function `send-message` (autenticado com token de sessão do cliente)
- Gerencia status do agente via `set_agent_status` RPC
- Atribui/transfere conversas via `assign_client_conversation` RPC
- Resolve conversas via `resolve_conversation` RPC
- Controla bot por conversa (`toggleBotForConversation`)

**A diferença crítica:** `useOmnichannelChat` usa `useState` + `localStorage`. `useOmnichannelInbox` usa Supabase queries + Realtime subscriptions.

---

## 3. Comparação: O que precisa ser conectado ao real

### 3.1 Mapeamento: Mock → Real

| Elemento mockado (CRM) | Substituto real (já existe) |
|---|---|
| `useOmnichannelChat` em `WhatsApp.tsx` | `useOmnichannelInbox` (já em `src/hooks/useOmnichannelInbox.ts`) |
| `INITIAL_CONVERSATIONS` hardcoded | `client_channel_conversations` (Supabase) lido por `fetchConversations()` |
| `INITIAL_TIMELINE` hardcoded | `client_channel_messages` (Supabase) lido por `fetchMessages()` |
| `INITIAL_AGENTS` hardcoded | `profiles` table + `set_agent_status` RPC |
| `sendMessage()` (localStorage) | `sendMessage()` do `useOmnichannelInbox` → Edge Function `send-message` → Meta Graph API |
| `simulateIncomingMessage()` | Edge Function `meta-webhook-client` (chamada pela Meta, não pelo frontend) |
| `simulateClientResponse()` | Realtime subscription em `client_channel_messages` |
| `KNOWLEDGE_BASE` hardcoded | n8n + base de conhecimento real do cliente |
| `trendData` hardcoded | `client_conversation_kpis` (já existe!) |
| Filtros de agente estáticos ("Carlos", "Ana") | `profiles` da organização com role = agente |
| Pastas estáticas ("Inbox Geral") | `filters` do `useOmnichannelInbox` (channel, status, assignedToMe) |

### 3.2 Arquivos que Precisam ser Modificados

**Prioridade Alta (bloqueiam funcionamento real):**

1. **`src/pages/WhatsApp.tsx`** — Substituir import de `useOmnichannelChat` por `useOmnichannelInbox`. Adaptar interface para usar os tipos `Conversation` e `Message` (em vez de `OmnichannelConversation` e `ChatMessage`). Remover `KNOWLEDGE_BASE`, `trendData`, `SIMULATOR_PRESETS` e `simulateIncomingMessage` — ou isolá-los em um modo de demonstração.

2. **`src/hooks/useOmnichannelChat.ts`** — O arquivo inteiro pode ser aposentado. Não deletar ainda; manter com deprecation notice até a migração de `WhatsApp.tsx` estar completa.

**Prioridade Média (melhoram a experiência mas não bloqueiam):**

3. **`src/pages/WhatsApp.tsx`** — Remover `trendData` hardcoded e conectar ao hook `useClientConversationKpis` (que já existe e lê `client_conversation_kpis`).

4. **`src/pages/WhatsApp.tsx`** — Filtros de agente: substituir a lista estática ["Carlos", "Ana", "Pedro"] por uma query de `profiles` filtradas por `organization_id` e role de atendente.

**Prioridade Baixa (configuração de infra):**

5. **Supabase Dashboard** — Configurar as variáveis de ambiente `META_APP_SECRET`, `META_VERIFY_TOKEN`, `CRYPTO_SECRET` para as Edge Functions `meta-webhook-agency` e `meta-webhook-client`.

6. **Meta for Developers** — Registrar a URL `https://<project>.supabase.co/functions/v1/meta-webhook-agency` como webhook no App da Meta. Configurar subscription para `messages` no WhatsApp e `messaging` no Instagram/Facebook.

7. **`organization_integrations`** — Cadastrar a URL do webhook n8n (`metaInboundAgencyWebhookUrl`) na tabela para que o webhook da Meta saiba para onde disparar as automações.

---

## 4. Como a Meta Connection Funciona por Agência — Explicação Detalhada

### 4.1 Conceito: Uma Agência, Múltiplas Conexões

Uma "agência" (uma linha em `organizations`) pode ter várias `meta_connections`. Cada conexão representa **um ativo da Meta**: uma página do Facebook, uma conta do Instagram, ou um número de WhatsApp Business.

```
organizations (agência)
    │
    ├── meta_connections (WhatsApp Business - Número +55 11 9xxxx)
    │       waba_id = "xxx"
    │       whatsapp_phone_number_id = "yyy"
    │       status = "active"
    │       use_agency_token = true   ← usa System User Token da agência
    │
    ├── meta_connections (Instagram - @agencia_oficial)
    │       instagram_account_id = "zzz"
    │       status = "active"
    │       use_agency_token = true
    │
    └── meta_connections (Facebook - Página da Agência)
            facebook_page_id = "aaa"
            status = "active"
            access_token_encrypted = "..."  ← token próprio da página
```

### 4.2 Dois Modelos de Token

**Modelo 1 — Token próprio da agência (System User Token):**
- A agência cria um System User no Meta Business Manager
- Concede acesso a todos os ativos dos clientes a esse System User
- Armazena o token em `organization_meta_credentials`
- Todas as conexões com `use_agency_token = true` usam esse único token
- **Vantagem:** Token não expira (System User Tokens são de longa duração)
- **Requer:** A agência ter acesso de admin ao Business Manager dos clientes

**Modelo 2 — Token do próprio ativo (Page Access Token):**
- Cada `meta_connection` tem seu próprio `access_token_encrypted`
- Obtido via OAuth (o usuário faz login com a conta da Meta)
- **Vantagem:** Mais simples para clientes com BM próprio
- **Desvantagem:** Tokens de usuário expiram em ~60 dias

### 4.3 Como o Webhook da Meta sabe para qual Organização Rotear

O webhook da Meta recebe **todos** os eventos de **todos** os ativos do App. A Edge Function faz o roteamento assim:

```typescript
// Em meta-webhook-agency/index.ts:
const { data: conn } = await admin
  .from("meta_connections")
  .select("organization_id, id")
  .eq("status", "active")
  .or(`facebook_page_id.eq.${event.page_id},instagram_account_id.eq.${event.instagram_account_id},waba_id.eq.${event.waba_id},whatsapp_phone_number_id.eq.${event.phone_number_id}`)
  .maybeSingle();
```

Se `meta_connections` tiver um registro com o `page_id` ou `waba_id` que chegou no evento, o sistema sabe a qual `organization_id` pertence. Simples e eficiente.

### 4.4 Como Configurar para o CRM Maestr.IA

Para que o CRM receba mensagens reais:

**Passo 1 — Criar App no Meta for Developers:**
- Produto: WhatsApp Business Platform + Messenger (para Instagram/Facebook)
- Configurar webhook URL: `https://<supabase-project>.supabase.co/functions/v1/meta-webhook-agency`
- Adicionar `hub.verify_token` = valor de `META_VERIFY_TOKEN` (env var da Edge Function)
- Subscrever eventos: `messages` (WhatsApp), `messaging` (Instagram), `feed` (Facebook)

**Passo 2 — Criar System User Token:**
- No Meta Business Manager: Business Settings → Users → System Users
- Criar usuário com permissão em todos os ativos relevantes
- Gerar token de longa duração
- Salvar no CRM via `AgencyMetaTokenSection` (Settings → Token Meta da Agência)

**Passo 3 — Criar Meta Connections:**
- Settings → Meta Connections → "Configuração manual"
- Para cada ativo (WhatsApp, Instagram, Facebook):
  - Inserir IDs do ativo (`waba_id`, `phone_number_id`, `instagram_account_id`, `page_id`)
  - Marcar `use_agency_token = true` (usa o System User Token criado no passo 2)

**Passo 4 — Configurar webhook n8n:**
- Em `organization_integrations`, registrar URLs:
  - `metaInboundAgencyWebhookUrl` → URL do workflow n8n para processar mensagens recebidas
  - Alternativa: deixar em branco se não usar n8n (o webhook ainda persiste mensagens, mas não roda automações)

**Passo 5 — Usar useOmnichannelInbox no frontend:**
- Substituir o import em `WhatsApp.tsx` (descrito na seção 3.2)
- A UI passa a exibir conversas reais em tempo real

### 4.5 Para Clientes que Usam o CRM Omnichannel (meta-webhook-client)

Se o CRM quiser oferecer o omnichannel para **seus próprios clientes** (não apenas para uso interno), o fluxo é:

1. Cada cliente tem um `client_id` em `clients`
2. Cria `meta_connection` com `client_id` preenchido
3. A URL do webhook registrada na Meta aponta para `meta-webhook-client`
4. O lookup adicional: `meta_connections` → `organization_id` → `clients.id` → `client_id`
5. Conversas ficam em `client_channel_*` separadas por `client_id`
6. A UI usa `useOmnichannelInbox` que filtra por `client_id` (via `useClientAuth`)

---

## 5. Conclusões e Recomendações

### O que já existe e está pronto para uso:
- ✅ Hook `useOmnichannelInbox.ts` — código real, sem mock
- ✅ Edge Functions `meta-webhook-agency` e `meta-webhook-client` — lógica completa
- ✅ Edge Function `send-message` — envia mensagens para todos os canais da Meta
- ✅ `MetaConnectionsList` + `AgencyMetaTokenSection` — UI para configurar conexões
- ✅ Tabelas `whatsapp_*` e `client_channel_*` — schema no banco
- ✅ `ChatAttendanceSection` — configurações de bot e handoff (usa `omni_distribution_rules`)
- ✅ `useMetaConnections` — hook para gerenciar conexões

### O que precisa ser feito:
1. **[Dev]** Substituir `useOmnichannelChat` por `useOmnichannelInbox` em `src/pages/WhatsApp.tsx` — esta é a mudança central
2. **[Dev]** Adaptar a UI da página para os tipos corretos (`Conversation`, `Message` de `useOmnichannelInbox`)
3. **[Dev]** Remover/isolar dados hardcoded da página (trendData, KNOWLEDGE_BASE, SIMULATOR_PRESETS)
4. **[Dev]** Conectar os gráficos de tendência a `useClientConversationKpis` (já existe)
5. **[Infra]** Configurar as variáveis de ambiente `META_APP_SECRET`, `META_VERIFY_TOKEN`, `CRYPTO_SECRET`
6. **[Meta/Business]** Criar System User Token e Meta Connections no ambiente de produção
7. **[Meta/Business]** Registrar URL do webhook no App da Meta

### Risco baixo:
As tabelas `client_channel_*` já têm RLS configurado. O hook `useOmnichannelInbox` usa `clientId` do `useClientAuth` como filtro principal — o dado só aparece para quem tem acesso. Não há risco de vazar conversas entre organizações.

### Arquivos a NÃO modificar:
- `src/hooks/useChat.ts` — chat interno, já real, funcionando corretamente
- `src/components/chat/*` — componentes do chat interno, corretos
- `src/hooks/useMetaConnections.ts` — já real
- As Edge Functions (somente via deploy no Supabase)
