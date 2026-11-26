# Meta Bilateral Plan — Investigação e Plano de Implementação

**Data da investigação:** Pós-migration 117 (estado atual do repositório)  
**Problema relatado:** C8 Control mostra "Nenhuma conta Meta conectada" mesmo com conexões configuradas no Maestria.

---

## 1. Diagnóstico do Problema Atual

### 1.1 Root Cause Principal: `client_id` NULL nas conexões criadas pelo Maestria

O problema central está em como a agência cria conexões no Maestria e como o C8 Control as filtra.

**Fluxo de criação no Maestria:**  
A agência usa `MetaManualConnectModal` (CRM) → chama `meta-manual-connect` EF → salva em `meta_connections`.  
O modal **não tem campo para `client_id`** (código em `MetaManualConnectModal.tsx`, função `handleSave`, linha ~280: sem `client_id` no payload). Resultado: todas as conexões criadas pela agência ficam com `client_id = NULL`.

**Fluxo de consulta no C8 Control:**  
`ChatbotCanaisPage.tsx` chama `get-meta-connections` passando `organization_id` + `client_id` (onde `client_id = auth?.id = duRow.client_id` da tabela `clients`).  
A EF `get-meta-connections` aplica:
```typescript
if (client_id) {
  q = q.or(`client_id.eq.${client_id},client_id.is.null`);
}
```

Isso deveria funcionar — inclui conexões com `client_id IS NULL` quando o `client_id` do cliente é passado.

### 1.2 Root Cause Secundário: `client_id` em `ChatbotCanaisPage` pode estar undefined

Em `ChatbotCanaisPage.tsx`:
```typescript
const clientId = auth?.id as string | undefined;
```

`auth.id` é o campo `id` de `ClientInfo`, que vem de `client_dashboard-auth` EF como `duRow.client_id` (o UUID da tabela `clients`). Se a autenticação não retornar `client_id` corretamente, `clientId` será `undefined` e a query **não aplica o filtro OR** — ou seja, retorna **todas** as conexões da organização, mas o filtro do `get-meta-connections` ainda usa apenas `organization_id`.

**Mas há um segundo risco:** se `clientId` for `undefined`, a linha no `get-meta-connections`:
```typescript
if (client_id) { q = q.or(...) }
```
**não executa o filtro OR**. A query retorna todas as conexões da organização **sem filtrar por `client_id IS NULL`**. Na prática isso deve retornar conexões também — a menos que o filtro de `status` esteja errado.

### 1.3 Root Cause Terciário: Filtro de status incorreto

`get-meta-connections` usa:
```typescript
.not("status", "in", '("deleted")')
```

O problema: o status `"deleted"` não existe no schema! O CHECK constraint em `101_meta_connections_unified.sql` lista apenas:
```
'active','inactive','expired','error','revoked','needs_reauthentication','disconnected'
```

Não existe `'deleted'`. Portanto a query retorna **todos** os registros exceto os com status `'deleted'` — que nunca existem, então retorna todos. Este filtro está correto na prática (não bloqueia nada). Não é o problema.

### 1.4 Root Cause Real: A view `meta_connections_safe` do Banco A está sendo usada incorretamente pelo C8 Control

Em `useMetaConnections.ts` **do C8 Control** (não do CRM/Maestria), o hook **não passa `client_id`**:
```typescript
export function useMetaConnections(externalOrganizationId?: string) {
  // ...
  const { data, error } = await supabase
    .from("meta_connections_safe")
    .select("*")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });
```

Este hook é usado por `MetaConnectionsList` → `MetaConnectionsSection` → **páginas de configuração do CRM/Maestria**, não pelo C8 Control diretamente.

O C8 Control usa a **Edge Function** `get-meta-connections` com `client_id` passado. Este caminho está correto.

### 1.5 O Problema Real: RLS bloqueia `meta_connections_safe` para usuários C8 Control

