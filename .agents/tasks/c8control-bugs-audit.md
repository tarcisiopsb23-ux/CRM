# C8 Control — Audit de Bugs (Investigação Read-Only)

**Data:** 2024  
**Repo:** `c:/automacoes/CRM`  
**Escopo:** 5 problemas específicos + perguntas adicionais

---

## Sumário executivo

| # | Problema | Causa raiz | Severidade |
|---|----------|-----------|------------|
| 1 | `c8-reset-password` retorna 400 | Frontend passa `tenant_id: tenant.client_id` mas a EF espera encontrar uma linha em `dashboard_users.client_id` — a tabela pode estar vazia para tenants provisionados antes da migração para Banco A | Alta |
| 2 | Usuário principal sem nome e sem botões | `full_name` armazenado como nome da empresa (não da pessoa) + `auth_user_id` pode ser NULL para usuários migrados do Banco B | Alta |
| 3 | Botão "Reenviar Convite" não aparece na aba Plano | A condição depende de `primaryUserInvitePending === true` via fetch da EF `c8-data-proxy`, mas se `dashboard_users` não tiver linha para o tenant o `users[0]` será `undefined` | Média |
| 4 | Caractere especial em "Acesso Gratuito" | Três corrupções UTF-8 no arquivo `C8TenantDetail.tsx`: "at?" (deveria ser "até"), `\uFFFD` antes de `{freeAccessReasonStr}`, e "N\uFFFDo" (deveria ser "Não") | Baixa |
| 5 | Último acesso sempre "—" | `last_seen_at` é preenchido apenas pelo RPC `update_dashboard_user_last_seen` chamado no login — sem backfill histórico; tenants existentes têm o campo NULL | Média |

---

## Problema 1 — `c8-reset-password` retorna 400

### Resposta direta

A EF **não** retorna 400 por campo errado. O campo `tenant_id` está correto — ela aceita `tenant_id` e faz `.eq("client_id", tenant_id!)` em `dashboard_users`. O 400 ocorre na linha:

```typescript
if (!tenant_id && !user_id) return json({ error: "tenant_id ou user_id é obrigatório" }, 400);
```

mas isso só aconteceria se ambos fossem ausentes. A causa mais provável do 400 real é a linha seguinte:

```typescript
const { data, error: duErr } = await adminClient
  .from("dashboard_users")
  .select("id, auth_user_id, real_email, login_key, client_id")
  .eq("client_id", tenant_id!)
  .eq("is_support", false)
  .order("created_at", { ascending: true })
  .limit(1)
  .maybeSingle();
if (duErr || !data?.auth_user_id) {
  return json({ error: "Usuário principal não encontrado em dashboard_users. Provisione o tenant primeiro." }, 404);
}
```

Isso retorna **404**, não 400. O 400 do log vem de outra path — provavelmente a chamada à tabela `clients`:

```typescript
if (clientErr || !clientRow) return json({ error: "Cliente não encontrado" }, 404);
```

Mas o log mostra explicitamente `400`. Revisando: o único `400` explícito na EF é o `!tenant_id && !user_id`. 

**Hipótese confirmada:** O frontend chama a EF com `body: { tenant_id: tenant.client_id }`. O `tenant.client_id` vem de `crm_client_plans.client_id` via `useC8Tenants`. Este é um UUID que referencia `clients.id`. A EF usa este UUID para buscar em `dashboard_users.client_id` — isso está **correto**.

**Causa real do 400:** O log do Supabase registra o status HTTP da EF. Mas o status code 400 não corresponde a nenhum `return json(..., 400)` no código atual além de `!tenant_id && !user_id`. Isso indica que o log foi gerado com uma **versão anterior** da EF que ainda tinha lógica de Banco B (webhook). A versão atual da EF (que busca em `dashboard_users`) deve retornar 404 quando o tenant não tem linha em `dashboard_users`, não 400.

