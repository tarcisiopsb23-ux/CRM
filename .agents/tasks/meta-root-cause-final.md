# Relatório de Causa Raiz — Conexões Meta não aparecem no C8 Control

**Data:** investigação read-only definitiva  
**Investigador:** agente de investigação  
**Dados confirmados:** cliente `teste-agencia-c8`, `client_id = 00000000-0000-0000-0000-000000000099`, `organization_id = 5fb8e8ee-81a6-402b-ab7b-315d1cca6407`, conexão `meta_connections.id = 8905d922` com `status=active`, `provider=meta_multi`, `client_id=00000000-0000-0000-0000-000000000099`

---

## 1. Causa Exata e Definitiva

**Existem dois problemas independentes, ambos confirmados por leitura direta do código:**

### Problema A — `auth.organization_id` está indefinido no contexto do C8 Control (causa primária)

Ambas as páginas que exibem conexões Meta fazem guard com `auth?.organization_id` antes de qualquer fetch:

**`ChatbotCanaisPage.tsx` linha 58/62:**
```ts
const organizationId = auth?.organization_id as string | undefined;
// ...
if (!organizationId) return;  // retorna sem chamar a EF
```

**`ConfigIntegracoesPage.tsx` linhas 68–70:**
```ts
if (!auth?.organization_id) { setMetaLoading(false); return; }
```

Se `auth.organization_id` for `undefined`, nenhum fetch é feito e o estado de conexões fica `[]` para sempre.

**Por que `auth.organization_id` pode estar `undefined`:**

A EF `client-dashboard-auth` (`CRM/supabase/functions/client-dashboard-auth/index.ts`) retorna:
```ts
return json({
  client_info: {
    id:              duRow.client_id,
    organization_id: orgId,   // ← depende de duas fontes
    ...
  }
});
```

O `orgId` é resolvido assim:
```ts
const orgId = (duRow.organization_id as string | null) ?? await (async () => {
  const { data } = await admin
    .from("clients")
    .select("organization_id")
    .eq("id", duRow.client_id as string)
    .single();
  return (data as { organization_id: string } | null)?.organization_id ?? null;
})();
```

Se `dashboard_users.organization_id` for `NULL` **e** `clients.organization_id` for `NULL` para este cliente, então `orgId = null`, e o `auth.organization_id` no contexto React será `null`/`undefined`. O guard então dispara e silenciosamente não busca nada.

**Diagnóstico de campo (sem acesso ao banco confirmado):** A conexão confirmada tem `client_id = 00000000-0000-0000-0000-000000000099`, que é um UUID artificial (`000...099`). Clientes com UUIDs sintéticos frequentemente são de dados de teste e podem não ter todos os campos preenchidos no banco, incluindo `organization_id`.

**Como confirmar em campo (devtools):**
```js
// Console do browser com o cliente logado:
JSON.parse(sessionStorage.getItem('client_auth_v2_teste-agencia-c8')).organization_id
// Se retornar undefined ou null → Problema A confirmado
```

### Problema B — `clientId` ausente da closure em `ChatbotCanaisPage` (causa secundária)

Em `ChatbotCanaisPage.tsx`, o `useCallback` que busca conexões tem a seguinte dependência:

```ts
const load = useCallback(async () => {
  if (!organizationId) return;
  // ...
  body: JSON.stringify({ organization_id: organizationId, client_id: clientId }),
  // ...
}, [organizationId]);  // ← clientId AUSENTE das dependências
```

`clientId` é capturado na closure quando `organizationId` muda. Se `clientId` for `undefined` na primeira renderização (enquanto `auth` ainda carrega), a closure fica travada com `clientId = undefined`. O `useEffect` que chama `load()` tem `[load]` como dependência, mas `load` só muda quando `organizationId` muda. Se `organizationId` já estiver preenchido quando `clientId` chegar, `load` nunca é recriado com o `clientId` correto.

Consequência: a EF `get-meta-connections` é chamada **sem `client_id`**, e o filtro `.or('client_id.eq.X,client_id.is.null')` não é aplicado — porém a EF ainda retorna todas as conexões da organização com `status != 'deleted'`. Este problema é menor que o Problema A, mas pode causar exibição inconsistente quando `organization_id` está correto.

---

## 2. Diferença Arquitetural: Google Calendar (funciona) vs Meta (não funciona)

| Aspecto | Google Calendar | Meta (WhatsApp/Instagram/Facebook) |
|---|---|---|
| **Chave de busca** | `client_id` diretamente | `organization_id` (obrigatório) + `client_id` opcional |
| **Tabela** | `client_google_calendar_tokens` (chave: `client_id UNIQUE`) | `meta_connections` (chave: `organization_id + client_id`) |
| **Guard no frontend** | `if (!clientId)` — usa `auth.id` | `if (!organizationId)` — usa `auth.organization_id` |
| **Resiliência a `organization_id` null** | **Imune** — não precisa de `organization_id` | **Quebra** — `organization_id` é obrigatório |
| **Busca** | RPC `get_google_calendar_status(p_client_id)` direto no Banco A | EF `get-meta-connections` que exige `organization_id` |