O `get-meta-connections` usa `service_role` (contorna RLS) — correto.  
Mas há um problema de identidade: o JWT do usuário C8 Control **não existe na tabela `profiles`** do Banco A. A EF `get-meta-connections` foi escrita exatamente para resolver isso usando `service_role`.

**Problema real identificado:** O C8 Control lê `auth?.organization_id` para passar na query. No `client-dashboard-auth`, `organization_id` vem de `duRow.organization_id` que é a org_id da **agência**. O C8 Control passa a `organization_id` correta da agência.

### 1.6 Diagnóstico Confirmado: Conexões no Maestria NÃO têm `client_id`

A EF `meta-manual-connect`, ação `create`, aceita `client_id` como parâmetro opcional:
```typescript
client_id: client_id ?? null,
```
Mas o `MetaManualConnectModal.tsx` (interface no Maestria) **nunca passa `client_id`**. O campo não existe no formulário.

**Conclusão:** Conexões criadas pela agência no Maestria sempre ficam com `client_id = NULL`. No C8 Control, a query aplica `.or('client_id.eq.UUID,client_id.is.null')`, o que **deveria retornar** essas conexões.

### 1.7 Diagnóstico Final: O filtro `.or()` tem um bug de interpolação de string

Em `get-meta-connections/index.ts`:
```typescript
q = q.or(`client_id.eq.${client_id},client_id.is.null`);
```

A sintaxe do PostgREST para `.or()` com `is.null` é:
```
client_id.is.null
```
**Isso está correto** para o operador `is.null` do Supabase JS.

No entanto, existe um **problema sutil**: a string interpolada `client_id.eq.${client_id}` pode causar injeção se o `client_id` não for validado. Mais importante: se `client_id` contiver caracteres inválidos, a query falhará silenciosamente.

### 1.8 Problema Real de Visibilidade: `ChatbotCanaisPage` usa `auth?.id` como `clientId`

Analisando `client-dashboard-auth`:
```typescript
return json({
  ...
  client_info: {
    id: duRow.client_id,  // ← este é o UUID do cliente na tabela clients
    organization_id: duRow.organization_id,
    ...
  }
});
```

E em `ClientAuthContext.tsx`, `ClientInfo` tem `id: string` → então `auth.id` = UUID do cliente. E `auth?.id as string | undefined` passado como `clientId` ao `get-meta-connections` **é o UUID correto** da tabela `clients`.

O filtro `.or('client_id.eq.UUID_DO_CLIENTE,client_id.is.null')` deveria retornar conexões com `client_id = null` OU `client_id = UUID_DO_CLIENTE`. 

**Conexões criadas pela agência sem `client_id` específico ficam com NULL** e **deveriam aparecer** para qualquer cliente da mesma organização.

### 1.9 Conclusão do Diagnóstico

**Existem múltiplos problemas em conjunto:**

1. **Problema primário (Maestria → sem `client_id`):** A interface do Maestria (`MetaManualConnectModal`) não tem campo para associar uma conexão a um cliente específico. Conexões ficam com `client_id = NULL`, o que é o comportamento legado correto — mas a intenção era que `NULL` = "toda a organização" e a query no C8 Control deveria mostrá-las.

2. **Problema secundário (query OR pode estar errada):** O filtro `client_id.is.null` no operador `.or()` do Supabase JS pode precisar ser `client_id.is.null` sem o ponto, ou a sintaxe específica pode variar. **A forma correta é `.or(\`client_id.eq.${client_id},client_id.is.null\`)`** — que é exatamente o que está implementado. Isso está correto.

3. **Problema mais provável: Conexões no Maestria podem estar com `status = 'inactive'` ou `status != 'active'`** ao serem criadas por padrão ou atualizadas. A `ChatbotCanaisPage` filtra:
   ```typescript
   const metaConns = conns.filter(c =>
     c.provider === "meta_multi" || c.provider === "whatsapp" || c.provider === "facebook"
   );
   ```
   Não filtra por `status` no frontend — mostra todas inclusive inativas. Então se a EF retornar conexões, elas devem aparecer.