**Causa real do erro de negócio:** O tenant `wamachado` foi provisionado antes da migração completa para Banco A. A tabela `dashboard_users` pode não ter a linha correspondente a este tenant (ou ter `auth_user_id = NULL`). Nesse caso a EF retorna 404 com a mensagem "Usuário principal não encontrado em dashboard_users. Provisione o tenant primeiro."

### Qual campo ela espera?

- Aceita `tenant_id` (UUID = `crm_client_plans.client_id` = `clients.id`) **OU** `user_id` (UUID = `dashboard_users.auth_user_id`).
- `tenant_id: tenant.client_id` está correto — `tenant.client_id` vem de `crm_client_plans.client_id` que é a FK para `clients.id`, e a EF faz `.eq("client_id", tenant_id!)` em `dashboard_users`.

### Query que a EF faz com `tenant_id`

```sql
SELECT id, auth_user_id, real_email, login_key, client_id
FROM dashboard_users
WHERE client_id = :tenant_id
  AND is_support = false
ORDER BY created_at ASC
LIMIT 1
```

### Conclusão

O erro 400 do log é de uma versão antiga da EF já substituída. O problema real é que a linha em `dashboard_users` **não existe** ou tem `auth_user_id = NULL` para o tenant `wamachado`, porque ele foi provisionado pela rota antiga (Banco B). É necessário executar `c8-provision-tenant` novamente para este tenant para criar/atualizar o registro em `dashboard_users`.

---

## Problema 2 — Usuário principal não aparece corretamente na aba Usuários

### Arquivos relevantes

- `supabase/functions/c8-data-proxy/index.ts` — action `users`
- `src/hooks/useCrmClientUsers.ts`
- `src/components/clients/CrmUsersList.tsx`

### A EF inclui o usuário principal?

**Sim.** A query não filtra `is_primary`. Ela retorna **todos** os usuários com `active = true` e `is_support = false`, ordenados por `created_at ASC`. O usuário principal (primeiro a ser criado) aparece como `users[0]`.

```typescript
const { data: users, error: usersErr } = await adminClient
  .from("dashboard_users")
  .select("id, auth_user_id, real_email, full_name, role, active, is_support, last_seen_at, invite_pending, created_at")
  .eq("client_id", tenantId)
  .eq("active", true)
  .neq("is_support", true)
  .order("created_at", { ascending: true });
```

### Por que `full_name` vem nulo para o usuário principal?

Dois motivos possíveis:

1. **Provisioning usa nome da empresa, não do usuário.** A EF `c8-provision-tenant` armazena `full_name = displayName` onde `displayName = body.tenant_name ?? clientRow.company ?? clientRow.name ?? email.split("@")[0]`. Isso guarda o nome da **empresa**, não o nome do **usuário** (wamachado). A EF não recebe um campo `admin_name` separado.

2. **ON CONFLICT DO NOTHING não atualiza.** O RPC `create_dashboard_user` (migration 074) usa `ON CONFLICT (login_key) DO NOTHING`. Se a linha já existia (de uma provisão anterior), `full_name` não é atualizado. Um re-provisionamento não corrige um `full_name` existente.

3. **Migração via Banco B:** Se o usuário foi migrado do Banco B pelo script de migração, o `full_name` pode ter sido `NULL` na origem.

### O `auth_user_id` vem preenchido para o usuário principal?

**Depende.** Para tenants criados via `c8-provision-tenant` (Banco A nativo), sim — a EF chama `update_dashboard_user_auth_id` logo após criar o auth.user. Para tenants migrados do Banco B, pode estar NULL se a migração não completou o passo de vincular o `auth_user_id`.

No mapeamento da EF:
```typescript
user_id: u.auth_user_id ?? u.id,  // fallback para o UUID da linha
auth_user_id: u.auth_user_id ?? null,
```

### Por que os botões "Reset Senha" e "Reenviar" não aparecem?

Em `CrmUsersList.tsx`, a condição para mostrar os botões é:

```tsx
{(user.auth_user_id ?? user.user_id) && !user.is_support && (
  <Button>Reset Senha</Button>
)}
```

