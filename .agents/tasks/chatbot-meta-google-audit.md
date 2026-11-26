# Audit: Chatbot, Mensagens, Templates WhatsApp, Conexão Meta/Google
**Data:** 2025-07-15
**Projeto:** C8 Control (`c:\automacoes\C8 Control`) vs Maestria/CRM (`c:\automacoes\CRM`)
**Escopo:** Chatbot, Mensagens, Templates WhatsApp, Conexão bilateral Meta (WhatsApp, Instagram, Facebook Page, Meta Ads), Google OAuth

---

## 1. Resumo Executivo

A **estrutura de rotas, páginas e sidebar** do C8 Control está corretamente implementada. Todos os componentes Meta (MetaConnectionsList, MetaManualConnectModal, MetaManageConnectionSheet, hooks useMetaConnections) **já existem nos dois projetos com código idêntico**. As migrations de schema também estão sincronizadas.

O problema central é **de dados, não de código**:

1. **O C8 Control exibe "Não configurado"** nas páginas de Canais e Templates porque a `get-meta-connections` Edge Function não retorna conexões — provavelmente porque o campo `client_id` nas conexões criadas no Maestria está `NULL` (global) em vez de estar vinculado ao UUID do cliente específico.
2. **A tela `ConfigIntegracoesPage` do C8 Control não tem seção Meta** — o cliente não consegue iniciar o fluxo OAuth para WhatsApp/Instagram/Facebook pelo próprio dashboard.
3. As páginas de Chatbot, Mensagens e Histórico são **placeholders funcionais** — estrutura pronta, aguardando Fases 3 e 4.

---

## 2. Estado Atual por Funcionalidade

### 2.1 Chatbot

| Página | Arquivo | Estado |
|--------|---------|--------|
| Chatbot → Canais | `ChatbotCanaisPage.tsx` | **Funcional** — detecta conexões WA/IG/FB via `get-meta-connections`, exibe status, botão "Gerenciar Templates" |
| Chatbot → Meu Agente | `ChatbotAgentePage.tsx` | **Parcial** — toggle `bot_active` funcional, campos Identidade/Personalidade/Objetivo/Instruções/Comportamentos são **placeholder Fase 4** (desabilitados) |
| Chatbot → Conhecimento | `ChatbotConhecimentoPage.tsx` | **Parcial** — tabs Avisos/Eventos/Promoções/Sugestões funcionais (reutilizam páginas existentes), tabs FAQ/Políticas/Serviços/Horários/Documentos são **placeholder Fase 4** |

**Como busca conexões (ChatbotCanaisPage):**
```ts
fetch(`${SUPABASE_URL}/functions/v1/get-meta-connections`, {
  body: JSON.stringify({ organization_id: organizationId, client_id: clientId }),
})
```
Depois mapeia:
- `waConn`: provider whatsapp/meta_multi + status active + tem `whatsapp_phone_number_id` ou `waba_id`
- `igConn`: provider instagram/meta_multi + status active + tem `instagram_account_id`
- `fbConn`: provider facebook/meta_multi + status active + tem `facebook_page_id`

**Problema:** Se a conexão salva no Maestria tiver `client_id = NULL`, a EF retorna ela para qualquer cliente da org (filtro `client_id.eq.${clientId},client_id.is.null`). Mas se `status !== "active"` ou os campos de ID estiverem vazios, os canais aparecem como "Não configurado".

### 2.2 Mensagens

| Página | Arquivo | Estado |
|--------|---------|--------|
| Caixa de Entrada | `MensagensPage.tsx` | **Placeholder Fase 3** — estrutura visual completa (lista + thread + painel de contato), sem dados reais, filtros desabilitados |
| Histórico | `MensagensHistoricoPage.tsx` | **Placeholder Fase 3** — filtros e lista vazios |
| Templates WhatsApp | `WhatsAppTemplatesPage.tsx` | **Funcional** — busca conexão WA via `get-meta-connections`, lista templates da tabela `whatsapp_templates`, suporte a criar/sincronizar/importar/deletar/mapear variáveis via `whatsapp-template-service` EF |

