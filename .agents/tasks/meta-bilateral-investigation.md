# Investigação: Conexão Bilateral Meta (WhatsApp/Instagram/Facebook/Ads)
## Maestria (CRM) ↔ C8 Control

**Data:** investigação lida de código — sem alterações implementadas

---

## RESUMO EXECUTIVO

O fluxo de dados Meta está **parcialmente implementado, mas com dois gaps críticos** que impedem o C8 Control de reconhecer a conexão configurada pelo token de agência:

1. **A Edge Function `get-meta-connections` não filtra por `client_id`** — retorna todas as conexões da organização independente de qual cliente está logado.
2. **A `ChatbotCanaisPage` não envia o `client_id` do cliente logado** na chamada à EF — impossibilitando qualquer filtragem futura mesmo que a EF suportasse.

O `client_id` já existe na tabela `meta_connections` (migration 117), o filtro já existe no hook do CRM (`useMetaConnections` do CRM filtra por `client_id`), mas **nem a EF nem o front do C8 Control usam esse campo ainda**.

---

## PARTE 1 — MAESTRIA (Banco A / CRM)

### 1.1 Onde ficam armazenadas as conexões Meta

**Tabela:** `public.meta_connections` (Banco A — Supabase da agência)

Colunas relevantes:
- `organization_id` — agência dona da conexão
- `client_id` (UUID, nullable, FK → `clients.id`) — isolamento por cliente do C8 Control; `NULL` = conexão global da agência
- `provider` — `facebook | instagram | whatsapp | meta_multi`
- `status` — `active | inactive | expired | error | needs_reauthentication | ...`
- `use_agency_token` (boolean) — quando `true`, usa o token global da agência em vez de token próprio
- `access_token_encrypted` — token próprio da conexão (nunca exposto ao frontend)
- Campos de ativos: `facebook_page_id`, `instagram_account_id`, `waba_id`, `whatsapp_phone_number_id`, `ad_account_id`

**View segura:** `public.meta_connections_safe` — mesma estrutura, mas `access_token_encrypted` nunca exposto; em vez disso, expõe `token_is_set: boolean` e `token_preview` (mascarado).

**Arquivo:** `migrations/117_meta_connections_add_client_id.sql`

### 1.2 Como funciona a configuração manual com token da agência

A agência pode configurar uma conexão de dois modos:

**Modo A — Token próprio por conexão:** a agência cola um access_token no modal. A EF `meta-manual-connect` encripta e salva em `access_token_encrypted`. Campo `use_agency_token = false`.

**Modo B — Token global da agência:** a agência salva um "System User Token" em `organization_meta_credentials` (tabela separada, view `organization_meta_credentials_safe`). Quando cria uma conexão com `use_agency_token = true`, a EF `meta-credential-provider` serve o token da agência em tempo de execução sem jamais expor ao frontend.

Na UI do CRM (aba "Integrações" do `C8TenantDetail`), o componente `MetaConnectionsList` é renderizado com `organizationId` + `clientId` do tenant:

```tsx
// CRM: C8TenantDetail.tsx linha ~919
<MetaConnectionsList
  organizationId={organizationId}
  clientId={tenant.client_id}
  clientSlug={tenant.dashboard_slug ?? ""}
/>
```

O hook `useMetaConnections` do CRM aceita `externalClientId` e filtra na query:

```ts
// CRM: src/hooks/useMetaConnections.ts
if (externalClientId) {
  q = q.or(`client_id.eq.${externalClientId},client_id.is.null`);
}
```

Ou seja: a agência vê as conexões do cliente específico + as conexões globais (client_id IS NULL).

### 1.3 Edge Function `get-meta-connections`

**Arquivo:** `supabase/functions/get-meta-connections/index.ts`

- Aceita `POST` com `{ organization_id: string }`
- Usa `service_role` (bypassa RLS) para buscar na tabela `meta_connections` diretamente
- Retorna **todas** as conexões `organization_id = ?` que não estejam com status `deleted`
- **NÃO aceita `client_id` como parâmetro** — não filtra por cliente
- NÃO exige autenticação obrigatória (comentário diz "dados não sensíveis")

### 1.4 Migration 117