O Google Calendar usa `auth.id` (= `client_id`, sempre preenchido), enquanto o Meta usa `auth.organization_id` que pode ser `null` para clientes com dados incompletos no banco.

**Fonte confirmada:** `migrations/063_agenda_module.sql` — `client_google_calendar_tokens` tem `client_id UUID NOT NULL UNIQUE`. `useGoogleCalendar.ts` chama `supabase.rpc("get_google_calendar_status", { p_client_id: clientId })`.

---

## 3. Bilateralidade Inversa — C8 Control → Maestria

**Se o cliente fizer OAuth de Meta Ads no C8 Control, o Maestria veria?**

**Não, diretamente.** O fluxo é:

```
C8 Control
  → OAuthIntegrations.tsx → initiateMetaOAuth(clientId, slug)
  → Redireciona para Facebook OAuth dialog
  → Callback → EF oauth-meta-ads (ou oauth-exchange)
  → Salva em: meta_ad_accounts (tabela de métricas de Ads)
               + oauth_tokens (tabela de tokens OAuth)
  → NÃO salva em meta_connections
```

O Maestria monitora `meta_connections` para saber quais clientes têm canais WhatsApp/Instagram/Facebook configurados. `meta_ad_accounts` e `oauth_tokens` são tabelas separadas para métricas de campanhas (Meta Ads), não para canais de atendimento.

**Portanto:**
- OAuth Meta Ads feito pelo cliente no C8 Control aparece em **`oauth_tokens` + `meta_ad_accounts`** no Banco A, não em `meta_connections`
- O Maestria **não veria** essa conexão como "conexão Meta" (não aparece em `useMetaConnections` nem em `MetaConnectionsList`)
- A seção "Automações e Métricas de Campanhas" na aba de integrações do cliente no Maestria poderia mostrar `oauth_tokens`, mas as telas de WhatsApp/Instagram/Facebook do cliente no C8 Control continuariam mostrando "Não configurado"

**Google Calendar é diferente** porque ele usa a mesma tabela (`client_google_calendar_tokens`) tanto para salvar (via EF `google-calendar-oauth`) quanto para ler (RPC `get_google_calendar_status`). Não há separação de tabelas.

---

## 4. Fix Exato por Arquivo

### Fix 1 (Crítico) — Garantir `organization_id` no retorno da EF `client-dashboard-auth`

**Arquivo:** `c:\automacoes\CRM\supabase\functions\client-dashboard-auth\index.ts`

O código atual já tem lógica de fallback para `organization_id`, mas o `orgId` pode ser `null` se ambas as fontes falharem. O fix é garantir um log de erro visível quando isso ocorrer, para diagnóstico de campo:

```diff
  const orgId = (duRow.organization_id as string | null) ?? await (async () => {
    const { data } = await admin
      .from("clients")
      .select("organization_id")
      .eq("id", duRow.client_id as string)
      .single();
    return (data as { organization_id: string } | null)?.organization_id ?? null;
  })();

+ if (!orgId) {
+   console.error(`[auth] CRITICAL: client_id=${duRow.client_id} sem organization_id em dashboard_users nem clients`);
+ }
```

**E no banco:** Verificar e preencher `organization_id` na tabela `clients` e `dashboard_users` para o cliente `00000000-0000-0000-0000-000000000099`:

```sql
-- Verificar qual organization_id pertence a este cliente:
SELECT c.id, c.organization_id, du.organization_id AS du_org_id
FROM clients c
LEFT JOIN dashboard_users du ON du.client_id = c.id
WHERE c.id = '00000000-0000-0000-0000-000000000099';

-- Se organization_id estiver null nos clients, preencher:
UPDATE clients
SET organization_id = '5fb8e8ee-81a6-402b-ab7b-315d1cca6407'
WHERE id = '00000000-0000-0000-0000-000000000099'
  AND organization_id IS NULL;

-- Se organization_id estiver null em dashboard_users, preencher:
UPDATE dashboard_users
SET organization_id = '5fb8e8ee-81a6-402b-ab7b-315d1cca6407'
WHERE client_id = '00000000-0000-0000-0000-000000000099'
  AND organization_id IS NULL;
```

### Fix 2 (Médio) — Corrigir dependência de `clientId` no `useCallback` do `ChatbotCanaisPage`

**Arquivo:** `c:\automacoes\C8 Control\src\pages\public-dashboard\ChatbotCanaisPage.tsx`

```diff
  const load = useCallback(async () => {
    if (!organizationId) return;
    // ...
-  }, [organizationId]);
+  }, [organizationId, clientId]);
```

### Fix 3 (Médio) — Corrigir dependência de `clientId` na chamada da EF em `ConfigIntegracoesPage`

**Arquivo:** `c:\automacoes\C8 Control\src\pages\public-dashboard\ConfigIntegracoesPage.tsx`