**Rota dos Templates:** `/:slug/mensagens/templates` — presente em App.tsx e na sidebar (`MENSAGENS_NAV`).

### 2.3 Templates WhatsApp (detalhe)

A página `WhatsAppTemplatesPage.tsx` está implementada e completa. Ela:
- Usa `get-meta-connections` para achar a conexão WhatsApp ativa
- Requer `waba_id` — exibe aviso se não tiver
- Chama `whatsapp-template-service` para sync/create/delete/update_mapping
- Mostra estado vazio quando não há conexão WA

**Gap:** A sidebar exibe "Templates WhatsApp" somente quando `messaging_enabled = true` no `modules_config`. Se o módulo não estiver ativado para o cliente, o item não aparece.

### 2.4 Conexão Bilateral Meta

**No Maestria (CRM):**
- `MetaConnectionsList.tsx` — lista conexões com botões "Conectar automaticamente" (OAuth) e "Configuração manual" (admin only)
- `MetaManualConnectModal.tsx` — modal de 4 etapas: tipo → token → IDs → validação+salvar
- `MetaManageConnectionSheet.tsx` — sheet para gerenciar conexão existente
- `useMetaConnections.ts` — hook com mutations para create/disconnect/validate/replaceToken/saveAgencyToken
- Edge Function `meta-manual-connect` — cria/atualiza conexões com token criptografado AES-GCM
- Edge Function `get-meta-connections` — retorna conexões usando service_role (ignora RLS)

**No C8 Control:**
- Todos os componentes Meta acima **existem** em `src/components/meta/` (código idêntico ao CRM)
- `useMetaConnections.ts` — código idêntico ao CRM
- `ChatbotCanaisPage.tsx` — usa `get-meta-connections` para leitura, mas **não expõe botão para conectar**
- `ConfigIntegracoesPage.tsx` — tem apenas Google Calendar e UTM Builder, **sem seção Meta**
- O componente `MetaConnectionsList` é usado apenas em `C8TenantDetail.tsx` (painel de admin da agência), não nas páginas públicas do cliente

**Gap crítico:** O cliente no C8 Control não tem como:
1. Ver quais conexões Meta estão configuradas para ele
2. Iniciar o fluxo OAuth para conectar WhatsApp/Instagram/Facebook/Ads
3. Verificar o status dos canais (exceto via Chatbot → Canais, que é read-only)

### 2.5 Conexão Google OAuth

**Status:** ✅ Implementado e funcional

- `ConfigIntegracoesPage.tsx` tem seção Google Calendar completa (condicional em `agendaEnabled`)
- `useGoogleCalendar.ts` existe no C8 Control com hook de connect/disconnect
- `GoogleCalendarCallbackPage.tsx` trata o callback OAuth
- Rota `/google-calendar-callback` presente no App.tsx

**Gap:** A integração Google Ads/Analytics (para Meta Ads e performance) não está na `ConfigIntegracoesPage`. Existe `useGoogleAnalytics.ts` mas não está exposto para o cliente conectar.

---

## 3. Diferenças entre CRM e C8 Control

### 3.1 Arquivos presentes no CRM mas **ausentes** no C8 Control

Após comparação de `/src`, os seguintes arquivos relacionados a Meta/OAuth/Mensagens existem **apenas no CRM** e **não no C8 Control**:

| Arquivo CRM | Função |
|-------------|--------|
| `src/pages/WhatsApp.tsx` | Página WhatsApp do CRM (não é do dashboard público) |
| `src/pages/WhatsAppRedirectPage.tsx` | Redirect WhatsApp (CRM-specific) |
| `src/pages/WhatsAppSyncPage.tsx` | Sync WhatsApp (CRM-specific) |
| `src/pages/meta-review/*` | **Presentes no C8 Control também** |

**Conclusão:** As diferenças de arquivo são apenas em páginas CRM-específicas (páginas do painel da agência que não pertencem ao dashboard do cliente). Os arquivos de componentes Meta e hooks são **idênticos** nos dois projetos.

### 3.2 Diferença de versão nos arquivos comuns

Os `useMetaConnections.ts` de ambos projetos são **funcionalmente idênticos**. A única diferença cosmética é a nomenclatura de variável interna (`externalClientId` vs `externalClientId`). Não há divergência funcional.