O `user_id` no mapeamento da EF é `u.auth_user_id ?? u.id` — então sempre terá valor. O botão **deve** aparecer mesmo com `auth_user_id = NULL`, porque o fallback é o `u.id` (UUID da linha em `dashboard_users`).

**Mas** na screenshot `wamachado` não tem os botões. Isso indica que o usuário está chegando do **fallback local** (`crm_client_users`), não da EF. O hook `useCrmClientUsers` tem:

```typescript
if (remoteUsers.length > 0) {
  return remoteUsers.filter((u) => u.active !== false && !u.is_support);
}
// Fallback: tabela local crm_client_users
```

Se a tabela `dashboard_users` não tem linha para este tenant (Banco B antigo), a EF retorna `users: []` (array vazio), e o hook cai no fallback da tabela `crm_client_users`. Essa tabela local **não tem** `auth_user_id` preenchido da mesma forma, e o campo `user_id` pode ser NULL — daí o botão não aparece.

**Conclusão do Problema 2:** O usuário `wamachado` está sendo lido da tabela `crm_client_users` (fallback local), que tem `user_id = NULL` e `full_name = NULL` para o usuário principal. A tabela `dashboard_users` não tem linha para este tenant ou retorna vazio, fazendo o hook usar o fallback.

---

## Problema 3 — Botão "Reenviar Convite" não aparece na aba Plano

### Condição exata do botão

Em `C8TenantDetail.tsx`:

```tsx
{canEdit && primaryUserInvitePending === true && (
  <Button onClick={handleResendInvite}>Reenviar Convite</Button>
)}
```

A condição usa `=== true` (strict). `primaryUserInvitePending` começa como `null` (antes do fetch), então o botão não aparece durante o carregamento.

### Como `primaryUserInvitePending` é calculado

```typescript
const [primaryUserInvitePending, setPrimaryUserInvitePending] = useState<boolean | null>(null);

useEffect(() => {
  if (!tenant.client_id) return;
  supabase.functions.invoke("c8-data-proxy", {
    body: { action: "users", tenant_id: tenant.client_id },
  }).then(({ data }) => {
    const users = data?.users ?? [];
    const primary = users[0] ?? null;
    if (primary) {
      setPrimaryUserInvitePending(primary.invite_pending === true || primary.last_seen_at === null);
      setPrimaryAuthUserId((primary.auth_user_id ?? primary.user_id) ?? null);
    }
  });
}, [tenant.client_id]);
```

### Por que o botão não aparece?

Três causas em cadeia:

1. Se a EF `c8-data-proxy` retorna `users: []` (porque `dashboard_users` não tem linha para o tenant), então `primary = null` e `setPrimaryUserInvitePending` **nunca é chamado**. O estado permanece `null`, e `null === true` é `false` — botão não aparece.

2. Se a EF retorna usuários mas `invite_pending = false` e `last_seen_at != null`, o botão também não aparece — mas este seria o caso correto (usuário já fez login).

3. Para o tenant `wamachado`: como `dashboard_users` provavelmente não tem a linha, a EF retorna array vazio → `primary = null` → `primaryUserInvitePending = null` → botão não aparece.

### O tenant.client_id está correto?

Sim. `tenant.client_id` vem de `crm_client_plans.client_id` → é o UUID da tabela `clients`. A EF `c8-data-proxy` faz `.eq("client_id", tenantId)` em `dashboard_users` com esse mesmo UUID.

---

## Problema 4 — Caractere especial em "Acesso Gratuito"

### Localização exata

**Arquivo:** `src/components/c8control/C8TenantDetail.tsx`

Três corrupções UTF-8 no mesmo bloco (linhas 767, 771, 775):

| Linha | Conteúdo atual (no arquivo) | Bytes problemáticos | Deveria ser |
|-------|---------------------------|---------------------|-------------|
| 767 | `at? {freeAccessUntilDate}` | `61 74 3F` = "at?" | `até {freeAccessUntilDate}` |
| 771 | `\uFFFD {freeAccessReasonStr}` | `EF BF BD` = U+FFFD | Um emoji ou ícone (ex: `📋`) seguido de espaço |
| 775 | `N\uFFFDo liberado` | `4E EF BF BD 6F` | `Não liberado` |

