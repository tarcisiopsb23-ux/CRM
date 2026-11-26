# Relatório de Debug: Conexão Meta e Botões de Integração

**Data:** investigação read-only  
**Escopo:** C8 Control – `localhost:8082`  
**Problemas investigados:**
1. Canais Meta (WhatsApp, Instagram, Facebook) aparecem como "Não configurado"
2. Botões "Conectar com Meta Ads" e "Conectar com Google Ads" sumiram da página de Integrações

---

## Resumo Executivo

**Problema 1 (Canais Meta):** A lógica de detecção de canais nos componentes `ChatbotCanaisPage` e `ConfigIntegracoesPage` é *correta* e *funcionaria* com os dados existentes. O problema está na **Edge Function `get-meta-connections`**: ela exige `organization_id` no body e faz `.or(`client_id.eq.${client_id},client_id.is.null`)` — portanto se `auth.organization_id` for `undefined` no momento do fetch, a EF retorna erro 400 e `setConns([])`. O campo `organization_id` em `ClientInfo` não é retornado pela Edge Function `client-dashboard-auth` para o contexto `auth`, então **`auth.organization_id` provavelmente é `undefined`**, fazendo o guard `if (!organizationId) { setMetaLoading(false); return; }` disparar sem nunca chamar a EF.

**Problema 2 (Botões Ads):** O componente `OAuthIntegrations` (que contém os botões "Conectar com Meta Ads" e "Conectar com Google Ads") **não está importado nem renderizado** em nenhum lugar do C8 Control. O arquivo existe em `src/components/integrations/OAuthIntegrations.tsx` mas zero arquivos do C8 Control fazem `import ... OAuthIntegrations`. A `ConfigIntegracoesPage` foi reescrita para mostrar apenas a seção "Canais Meta" (status read-only) e o UTM Builder, **removendo completamente a seção de Automações/Métricas de Campanhas (Meta Ads + Google Ads)**.

---

## Problema 1 — Conexão Meta Não Reconhecida

### Evidência: lógica de detecção (correta, não é o bug)

**`ChatbotCanaisPage.tsx` linhas 72–84:**
```ts
const waConn = conns.find(c =>
  c.status === "active" &&
  (c.whatsapp_phone_number_id || c.waba_id ||
   c.provider === "whatsapp" || c.provider === "meta_multi")
) ?? null;
```

Com a conexão ativa (`status="active"`, `provider="meta_multi"`, `whatsapp_phone_number_id="1108254052366593"`), essa lógica **passaria** — `c.status === "active"` é true e `c.whatsapp_phone_number_id` é truthy. O mesmo vale para `igConn` e `fbConn`.

### Evidência: o guard que bloqueia tudo

**`ChatbotCanaisPage.tsx` linha 58:**
```ts
const organizationId = auth?.organization_id as string | undefined;
...
if (!organizationId) return;  // linha 62: retorna sem chamar a EF
```

**`ConfigIntegracoesPage.tsx` linhas 68–70:**
```ts
useEffect(() => {
  if (!auth?.organization_id) { setMetaLoading(false); return; }
  ...
}, [auth?.organization_id, auth?.id]);
```

Se `auth.organization_id` for `undefined`, ambas as páginas retornam `[]` sem fazer nenhum fetch.

### Evidência: `organization_id` no contexto de auth

**`ClientAuthContext.tsx` — interface `ClientInfo` (linha 36–50):**
```ts
export interface ClientInfo {
  id: string;
  organization_id: string;   // ← existe na interface
  name: string;
  ...
}
```

O campo existe na interface. A questão é se ele é preenchido no login.

**`PublicDashboardLoginPage.tsx` linhas 168–196 (construção de `auth`):**
```ts
const auth: ClientAuth = {
  id:              bankAClientInfo.id,
  organization_id: bankAClientInfo.organization_id,  // ← depende do que a EF retorna
  ...
};
```

A EF `client-dashboard-auth` precisa retornar `client_info.organization_id`. Se o campo não estiver no retorno da EF ou o cliente não tiver `organization_id` preenchido no Banco A, então `auth.organization_id` ficará `undefined`.

### Evidência: EF `get-meta-connections` filtra por `organization_id`

**`CRM/supabase/functions/get-meta-connections/index.ts` linhas 45–57:**
```ts
if (!organization_id) {
  return json({ error: "organization_id é obrigatório" }, 400);
}
...
let q = admin
  .from("meta_connections")
  .select(...)
  .eq("organization_id", organization_id)
  .not("status", "in", '("deleted")');

if (client_id) {
  q = q.or(`client_id.eq.${client_id},client_id.is.null`);
}
```

O filtro adicional por `client_id` está correto — inclui conexões onde `client_id = '00000000-0000-0000-0000-000000000099'` ou `client_id IS NULL`. A conexão ativa tem `client_id = '00000000-0000-0000-0000-000000000099'`, então seria incluída.

O campo `client_id` **é retornado** no SELECT da EF (linha do select inclui `client_id` na string de campos selecionados).

### Causa raiz do Problema 1

Dois candidatos, em ordem de probabilidade:

**Candidato A (mais provável): `auth.organization_id` está `undefined`**  
A EF `client-dashboard-auth` não retorna `organization_id` em `client_info`, ou o cliente `00000000-0000-0000-0000-000000000099` não tem `organization_id` preenchido na tabela `clients` do Banco A. O guard `if (!organizationId) return` dispara silenciosamente e os canais ficam vazios.

**Candidato B (secundário): EF deployada no CRM, não no projeto correto**  
A `get-meta-connections` vive em `CRM/supabase/functions/`. Se o `VITE_SUPABASE_URL` do C8 Control apontar para o projeto Supabase do CRM (Banco A da agência), a busca funciona. Se apontar para outro projeto (Banco B do cliente), a EF não existe lá e retornaria 404/erro.