---

## 4. Problema Raiz: Por que "não mostra nenhuma conexão"

### 4.1 A EF `get-meta-connections` filtra corretamente

```ts
// get-meta-connections/index.ts
if (client_id) {
  q = q.or(`client_id.eq.${client_id},client_id.is.null`);
}
```

Isso quer dizer que retorna conexões onde `client_id = UUID_DO_CLIENTE` **OU** `client_id IS NULL` (globais).

### 4.2 O Maestria salva com `client_id` vinculado ao cliente

Quando o admin abre `MetaManualConnectModal` a partir do `C8TenantDetail` (painel de gerenciamento do tenant), passa `clientId` para o modal:
```tsx
<MetaConnectionsList organizationId={org.id} clientId={client.id} clientSlug={client.slug} />
```
E a mutation `create` passa `client_id: clientId` para a EF `meta-manual-connect`.

**Porém:** Se o admin abrir a tela de Integrações **global** do Maestria (não via tenant específico), a conexão é criada sem `client_id` (NULL = global). Uma conexão global apareceria para todos os clientes da organização.

### 4.3 Possíveis causas da falha

1. **Conexão criada com `status` diferente de `"active"`** — a EF e o hook filtram por `status NOT IN ('deleted')`, mas a página `ChatbotCanaisPage.tsx` exige `status === "active"` explicitamente
2. **`client_id` errado** — o UUID do cliente no C8 Control pode ser diferente do UUID usado ao criar a conexão no Maestria
3. **`organization_id` não passado corretamente** — o `auth?.organization_id` do C8 Control deve ser o mesmo da organização no Maestria
4. **Campos de ID vazios na conexão** — mesmo que a conexão exista e esteja ativa, `ChatbotCanaisPage` detecta WhatsApp apenas se tiver `whatsapp_phone_number_id` ou `waba_id`

---

## 5. Gaps Identificados (do pedido do usuário)

| Gap | Descrição | Prioridade |
|-----|-----------|------------|
| **G1** | C8 Control não mostra nenhuma conexão em Chatbot → Canais | Alta |
| **G2** | Não há forma separada de configurar WhatsApp, Instagram e Facebook individualmente no C8 Control | Alta |
| **G3** | Não mostra a conexão do WhatsApp para Templates | Alta (derivado de G1) |
| **G4** | C8 Control não tem seção Meta na tela de Integrações | Alta |
| **G5** | C8 Control e Maestria não se reconhecem mutuamente — conexão do Maestria não aparece no C8 Control | Alta (raiz) |
| **G6** | Não há opção de conexão automática (OAuth) para Meta no dashboard do cliente | Média |
| **G7** | Mensagens e Histórico são placeholders (Fase 3) | Média |
| **G8** | Chatbot → Meu Agente é placeholder (Fase 4) exceto toggle bot_active | Baixa |

---

## 6. Lista de Arquivos a Sincronizar / Criar

Os arquivos de componentes Meta **já estão nos dois projetos**. Não é necessário copiar nada.

O que **precisa ser criado ou modificado** no C8 Control:

| Ação | Arquivo | Descrição |
|------|---------|-----------|
| **CRIAR** | `src/pages/public-dashboard/MetaIntegrationsPage.tsx` | Nova página "Conexões Meta" no dashboard do cliente com MetaConnectionsList read-only + botão OAuth |
| **MODIFICAR** | `src/pages/public-dashboard/ConfigIntegracoesPage.tsx` | Adicionar seção "Conexões Meta" (WhatsApp, Instagram, Facebook Page) com status de cada canal |
| **MODIFICAR** | `src/App.tsx` | Adicionar rota `configuracoes/integracoes/meta` se criar página separada |
| **MODIFICAR** | `src/pages/public-dashboard/PublicDashboardSidebar.tsx` | Adicionar "Meta / Canais" em Configurações se necessário |
| **INVESTIGAR** | Edge Function `get-meta-connections` | Adicionar log para debugar por que conexões não aparecem |
| **INVESTIGAR** | Tabela `meta_connections` no Banco A | Verificar se conexões do cliente `teste-agencia-c8` têm `status = 'active'` e `client_id` correto |