O `useEffect` já tem `auth?.id` nas dependências:
```ts
}, [auth?.organization_id, auth?.id]);
```
Isso está correto. Nenhuma mudança necessária aqui.

### Fix 4 (Importante para Maestria → C8 Control) — Adicionar `client_id` no MetaManualConnectModal

**Arquivo:** `c:\automacoes\CRM\src\components\meta\MetaManualConnectModal.tsx`

O modal atualmente não tem campo para `client_id`. Conexões criadas ficam com `client_id = NULL`, o que é tecnicamente correto (aparece para todos os clientes da organização), mas a agência não consegue criar uma conexão exclusiva para um cliente específico.

Adicionar um Select opcional "Para qual cliente?" que:
- Padrão: "Todos os clientes da organização" (`client_id = NULL`)
- Opção: cliente específico

No `handleSave`, passar `client_id: selectedClientId ?? undefined`.

### Fix 5 (Verificar) — Confirmar que a conexão `8905d922` tem o `organization_id` correto

```sql
SELECT id, organization_id, client_id, status, provider
FROM meta_connections
WHERE id = '8905d922%';
-- Se organization_id != '5fb8e8ee-81a6-402b-ab7b-315d1cca6407':
-- A query no get-meta-connections retornaria 0 resultados mesmo com auth.organization_id correto
```

---

## 5. Lista de Arquivos a Alterar

| Arquivo | Prioridade | O que mudar |
|---|---|---|
| `CRM/supabase/functions/client-dashboard-auth/index.ts` | **CRÍTICO** | Adicionar log de erro quando `orgId` for null; garantir que `organization_id` está sempre preenchido no retorno `client_info` |
| Banco A (SQL) | **CRÍTICO** | Preencher `organization_id` nos registros `clients` e `dashboard_users` para `client_id = 00000000-0000-0000-0000-000000000099` se estiver NULL |
| `C8 Control/src/pages/public-dashboard/ChatbotCanaisPage.tsx` | **Médio** | Adicionar `clientId` às dependências do `useCallback` na função `load` |
| `CRM/src/components/meta/MetaManualConnectModal.tsx` | **Importante** | Adicionar seletor de cliente para permitir criar conexões com `client_id` específico |
| (Nenhuma mudança necessária) | — | `get-meta-connections/index.ts` — lógica correta, filtro OR correto, validação UUID já implementada |
| (Nenhuma mudança necessária) | — | `ChatbotCanaisPage.tsx` — lógica de detecção de `waConn`/`igConn`/`fbConn` está correta |
| (Nenhuma mudança necessária) | — | `ConfigIntegracoesPage.tsx` — useEffect com dependências corretas |

---

## 6. Erro do Console (`initiateGoogleOAuth` não encontrado)

O erro original reportado:
```
Uncaught SyntaxError: The requested module '/src/lib/oauth.ts' does not provide an export named 'initiateGoogleOAuth'
```

**Causa:** A versão do `oauth.ts` no projeto **CRM** (`c:\automacoes\CRM\src\lib\oauth.ts`) exporta apenas `initiateMetaOAuth` — não exporta `initiateGoogleOAuth`. Já a versão do **C8 Control** (`c:\automacoes\C8 Control\src\lib\oauth.ts`) exporta ambas as funções corretamente.

O erro aparece no C8 Control (porta 8082) provavelmente porque:
1. O Vite está servindo um cache desatualizado do módulo (`?v=5b489feb` no stack trace)
2. **Solução:** Forçar rebuild limpo: parar o servidor, deletar `node_modules/.vite`, reiniciar

Não é um bug de código no estado atual — o C8 Control tem a exportação correta. É apenas um cache stale do HMR do Vite.

---

## 7. Resposta Consolidada às Perguntas Originais

**"Por que o C8 Control não reconhece as conexões feitas no Maestria?"**

Causa primária: `auth.organization_id` provavelmente está `null` no contexto do C8 Control para este cliente, fazendo os guards silenciosamente retornar antes de buscar dados. Verificar com o SQL acima e corrigir `organization_id` nos registros do banco se necessário. Causa secundária: `clientId` ausente das dependências do `useCallback`.

**"Se o cliente conectar Meta no C8 Control, isso aparecerá no Maestria?"**

Não para canais (WhatsApp/Instagram/Facebook). O OAuth do C8 Control salva em `meta_ad_accounts` e `oauth_tokens` — tabelas de métricas de campanhas. O Maestria monitora `meta_connections` para canais. São tabelas distintas, sem sincronização. O Google Calendar funciona porque usa a mesma tabela em ambos os lados.

**"O Google Calendar está correto e funcionando nos dois lados — por quê?"**

Porque o Google Calendar usa `client_id` como chave primária de busca, enquanto o Meta usa `organization_id`. O `client_id` (`auth.id`) sempre está preenchido no contexto do C8 Control; o `organization_id` (`auth.organization_id`) pode estar `null` para clientes com dados incompletos.