**Para verificar Candidato A:** Abrir DevTools → Application → Session Storage → `client_auth_v2_teste-agencia-c8` → verificar se `organization_id` está preenchido no JSON.

**Para verificar Candidato B:** Checar `c:\automacoes\C8 Control\.env` ou `.env.local` — `VITE_SUPABASE_URL` deve ser a URL do projeto Supabase do CRM/Banco A.

---

## Problema 2 — Botões Meta Ads e Google Ads Sumiram

### Evidência: `OAuthIntegrations` não está importado em lugar nenhum

Busca em todo `c:\automacoes\C8 Control\src\**\*.{ts,tsx}` por `OAuthIntegrations`: **zero matches**.

O arquivo existe: `c:\automacoes\C8 Control\src\components\integrations\OAuthIntegrations.tsx`  
Contém exatamente os botões "Conectar com Meta" e "Conectar com Google".  
Mas não é importado por nenhuma página do C8 Control.

### Evidência: `ConfigIntegracoesPage` atual não inclui a seção de Ads

O arquivo `ConfigIntegracoesPage.tsx` contém exatamente estas seções (na ordem):
1. **Google Calendar** (condicional: `agendaEnabled`)
2. **Canais Meta** (status read-only: WhatsApp, Instagram, Facebook)
3. **UTM Builder**

A seção "Automações e Métricas de Campanhas" (Meta Ads + Google Ads OAuth) foi **removida** de `ConfigIntegracoesPage` em algum refactor recente. O componente `OAuthIntegrations` ficou como arquivo órfão.

### Causa raiz do Problema 2

A `ConfigIntegracoesPage` foi reescrita sem incluir `OAuthIntegrations`. Os botões de conexão OAuth para Meta Ads e Google Ads precisam ser re-adicionados à página, usando o componente que já existe.

---

## Fixes

### Fix 1 — Verificar e corrigir `auth.organization_id`

**Passo 1 (diagnóstico):** No browser com o cliente logado:
```js
// Console DevTools
JSON.parse(sessionStorage.getItem('client_auth_v2_teste-agencia-c8')).organization_id
```
Se retornar `undefined`, o bug está na EF `client-dashboard-auth`.

**Passo 2 (fix na EF `client-dashboard-auth`):**  
Arquivo: `CRM/supabase/functions/client-dashboard-auth/index.ts`  
Garantir que `client_info` inclua `organization_id`:
```ts
// No SELECT da tabela clients (ou na query que busca client_info):
const { data: clientData } = await admin
  .from("clients")
  .select("id, organization_id, client_name, ...")
  .eq("id", clientId)
  .single();

// No retorno:
return json({
  session,
  client_info: {
    id: clientData.id,
    organization_id: clientData.organization_id,  // ← garantir que está aqui
    ...
  },
  user: { ... },
});
```

**Alternativa:** Se `organization_id` já está no retorno mas o cliente não tem o campo preenchido na tabela `clients`, preencher o campo `organization_id` na linha do cliente `00000000-0000-0000-0000-000000000099`.

### Fix 2 — Restaurar botões Meta Ads e Google Ads em `ConfigIntegracoesPage`

**Arquivo:** `c:\automacoes\C8 Control\src\pages\public-dashboard\ConfigIntegracoesPage.tsx`

Adicionar import e renderizar o componente antes ou após a seção "Canais Meta":

```tsx
// Adicionar import no topo:
import { OAuthIntegrations } from "@/components/integrations/OAuthIntegrations";

// Adicionar seção no JSX (após os Canais Meta, antes do UTM Builder):
{/* ── Automações e Métricas de Campanhas ── */}
<Card className="card-surface">
  <CardHeader>
    <CardTitle className="text-base flex items-center gap-2">
      <TrendingUp className="h-4 w-4 text-primary" />
      Automações e Métricas de Campanhas
    </CardTitle>
    <CardDescription>
      Conecte suas contas de anúncios para importar métricas de performance.
    </CardDescription>
  </CardHeader>
  <CardContent>
    <OAuthIntegrations
      clientId={auth?.id ?? null}
      slug={dc.slug}
    />
  </CardContent>
</Card>
```

Também adicionar `TrendingUp` aos imports do `lucide-react`.

---

## Arquivos a Alterar

| Arquivo | O que mudar |
|---|---|
| `CRM/supabase/functions/client-dashboard-auth/index.ts` | Garantir que `organization_id` do cliente está no retorno de `client_info` |
| `C8 Control/src/pages/public-dashboard/ConfigIntegracoesPage.tsx` | Importar `OAuthIntegrations` e renderizar a seção de Ads |

**Sem alterar:**
- `ChatbotCanaisPage.tsx` — lógica correta, só precisa de `auth.organization_id` preenchido
- `get-meta-connections/index.ts` — lógica correta, filtro por `client_id` está implementado
- `OAuthIntegrations.tsx` — componente correto, só precisa ser usado

---

## Notas adicionais

- `waba_id = null` na conexão ativa é um problema separado já identificado. O WhatsApp aparecerá como "Conectado" em `ChatbotCanaisPage` (porque `whatsapp_phone_number_id` está preenchido), mas os templates HSM ficarão bloqueados (a página mostra aviso "WABA ID não configurado" quando `connection.waba_id` é null).
- O login que "volta para a tela de login" mencionado no contexto provavelmente é efeito colateral: se `organization_id` está ausente do `client_info` retornado, pode haver validação que falha silenciosamente e limpa a sessão.