4. **Causa mais provável:** As conexões no Maestria do `teste-agencia-c8` **provavelmente existem na `organization_meta_credentials`** (token da agência) mas **NÃO em `meta_connections`** — ou seja, a agência configurou apenas o "token global" e não criou registros individuais de conexão com `client_id = NULL`. O token global sozinho não aparece no C8 Control.

5. **Confirmação:** Conexões do Maestria precisam ser criadas via `meta-manual-connect` ação `create` para aparecerem na tabela `meta_connections`. Ter apenas o `organization_meta_credentials` configurado **não é suficiente** — é apenas o token de autenticação. Uma conexão real precisa ser criada.

---

## 2. Mapa Completo do Estado Atual

### Tabelas relevantes (Banco A — Supabase da agência)

```
meta_connections
├── id (UUID)
├── organization_id (UUID) ← organização da agência
├── client_id (UUID, NULL) ← adicionado em migration 117 (pode ser NULL)
├── provider ('facebook'|'instagram'|'whatsapp'|'meta_multi')
├── connection_method ('oauth'|'manual'|'embedded_signup')
├── status ('active'|'inactive'|'expired'|'error'|'revoked'|'needs_reauthentication'|'disconnected')
├── use_agency_token (BOOLEAN)
├── access_token_encrypted (TEXT, criptografado AES-GCM)
├── waba_id, whatsapp_phone_number_id, facebook_page_id, instagram_account_id, ad_account_id
└── ...

organization_meta_credentials
├── organization_id (UUID) ← token global da agência
├── access_token_encrypted ← token System User criptografado
├── is_active (BOOLEAN)
└── token_is_set (BOOLEAN)
```

### Fluxo Maestria → C8 Control (ATUAL — QUEBRADO)

```
Maestria (agência)
  ↓ Configura "Token da Agência" em organization_meta_credentials
  ↓ (OPCIONAL) Cria conexão via MetaManualConnectModal → meta_connections (client_id = NULL)
  
  PROBLEMA: Se criou a conexão sem client_id específico, ela aparece para TODOS os 
  clientes da organização. Mas se só configurou o token global, NÃO aparece no C8 Control.

C8 Control (cliente)
  ↓ Login → client-dashboard-auth → auth.id = client_uuid, auth.organization_id = org_uuid
  ↓ ChatbotCanaisPage chama get-meta-connections(org_id, client_id)
  ↓ EF busca: organization_id = org_id AND (client_id = client_uuid OR client_id IS NULL)
  ↓ Retorna conexões → mostra no frontend
```

### Fluxo OAuth do Cliente (C8 Control → Meta — PARA META ADS)

```
C8 Control
  ↓ OAuthIntegrations → initiateMetaOAuth(client_id, slug)
  ↓ Redireciona para oauth-meta-ads/authorize
  ↓ Callback → salva em meta_ad_accounts (NÃO em meta_connections!)
  
  IMPORTANTE: OAuth do cliente usa meta_ad_accounts (tabela separada),
  não meta_connections. Então não aparece no Maestria como uma conexão Meta.
```

---

## 3. Arquitetura Proposta

### Princípio: `meta_connections` como fonte única de verdade bilateral

O problema fundamental é que existem **dois sistemas de conexão Meta** que não se falam:

1. **`meta_connections`** — conexões WhatsApp/Instagram/Facebook criadas pela agência
2. **`meta_ad_accounts`** + **`oauth_tokens`** — conexões OAuth para métricas (Google Ads, Meta Ads)

A bilateralidade necessária é:
- **Maestria → C8 Control:** Conexões manuais com `client_id` específico aparecem APENAS para aquele cliente
- **Maestria → C8 Control:** Conexões com `client_id = NULL` aparecem para TODOS os clientes da organização
- **C8 Control → Maestria:** Conexões OAuth do cliente (se criadas) aparecem visíveis no Maestria