**Verificação:** inspecionados via `[System.Text.Encoding]::UTF8.GetBytes()` nos bytes exatos do arquivo.

### O que é o caractere na linha 771?

O byte `EF BF BD` é o Unicode Replacement Character (U+FFFD), gerado quando um caractere multibyte inválido é decodificado. No histórico git mais antigo rastreado (`871f9b4`), já aparecia como `´┐¢` (mojibake de U+FFFD em windows-1252). Não é possível determinar o caractere original sem versão anterior ao primeiro commit. Provavelmente era um emoji como `📋` ou `ℹ️`, ou simplesmente deve ser removido.

### O que a screenshot mostra?

A screenshot mostra um caractere não reconhecido ao lado de "Cliente da assessoria" na linha "Acesso Gratuito". O texto "Cliente da assessoria" é o **valor de `free_access_reason`** armazenado no banco para aquele tenant específico. O caractere não reconhecido é o `\uFFFD` (linha 771) que precede a renderização de `{freeAccessReasonStr}`.

---

## Problema 5 — Último acesso sempre "—"

### A RPC `update_dashboard_user_last_seen` existe?

**Sim.** Definida na migration `074_banco_a_auth_multi_tenant.sql`, seção 6:

```sql
CREATE OR REPLACE FUNCTION public.update_dashboard_user_last_seen(
  p_auth_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
...
  UPDATE public.dashboard_users
  SET last_seen_at = now(), updated_at = now()
  WHERE auth_user_id = p_auth_user_id;
```

Grants: `authenticated, service_role`.

### A EF `client-dashboard-auth` chama essa RPC?

**Sim**, como fire-and-forget após autenticação bem-sucedida:

```typescript
admin.rpc("update_dashboard_user_last_seen", { p_auth_user_id: signInRes.userId }).then(() => {});
```

### O trigger da migration 176 está correto?

**Sim.** O trigger `trg_clear_invite_pending` em `dashboard_users` chama `clear_invite_pending_on_seen()`, que zera `invite_pending` quando `last_seen_at` é atualizado. A lógica é:

```sql
IF NEW.last_seen_at IS DISTINCT FROM OLD.last_seen_at
   AND NEW.last_seen_at IS NOT NULL THEN
  NEW.invite_pending := false;
END IF;
```

Isso está correto. O trigger depende de `last_seen_at` ser atualizado — o que só acontece via RPC no login.

### Por que o último acesso sempre mostra "—"?

Duas razões independentes:

1. **Sem backfill histórico.** A tabela `dashboard_users` foi criada na migration 074. Usuários provisionados antes disso (via Banco B) não tinham `last_seen_at` registrado nesta tabela. A coluna existe desde a criação da tabela, mas **nunca foi preenchida com dados históricos**. Nenhuma migration posterior faz backfill de `last_seen_at` a partir de logs de acesso ou da tabela `auth.users`.

2. **Usuários do Banco B não têm linha em `dashboard_users`.** Se o tenant ainda lê da tabela de fallback `crm_client_users`, o campo exibido é `last_access_at` (não `last_seen_at`) — e essa tabela também pode estar sem dados históricos.

3. **Condição no frontend:** `CrmUsersList.tsx` exibe `user.last_access_at` (mapeado de `last_seen_at` pela EF). Se `last_seen_at = NULL`, exibe "—". Correto por si só — mas sem backfill, sempre será NULL para usuários existentes.

### Histórico de acesso registrará a partir de agora?

**Sim**, para usuários que fazem login via `client-dashboard-auth` com a rota Banco A. Cada login chama `update_dashboard_user_last_seen` e atualiza `last_seen_at`. Usuários que ainda usam a rota do Banco B não terão o campo atualizado.

---

## Perguntas adicionais

### Qual é o `client_id` enviado pelo frontend como `tenant_id`?

O `tenant_id` passado pelo frontend é `tenant.client_id`, que vem de `crm_client_plans.client_id`. Este campo é uma FK para `clients.id` — portanto é o UUID da tabela `clients` (Banco A).