`migrations/117_meta_connections_add_client_id.sql`:
- Adiciona coluna `client_id UUID REFERENCES clients(id) ON DELETE CASCADE`
- Cria dois índices: `idx_meta_connections_client_id` e `idx_meta_connections_org_client`
- Recria a view `meta_connections_safe` incluindo `client_id`
- Semântica: `NULL` = conexão de toda a agência (legado); UUID preenchido = exclusiva deste cliente C8

---

## PARTE 2 — C8 CONTROL (Banco A)

### 2.1 Como o dashboard do cliente visualiza conexões Meta

**Arquivo:** `src/pages/public-dashboard/ChatbotCanaisPage.tsx`

- Está dentro do módulo `automation_enabled` (rota `/chatbot/canais`, role mínimo `admin`)
- Ao montar, chama `fetch` diretamente para `${SUPABASE_URL}/functions/v1/get-meta-connections`
- Body: `{ organization_id: organizationId }` — sendo `organizationId = auth?.organization_id`
- **Não passa `client_id`** no body
- Filtra o resultado por `provider`: mostra `meta_multi`, `whatsapp`, `facebook` e `instagram` em seções separadas
- Exibe card com status (Conectado/Inativo/Erro) e ativos (número WhatsApp, @instagram, página FB, conta Ads)

### 2.2 De onde vem `organization_id` no C8 Control

O `auth` vem de `ClientAuthContext`. O objeto `ClientAuth` tem:
- `id` — UUID do cliente (= `clients.id` no Banco A)  
- `organization_id` — UUID da organização (agência dona do cliente)

Populado no login: `PublicDashboardLoginPage.tsx` monta o `clientAuthPayload` com `organization_id: clientInfo.organization_id` (vindo da EF `client-dashboard-auth`).

Portanto, `organization_id` é correto e corresponde à agência que configurou as conexões.

### 2.3 Existe lógica de "conexão bilateral"? O que já existe vs. o que falta

**O que JÁ EXISTE:**

| Componente | Status |
|---|---|
| Coluna `client_id` em `meta_connections` | ✅ Migration 117 aplicada |
| View `meta_connections_safe` expõe `client_id` | ✅ Recriada na migration 117 |
| Hook CRM filtra por `client_id` | ✅ `useMetaConnections` do CRM |
| UI CRM vincula conexão a cliente específico | ✅ `C8TenantDetail` passa `clientId` |
| `ChatbotCanaisPage` chama `get-meta-connections` | ✅ Implementado |
| `ClientAuth` tem `id` (= `client_id` em `clients`) | ✅ Populado no login |

**O que FALTA (gaps que impedem o reconhecimento):**

| Gap | Arquivo | Problema |
|---|---|---|
| EF `get-meta-connections` não aceita `client_id` | `supabase/functions/get-meta-connections/index.ts` | Retorna TODAS as conexões da org, não filtra pelo cliente logado |
| `ChatbotCanaisPage` não envia `client_id` | `src/pages/public-dashboard/ChatbotCanaisPage.tsx` | Body só tem `organization_id`, sem `client_id` |
| `ClientAuth` não expõe `client_id` diretamente | `src/contexts/ClientAuthContext.tsx` | `auth.id` é o `client_id`, mas o campo se chama `id`, não `client_id` — semanticamente obscuro |

---

## PARTE 3 — FLUXO ATUAL COMPLETO

### 3.1 Fluxo de configuração (agência no Maestria)

```
1. Agência abre C8TenantDetail → aba Configurações → sub-aba Integrações
2. Clica "Configuração manual" → MetaManualConnectModal
3. Cola token Meta + preenche WABA ID, Page ID, etc.
4. Frontend chama EF meta-manual-connect com:
     { action: "create", organization_id, client_id: tenant.client_id, provider, access_token, ... }
5. EF encripta o token e insere em meta_connections com client_id = tenant.client_id
     OU client_id = NULL (se a agência não vincular a um cliente específico)
6. Conexão salva no Banco A da agência
```

### 3.2 Fluxo de leitura (cliente no C8 Control)

```
1. Cliente logado → menu Chatbot → Canais
2. ChatbotCanaisPage monta
3. Chama: POST get-meta-connections { organization_id: auth.organization_id }
4. EF ignora client_id — retorna TODAS conexões da org (sem filtro por cliente)
5. Cliente vê todas as conexões da agência inteira, ou nenhuma
   (depende de quantas conexões existem e se há filtro de status)
```