---

## 7. Plano de Ação (Ordem de Prioridade)

### Passo 1 — Debug: Verificar conexões no banco (imediato, não requer código)
1. No Supabase Dashboard (Banco A), executar:
   ```sql
   SELECT id, client_id, organization_id, provider, status, 
          display_name, whatsapp_phone_number_id, waba_id,
          instagram_account_id, facebook_page_id
   FROM meta_connections
   WHERE organization_id = '<org_id_da_agencia>'
   ORDER BY created_at DESC;
   ```
2. Verificar se o `client_id` bate com o `id` do cliente na tabela `clients`
3. Verificar se `status = 'active'`
4. Verificar se os campos de ID (waba_id, phone_number_id, etc.) estão preenchidos

### Passo 2 — Adicionar seção Meta na `ConfigIntegracoesPage` do C8 Control
Modificar `ConfigIntegracoesPage.tsx` para adicionar:
- Cards de status por canal (WhatsApp, Instagram, Facebook Page) — lendo via `get-meta-connections`
- Botão "Conectar com Meta" que inicia o OAuth (usando `initiateMetaOAuth` de `lib/oauth.ts`)
- Visível sempre (não condicional em `agendaEnabled`)

Este passo é necessário para que:
- O cliente veja quais canais estão conectados
- O cliente possa reconectar via OAuth
- A agência saiba que conexões estão sendo reconhecidas

### Passo 3 — Garantir que conexões do Maestria apareçam no C8 Control
Quando a agência configura uma conexão no Maestria para um cliente específico, ela deve passar o `client_id` correto. Verificar no `C8TenantDetail.tsx` do CRM se `clientId` está sendo passado corretamente para `MetaConnectionsList`.

O filtro da EF `get-meta-connections` já suporta `client_id` e retorna globais (NULL) também — então se a conexão estiver corretamente criada com o `client_id` do cliente, ela **vai aparecer** no C8 Control sem mudança de código.

### Passo 4 — Ativar módulos corretos para o cliente teste
A sidebar oculta "Mensagens" e "Chatbot" quando `messaging_enabled` e `automation_enabled` são `false` em `modules_config`. Verificar se esses flags estão ativados para o cliente `teste-agencia-c8` via `C8TenantDetail` no Maestria.

### Passo 5 — (Opcional) Botão OAuth Meta no C8 Control
Se o cliente precisar conectar a própria conta Meta (em vez de usar token da agência), adicionar botão "Conectar com Meta" na nova seção da `ConfigIntegracoesPage`. Isso é independente da conexão da agência — ambas podem coexistir.

---

## 8. Arquivos de Edge Functions Relevantes

| Função | Local | Propósito |
|--------|-------|-----------|
| `get-meta-connections` | `CRM/supabase/functions/get-meta-connections/index.ts` | Retorna conexões Meta sem RLS (service_role) |
| `meta-manual-connect` | `CRM/supabase/functions/meta-manual-connect/index.ts` | Cria/atualiza conexões manuais com token AES-GCM |
| `meta-manual-validate` | `CRM/supabase/functions/` | Valida token Meta + assets |
| `whatsapp-template-service` | `CRM/supabase/functions/` | Gerencia templates HSM (sync/create/delete/mapping) |

Todas as EFs estão deployadas no Supabase (Banco A) e são compartilhadas entre CRM e C8 Control.

---

## 9. Conclusões

1. **O código está correto** — todos os componentes e hooks Meta existem nos dois projetos, idênticos.
2. **O problema é de dados** — conexões criadas no Maestria provavelmente têm `client_id NULL` (global) ou `status` diferente de `active`, ou campos de ID vazios.
3. **O C8 Control falta uma seção Meta em Integrações** — o cliente não tem visibilidade nem ponto de entrada para Meta no seu dashboard de configurações.
4. **Os módulos `messaging_enabled` e `automation_enabled` precisam estar ativados** para o cliente ver Mensagens e Chatbot na sidebar.
5. **Templates WhatsApp estão implementados** mas dependem de uma conexão WhatsApp ativa com `waba_id`.