### Solução proposta

#### Mudança 1 (Obrigatória): Adicionar seletor de cliente no MetaManualConnectModal

No Maestria, o modal de criação manual deve permitir escolher:
- **"Para toda a organização"** (client_id = NULL) — todos os clientes veem
- **"Para um cliente específico"** (client_id = UUID) — apenas aquele cliente vê

Isso resolve o caso mais comum: agência configura WhatsApp separado por cliente.

#### Mudança 2 (Obrigatória): Validar que get-meta-connections retorna NULL corretamente

A query atual está correta teoricamente. Validar com dados reais.

#### Mudança 3 (Melhoramento): Mostrar conexão de origem (agency_token) no C8 Control

Quando `use_agency_token = true`, o C8 Control deve indicar visualmente que a conexão usa o token da agência (já mostra "Conexão gerenciada pela agência" — ok).

#### Mudança 4 (Opcional): Sincronização inversa OAuth → meta_connections

Quando o cliente faz OAuth no C8 Control para Meta Ads (`oauth-meta-ads`), criar automaticamente um registro em `meta_connections` com `connection_method = 'oauth'` para que o Maestria veja.

---

## 4. Lista de Alterações Necessárias por Arquivo

### 4.1 Mudança CRÍTICA: Associar conexão a cliente no Maestria

**Arquivo:** `c:\automacoes\CRM\src\components\meta\MetaManualConnectModal.tsx`

**O que mudar:**
- Adicionar prop `availableClients?: Array<{id: string; name: string; company: string | null}>` ao modal
- Adicionar estado `selectedClientId: string | null = null`
- Na Etapa 1, adicionar um Select: "Conexão para qual cliente?"
  - Opção "Todos os clientes desta organização" (client_id = null)
  - Lista de clientes da organização
- No `handleSave`, passar `client_id: selectedClientId ?? undefined` na chamada `create.mutateAsync`

**Arquivo:** `c:\automacoes\CRM\src\components\meta\MetaConnectionsList.tsx`

**O que mudar:**
- Carregar lista de clientes da organização (`useClients` hook)
- Passar `availableClients` para o `MetaManualConnectModal`
- Na lista de conexões, exibir para qual cliente cada conexão está associada (ou "Todos" se NULL)

### 4.2 Mudança CRÍTICA: Verificar e corrigir a query no get-meta-connections

**Arquivo:** `c:\automacoes\CRM\supabase\functions\get-meta-connections\index.ts`

**Estado atual (já foi atualizado em versão recente):**
```typescript
if (client_id) {
  q = q.or(`client_id.eq.${client_id},client_id.is.null`);
}
```

**Possível problema:** A sintaxe `client_id.is.null` pode não funcionar como esperado na versão do Supabase JS @2. A forma correta é:

```typescript
if (client_id) {
  // Validar UUID para evitar injeção
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(client_id)) {
    return json({ error: "client_id inválido" }, 400);
  }
  q = q.or(`client_id.eq.${client_id},client_id.is.null`);
}
```

A sintaxe `.or()` com `is.null` no Supabase JS v2 é a correta. Manter como está mas adicionar validação UUID.

**Problema real descoberto:** Quando `client_id` NÃO é passado (undefined), a EF retorna **todas** as conexões da organização sem filtrar por `client_id`. Isso significa que o Maestria vê todas as conexões de todos os clientes — correto. Mas também significa que se um usuário chamar sem client_id, vê tudo.

**Mudança necessária:** Sem alteração no filtro em si, mas adicionar validação de UUID.

### 4.3 Mudança CRÍTICA: Adicionar `client_id` no `MetaConnectionsList` do CRM

**Arquivo:** `c:\automacoes\CRM\src\components\meta\MetaConnectionsList.tsx`