### 3.3 O que o C8 Control precisa reconhecer que hoje NÃO reconhece

**O C8 Control recebe todas as conexões Meta da agência** (quando `client_id` é NULL) **ou nenhuma** (quando todas têm `client_id` preenchido de outro cliente). Não há mecanismo para mostrar **somente as conexões vinculadas ao cliente logado**.

Exemplo concreto do problema:
- Agência tem 3 clientes: A, B, C
- Configurou conexão Meta para o cliente A com `client_id = A.id`
- Cliente B faz login no C8 Control → `organization_id` é o mesmo da agência
- Chama `get-meta-connections` com `organization_id` → a EF retorna a conexão do cliente A (porque não filtra)
- Cliente B vê a conexão que não é dele — **ou**, se a agência for disciplinada e só criar conexões com `client_id`, o cliente B não vê nada

---

## CONCLUSÕES E RECOMENDAÇÕES

### Fixes necessários

#### Fix 1 — Adicionar parâmetro `client_id` na EF `get-meta-connections`

**Arquivo:** `c:\automacoes\CRM\supabase\functions\get-meta-connections\index.ts`

```typescript
// Lê organization_id e client_id do body
const body = await req.json();
const organization_id = body?.organization_id as string | undefined;
const client_id       = body?.client_id       as string | undefined; // NOVO

// Na query, adicionar filtro bilateral:
let q = admin
  .from("meta_connections")
  .select("...")
  .eq("organization_id", organization_id)
  .not("status", "in", '("deleted")');

// Quando client_id fornecido: retorna conexões deste cliente OU globais (client_id IS NULL)
if (client_id) {
  q = q.or(`client_id.eq.${client_id},client_id.is.null`);
}
```

Sem `client_id` no body, continua retornando todas (comportamento legado para compatibilidade).

#### Fix 2 — `ChatbotCanaisPage` deve enviar `auth.id` como `client_id`

**Arquivo:** `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotCanaisPage.tsx`

```typescript
// auth.id = clients.id = client_id em meta_connections
const clientId       = auth?.id as string | undefined;

// Na chamada à EF:
body: JSON.stringify({
  organization_id: organizationId,
  client_id:       clientId,   // NOVO — filtra conexões do cliente logado
}),
```

#### Fix 3 — (Opcional mas recomendado) Clarificar semântica no `ClientAuth`

No `ClientAuthContext`, o campo `id` é o `clients.id` (= `client_id` em `meta_connections`), mas o nome genérico `id` não deixa isso óbvio. Seria válido adicionar um alias `client_id` na interface `ClientInfo` para evitar uso errado futuro.

### Impacto esperado após os fixes

1. Agência vincula uma conexão Meta ao cliente X (`client_id = X.id`) no Maestria
2. Cliente X faz login no C8 Control
3. `ChatbotCanaisPage` chama EF com `{ organization_id, client_id: X.id }`
4. EF retorna conexões onde `client_id = X.id OR client_id IS NULL`
5. Cliente X vê exatamente as conexões que são dele + as globais da agência
6. Clientes Y e Z não veem a conexão do cliente X

### Checklist de implementação

- [ ] Atualizar `get-meta-connections/index.ts` para aceitar e filtrar por `client_id`
- [ ] Atualizar `ChatbotCanaisPage.tsx` para passar `auth.id` como `client_id`
- [ ] Testar caso: conexão com `client_id = NULL` (global) — deve aparecer para todos os clientes
- [ ] Testar caso: conexão com `client_id` específico — deve aparecer só para esse cliente
- [ ] Testar caso: cliente sem nenhuma conexão vinculada — deve mostrar mensagem "Nenhuma conta Meta conectada"
- [ ] (Opcional) Clarificar semântica do campo `id` no `ClientAuth` adicionando alias `client_id`

### Nota sobre token da agência (`use_agency_token`)

Quando `use_agency_token = true`, o token não é visível nem ao C8 Control nem ao cliente final — isso já está correto e seguro. O C8 Control apenas vê o **status** da conexão (ativo/inativo/erro), não o token. O fix não altera esse comportamento; apenas garante que o cliente veja as conexões certas.