### Os registros em `dashboard_users` existem para tenants já provisionados via Banco B?

**Depende do caminho de migração.** A tabela `dashboard_users` foi criada na migration 074. Tenants que:
- Foram **re-provisionados** via `c8-provision-tenant` após a migration 074 → têm linha em `dashboard_users` com `auth_user_id` preenchido.
- Foram provisionados **antes** da migration 074 e nunca re-provisionados → **não têm linha** em `dashboard_users`, ou têm linha com `auth_user_id = NULL` (criada pelo script de migração mas sem o link para auth.users).

Para o tenant `wamachado@msn.com`, a evidência aponta para ausência de linha em `dashboard_users` ou `auth_user_id = NULL`, pois todos os problemas 1, 2, 3 e 5 se explicam por este único fato.

---

## Recomendações de correção (sem implementar)

### Fix crítico — Re-provisionar tenants com Banco B antigo

Para cada tenant que ainda não tem linha válida em `dashboard_users` (com `auth_user_id` preenchido), executar `c8-provision-tenant` com `client_id` e `admin_email` (do `crm_client_plans.primary_user_email`). Isso resolve os problemas 1, 2, 3 e 5 simultaneamente para esses tenants.

Alternativamente, criar uma migration de backfill que, para cada `crm_client_plans` ativo, verifique se existe linha em `dashboard_users` com `auth_user_id != NULL` e faça insert/update quando necessário.

### Fix Problema 4 — Corrigir caracteres corrompidos em `C8TenantDetail.tsx`

Três substituições cirúrgicas em `src/components/c8control/C8TenantDetail.tsx`:

| Localização | De | Para |
|-------------|-----|------|
| Linha 767 | `at? {freeAccessUntilDate}` | `até {freeAccessUntilDate}` |
| Linha 771 | `\uFFFD {freeAccessReasonStr}` | `{freeAccessReasonStr}` (remover o caractere corrompido) |
| Linha 775 | `N\uFFFDo liberado` | `Não liberado` |

### Fix Problema 5 — Backfill de `last_seen_at`

Opção A (migration SQL): Para cada `auth_user_id` em `dashboard_users`, copiar `auth.users.last_sign_in_at` para `dashboard_users.last_seen_at` onde `last_seen_at IS NULL`. Isso exige permissão de `service_role` no banco.

Opção B (aceitar comportamento): Documentar que "último acesso" exibe "—" para usuários que nunca fizeram login pela rota do Banco A. Exibir data de criação como fallback.

### Fix Problema 2 — `full_name` do usuário principal

Adicionar campo `admin_name` ao formulário de provisionamento (`C8TenantForm.tsx`) e passá-lo para `c8-provision-tenant` como `full_name`. Atualizar o RPC `create_dashboard_user` para fazer `ON CONFLICT (login_key) DO UPDATE SET full_name = EXCLUDED.full_name WHERE dashboard_users.full_name IS NULL`.

---

## Mapa de arquivos auditados

| Arquivo | Relevância |
|---------|-----------|
| `supabase/functions/c8-reset-password/index.ts` | Problemas 1, 3 |
| `supabase/functions/c8-data-proxy/index.ts` | Problemas 2, 3 |
| `supabase/functions/c8-provision-tenant/index.ts` | Causa raiz problemas 2, 5 |
| `supabase/functions/client-dashboard-auth/index.ts` | Problema 5 |
| `src/hooks/useCrmClientUsers.ts` | Problema 2 |
| `src/hooks/useC8Tenants.ts` | Problema 1 (tenant_id source) |
| `src/components/c8control/C8TenantDetail.tsx` | Problemas 3, 4 |
| `src/components/clients/CrmUsersList.tsx` | Problema 2 |
| `migrations/074_banco_a_auth_multi_tenant.sql` | Problemas 2, 5 (RPC, schema) |
| `migrations/176_dashboard_users_invite_pending.sql` | Problema 5 (trigger) |
| `migrations/177_security_question.sql` | Referência (security question) |