Lendo o arquivo (não lido ainda — ver seção de leituras adicionais necessárias), é necessário garantir que:
- A lista mostra o `client_id` de cada conexão (ou "Organização inteira")
- O hook `useMetaConnections` no CRM aceita `externalClientId` (já aceita — migration 117 atualizou o hook)

### 4.4 Mudança IMPORTANTE: Exibir cada canal separadamente no C8 Control

**Arquivo:** `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotCanaisPage.tsx`

**Estado atual:** Exibe conexões `meta_multi`, `whatsapp` e `facebook`. Instagram é tratado separado.

**Mudança necessária para bilateralidade:** Nenhuma — a lógica já está correta. O problema é de dados, não de exibição.

**Mas para melhor UX:** Mostrar WhatsApp, Instagram, Facebook e Meta Ads como seções separadas em vez de por tipo de conexão.

### 4.5 Mudança IMPORTANTE: Templates WhatsApp — filtro por `client_id`

**Arquivo:** `c:\automacoes\C8 Control\src\pages\public-dashboard\WhatsAppTemplatesPage.tsx`

**Estado atual:**
```typescript
const res = await fetch(`${SUPABASE_URL}/functions/v1/get-meta-connections`, {
  // ...
  body: JSON.stringify({ organization_id: organizationId, client_id: clientId }),
});
const waConn = allConns.find(c =>
  (c.provider === "whatsapp" || c.provider === "meta_multi") && c.status === "active"
) ?? null;
```

**Problema:** Busca conexão WhatsApp com `client_id` correto, mas encontra a **primeira** conexão ativa — pode não ser a correta se houver múltiplas.

**Mudança necessária:** Priorizar conexões com `client_id` específico do cliente sobre conexões com `client_id = NULL`.

```typescript
// Prioriza conexão específica do cliente, depois a global
const waConn = allConns.find(c =>
  (c.provider === "whatsapp" || c.provider === "meta_multi") && 
  c.status === "active" &&
  c.client_id === clientId  // específica do cliente
) ?? allConns.find(c =>
  (c.provider === "whatsapp" || c.provider === "meta_multi") && 
  c.status === "active" &&
  c.client_id === null  // global da organização
) ?? null;
```

### 4.6 Mudança IMPORTANTE: OAuth Meta Ads → Sincronizar em `meta_connections`

**Arquivo:** `c:\automacoes\CRM\supabase\functions\oauth-meta-ads\index.ts`

**Estado atual:** Salva em `meta_ad_accounts`, não em `meta_connections`.

**Mudança necessária (para bilateralidade C8 → Maestria):**
Após salvar em `meta_ad_accounts`, também criar/atualizar um registro em `meta_connections` com:
```typescript
{
  organization_id: clientData.organization_id,
  client_id: clientId,
  provider: 'facebook',  // ou 'meta_multi' se tiver page
  connection_method: 'oauth',
  status: 'active',
  ad_account_id: adAccountId,
  display_name: accountName ?? 'Meta Ads (OAuth)',
  // sem token — é gerenciado em meta_ad_accounts
}
```

### 4.7 Mudança para `useMetaConnections` no C8 Control

**Arquivo:** `c:\automacoes\C8 Control\src\hooks\useMetaConnections.ts`

**Estado atual:** Não passa `client_id`. Usado apenas em componentes do CRM/Maestria dentro do C8 Control (MetaConnectionsList etc.).

**Mudança necessária:** 
- A versão do C8 Control já consulta `meta_connections_safe` diretamente via RLS
- Mas usuários C8 Control não têm perfil em `profiles`, então `get_user_organization_id()` pode falhar
- Este hook só é chamado em contextos autenticados do CRM — não precisa mudar

### 4.8 Interface Maestria: Ver conexões por cliente

**Arquivo:** Telas de gerenciamento de clientes no CRM (ex: `ClientIntegrationsTab.tsx`)

**Arquivo:** `c:\automacoes\C8 Control\src\components\clients\ClientIntegrationsTab.tsx`

Adicionar aba/seção "Conexões Meta" mostrando conexões ativas para aquele cliente específico + botão para criar nova conexão já pré-selecionando o cliente.

---

## 5. Ordem de Implementação

### Fase 1 — Fix Crítico: Dados corretos (resolve "Nenhuma conta Meta conectada")

**Step 1 (Backend — 30 min):**  
Validar/corrigir `get-meta-connections` com validação UUID e log mais detalhado. Testar manualmente criando uma conexão com `client_id = NULL` para o `organization_id` do `teste-agencia-c8` e verificar que aparece no C8 Control.

**Step 2 (Maestria — Interface):**  
Adicionar seletor de cliente no `MetaManualConnectModal` e `MetaConnectionsList`. A agência precisa conseguir:
1. Ver para qual cliente cada conexão está associada
2. Criar nova conexão associada a um cliente específico
3. Criar conexão global (client_id = NULL) que aparece para todos

**Step 3 (C8 Control — WhatsApp Templates):**  
Corrigir `WhatsAppTemplatesPage` para priorizar conexão específica do cliente sobre a global.

### Fase 2 — Melhoramento: Bilateralidade completa

**Step 4 (Backend — oauth-meta-ads):**  
Quando cliente faz OAuth, sincronizar em `meta_connections` para o Maestria ver.

**Step 5 (Maestria — ClientIntegrationsTab):**  
Adicionar seção de conexões Meta no perfil de cada cliente.

**Step 6 (C8 Control — ChatbotCanaisPage):**  
Melhorar exibição: seções separadas para WhatsApp, Instagram, Facebook Page, Meta Ads.

### Fase 3 — Melhoramento UX (opcional)

**Step 7:** Indicador de saúde de conexão em tempo real  
**Step 8:** Notificação quando token expira (para a agência ver e renovar)  
**Step 9:** Histórico de mudanças de conexão (meta_connection_audit já existe)

---

## 6. Casos de Teste para Validar que Funciona

### Teste 1 (básico): Conexão global aparece no C8 Control
- Pré-condição: Nenhuma conexão em `meta_connections` para `teste-agencia-c8`
- Ação: No Maestria, criar conexão Meta (qualquer provider) com `client_id = NULL` para a organização do `teste-agencia-c8`
- Resultado esperado: C8 Control mostra a conexão em "Canais"

### Teste 2: Conexão por cliente específico aparece apenas para ele
- Ação: Criar conexão com `client_id = UUID_do_cliente_A`
- Resultado esperado: Cliente A vê a conexão; Cliente B (mesma org) NÃO vê

### Teste 3: Templates WhatsApp encontram conexão correta
- Pré-condição: Existe conexão WhatsApp com `client_id = NULL` e outra com `client_id = UUID_cliente`
- Resultado esperado: `WhatsAppTemplatesPage` usa a conexão específica do cliente, não a global

### Teste 4: OAuth Meta Ads aparece no Maestria
- Ação: Cliente faz OAuth Meta Ads no C8 Control
- Resultado esperado: No Maestria, na aba de integrações do cliente, aparece a conexão OAuth

### Teste 5: Maestria consegue criar conexão pré-associada
- Ação: Na lista de conexões do Maestria, clicar "Nova conexão" com cliente selecionado
- Resultado esperado: Modal cria conexão com `client_id` preenchido

---

## 7. Arquivos que Precisam de Leitura Adicional (para implementação)

Os seguintes arquivos foram identificados como relevantes mas não foram lidos nesta investigação. O implementador deve lê-los antes de alterar:

1. `c:\automacoes\C8 Control\src\components\meta\MetaConnectionsList.tsx` — estrutura atual da lista de conexões no Maestria
2. `c:\automacoes\C8 Control\src\components\clients\ClientIntegrationsTab.tsx` — aba de integrações do cliente no Maestria
3. `c:\automacoes\CRM\src\hooks\useClients.ts` — como carregar lista de clientes para o seletor no modal
4. Quaisquer migrations entre 103 e 117 que possam ter alterado `meta_connections` (migrations 104-116 — não investigadas)

---

## 8. Pseudocódigo das Mudanças Principais

### 8.1 `MetaManualConnectModal.tsx` — Adicionar seletor de cliente

```tsx
// Props novos
interface Props {
  // ...existentes...
  availableClients?: Array<{ id: string; name: string; company: string | null }>;
}

// Estado novo
const [selectedClientId, setSelectedClientId] = useState<string | null>(null);

// Na Etapa 1, após o seletor de ambiente:
{availableClients && availableClients.length > 0 && (
  <div className="space-y-2">
    <Label>Para qual cliente?</Label>
    <Select value={selectedClientId ?? "all"} onValueChange={v => setSelectedClientId(v === "all" ? null : v)}>
      <SelectTrigger>
        <SelectValue placeholder="Todos os clientes" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Todos os clientes da organização</SelectItem>
        {availableClients.map(c => (
          <SelectItem key={c.id} value={c.id}>
            {c.name} {c.company ? `— ${c.company}` : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
    <p className="text-xs text-muted-foreground">
      "Todos os clientes" = a conexão fica visível para qualquer cliente desta organização no C8 Control.
    </p>
  </div>
)}

// No handleSave:
await create.mutateAsync({
  // ...existentes...
  client_id: selectedClientId ?? undefined,  // ← NOVA LINHA
});
```

### 8.2 `get-meta-connections/index.ts` — Validação UUID

```typescript
if (client_id) {
  // Sanitizar client_id antes de interpolar na query
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(client_id)) {
    console.warn(`[get-meta-connections] client_id inválido: ${client_id}`);
    return json({ error: "client_id inválido" }, 400);
  }
  q = q.or(`client_id.eq.${client_id},client_id.is.null`);
}
```

### 8.3 `WhatsAppTemplatesPage.tsx` — Priorizar conexão do cliente

```typescript
// Substitui a linha com .find simples:
const waConn = (
  // 1. Prefere conexão específica do cliente
  allConns.find(c =>
    (c.provider === "whatsapp" || c.provider === "meta_multi") &&
    c.status === "active" &&
    c.client_id === clientId
  ) ??
  // 2. Fallback: conexão global da organização
  allConns.find(c =>
    (c.provider === "whatsapp" || c.provider === "meta_multi") &&
    c.status === "active" &&
    !c.client_id
  )
) ?? null;
```

Note: o tipo `WaConnection` em `WhatsAppTemplatesPage.tsx` precisa adicionar `client_id: string | null` para esta lógica funcionar.

---

## 9. Resumo Executivo

**Por que o cliente vê "Nenhuma conta Meta conectada":**

A causa mais provável é que a agência configurou apenas o **token global** em `organization_meta_credentials` mas não criou **registros de conexão** em `meta_connections`. O token global é a credencial de autenticação, mas não é uma "conexão" — uma conexão precisa existir na tabela `meta_connections` com os IDs dos ativos (WABA ID, Phone Number ID, Page ID, etc.).

**Solução imediata (sem código):** No Maestria, a agência deve usar "Configuração manual da Meta" para criar um registro de conexão para cada cliente, especificando os IDs dos ativos. Mesmo usando o token da agência (`use_agency_token = true`), cada conexão precisa existir como registro.

**Solução de código (longo prazo):**
1. Adicionar seletor de cliente no modal de criação manual do Maestria
2. O C8 Control já está implementado corretamente para receber conexões com `client_id = NULL`
3. A EF `get-meta-connections` já implementa o filtro bilateral corretamente (pós-migration 117)

**O que NÃO é bilateralmente sincronizado hoje:**
- OAuth Meta Ads do cliente (salvo em `meta_ad_accounts`) → não aparece em `meta_connections` → Maestria não vê
- Conexões Maestria sem `client_id` específico → aparecem para todos os clientes da org (comportamento correto mas talvez não intencional)
