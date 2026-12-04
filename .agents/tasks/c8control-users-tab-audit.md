# Audit — C8 Control Users Tab / Reenviar Convite / Reset Senha / Security Question

## Resumo

1. **Reenviar Convite não aparece** porque a condição do botão (`C8TenantDetail.tsx`) usa um `useEffect` local que consulta `dashboard_users` com `.eq("client_id", tenant.client_id)` e `.eq("is_support", false)` — mas a tabela `dashboard_users` tem coluna `client_slug`, `client_id` (referente a `clients.id`) **e também `organization_id`**; a query sem filtrar por `organization_id` pode retornar vazio (RLS) ou o `.maybeSingle()` pode falhar silenciosamente, deixando `primaryUserInvitePending` como `null`, e o botão exige `=== true`. Além disso, o botão usa `tenant.primary_user_email` — que só é preenchido quando o campo existe no `crm_client_plans`. O mais provável: a query `dashboard_users` via client anon key (RLS do banco) retorna vazio (sem service-role), então `primaryUserInvitePending` nunca fica `true` → botão nunca renderiza.
2. **Aba Usuários mostra "—"** porque `useCrmClientUsers` tenta `callC8DataApi(organizationId, "users", clientId)` (edge `c8-data-proxy`), que **retorna** `name` (do campo `name` de `dashboard_users`) e `last_access_at` (de `last_seen_at`). Porém `c8-data-proxy` mapeia `u.name` — mas `dashboard_users` usa `full_name` (migration 074), não `name`. Então `name` vem `null` sempre. E `last_seen_at` só é preenchido pela RPC `update_dashboard_user_last_seen` no login (client-dashboard-auth chama em fire-and-forget) — mas para o **usuário principal** nunca logou, então é `null` → mostra "—". Se o C8-data-proxy falhar (RLS/erro), cai no fallback local `crm_client_users`, que **não tem** `last_access_at` nem `name` preenchido por invite. Conclusão: o hook remoto retorna os campos, mas `name` está mapeado da coluna errada; e o fallback local não os tem.
3. **Não existe botão "Reset Senha" por usuário individual** na aba Usuários (`CrmUsersList.tsx` tem apenas "Remover"). `c8-reset-password` aceita apenas `tenant_id` + `resend_invite`, **não aceita `user_id`/`email` individual**. Precisa: estender a edge function para aceitar `user_id` (auth_user_id) ou `email`, e adicionar botão por linha em `CrmUsersList.tsx`.
4. **client-dashboard-auth NÃO verifica `force_password_change`**. Ele faz signIn, atualiza `last_seen`, retorna session/client_info, mas o campo `force_password_change` só é checado no FRONTEND (`PublicDashboardLoginPage.tsx` lê `data.force_password_change` da resposta da EF — que **nunca é setado** pela EF no JSON de retorno). O `c8-reset-password` seta `force_password_change: true` no `user_metadata` via `auth.admin.updateUserById`, mas a EF de login não lê os `user_metadata` do usuário autenticado para incluir na resposta. Resultado: o fluxo de senha forçada está quebrado — login com senha temporária NÃO redireciona para `/set-password` porque `data.force_password_change` é sempre `undefined`.
5. **Existe tela de redefinição de senha forçada** — `src/pages/public-dashboard/SetPasswordPage.tsx` (rota `/public/dashboard/:slug/set-password`) e `RecoverySetPasswordPage.tsx` (rota `/redefine-senha`). O `PublicDashboardLayout` também tem guard que redireciona para `set-password` se `force_password_change` estiver true no sessionStorage. Mas a tela `SetPasswordPage` ainda usa `createClientSupabase` (Banco B legado via `get_client_by_slug` que busca `client_supabase_url`/`client_supabase_anon_key`) — precisa ser migrada para Banco A (o mesmo Supabase do frontend).
6. **Não existe campo de pergunta/resposta secreta em nenhuma tabela SQL** (nenhuma migration cria `secret_question`/`secret_answer_hash`). Existe uma edge function `secret-question` (legada, usava Maestria) que armazena em `user_metadata` do Supabase Auth: `secret_question` e `secret_answer_hash` (SHA-256). Para o C8 Control (Banco A), usar o mesmo padrão (user_metadata) — nenhuma migration de coluna é estritamente necessária, mas pode-se criar uma migration de colunas em `dashboard_users` se preferir persistência relacional. **Recomendação**: usar `user_metadata` (já funciona com a EF `secret-question`) + criar a EF de save/upsert no fluxo do C8 Control, pois a EF atual usa `auth.admin.listUsers()` para procurar por e-mail (ineficiente mas funcional) e o redirect gerado aponta para `/login?reset=1` (Maestria), não para o C8 Control.
7. **Próxima migration disponível: 177** (última é `176_dashboard_users_invite_pending.sql`).

---

## Evidência (por arquivo)

### Frontend

#### `src/components/c8control/C8TenantDetail.tsx`
- Linhas ~150-175: `useEffect` que busca `dashboard_users` filtrando `client_id` + `is_support=false`, ordena por `created_at`, `.limit(1).maybeSingle()` → seta `primaryUserInvitePending = data.invite_pending || data.last_seen_at === null`. Se `data` é `null` (RLS bloqueia / sem linha), `primaryUserInvitePending` permanece `null`.
- Botão "Reenviar Convite" (linha ~860, dentro da aba Plano):
  ```tsx
  {canEdit && tenant.primary_user_email && primaryUserInvitePending === true && (
    <Button ... onClick={handleResendInvite}>
  ```
  Condição tripla: `canEdit` E `tenant.primary_user_email` E `primaryUserInvitePending === true`. Se a query RLS do `dashboard_users` retorna vazio, o estado fica `null` (inicial) e o botão nunca aparece.
- Botão "Reset Senha" (linha ~850): só `canEdit && tenant.primary_user_email` — funciona.
- `handleSendReset` invoca `c8-reset-password` com `{ tenant_id: tenant.client_id }`.
- `handleResendInvite` invoca `c8-reset-password` com `{ tenant_id, resend_invite: true }` e seta `setPrimaryUserInvitePending(true)` localmente (sem persistir).
- Importa `CrmUsersList` de `@/components/clients/CrmUsersList` (aba "usuarios").
- **Problema adicional**: a query `dashboard_users` é feita com o client anôn do frontend (`supabase` de `@/lib/supabase`), sujeita a RLS. Se as policies de `dashboard_users` exigem `organization_id` matching ou role admin, a query pode retornar vazio silenciosamente (o `.then(({data}) => {...})` ignora erro).

#### `src/components/clients/CrmUsersList.tsx`
- Usa `useCrmClientUsers(clientId, organizationId)`.
- Colunas da tabela: **Nome** (`user.name ?? "—"`), **E-mail** (`user.email || "—"`), **Último acesso** (`user.last_access_at` formatado ou `"—"`), **Ações** (apenas botão "Remover", se `user.email && !user.is_support`).
- **Não há botão de "Reset Senha" por linha** — nem "Reenviar Convite" por linha.
- Dialog "Convidar Usuário" (e-mail + nome) via `inviteUser` mutation → EF `crm-manage-user`.

#### `src/hooks/useCrmClientUsers.ts`
- `CrmClientUser` inclui `last_access_at`, `name`, `role`, `active`, `is_support`, `user_id` (opcional), `organization_id`, `client_id`.
- `queryFn`: se `organizationId` presente, chama `callC8DataApi(organizationId, "users", clientId)` (edge `c8-data-proxy`), espera `{ users }`, filtra `active !== false` e `!is_support`. Fallback: `crm_client_users` local (Banco A), filtrando `is_support=false`, `active=true` — **esta tabela não tem `last_access_at`** (o tipo declara mas a query `select("*")` traz o que existe; `crm_client_users` tem colunas `name`, `email`, `active`, `is_primary`, `user_id` — sem `last_access_at`).
- `inviteUser` e `removeUser` via EF `crm-manage-user`.

#### `src/hooks/useC8TenantActions.ts`
- `saveTenant` faz upsert em `crm_client_plans`, auto-registra `primary_user_email` em `crm_client_users`, provisiona via EF `c8-provision-tenant` e `c8-support-user`. Não lê `dashboard_users` — o tenant object em `useC8Tenants` não inclui `invite_pending`/`last_seen_at` (só o `useEffect` local em `C8TenantDetail` busca isso).

#### `src/pages/public-dashboard/SetPasswordPage.tsx`
- Rota `/public/dashboard/:slug/set-password`. Verifica `sessionStorage.client_auth_v2_${slug}` com `force_password_change`; senão redireciona.
- **PROBLEMA**: `handleSubmit` busca `get_client_by_slug` → `client_supabase_url`/`client_supabase_anon_key` (Banco B legado) e usa `createClientSupabase` para `auth.setSession` + `auth.updateUser`. Com Banco B extinto, isso falha ou usa credenciais nulas. Deve usar o `supabase` do Banco A diretamente (a sessão já pertence ao Banco A — a EF `client-dashboard-auth` autentica no Banco A).
- Não pede pergunta de segurança.

#### `src/pages/public-dashboard/RecoverySetPasswordPage.tsx`
- Rota `/redefine-senha` (usada pelo link de recovery). Troca code/hash por sessão, `supabase.auth.updateUser({ password, data: { force_password_change: false } })`. Usa `supabase` do Banco A — correto. Não pede pergunta de segurança.
- `isValidReturnTo` valida origem contra `VITE_CRM_URL`/`VITE_C8_CRM_URL`.

#### `src/pages/PublicDashboardLoginPage.tsx`
- `handleLogin`: chama EF `client-dashboard-auth`, monta `ClientAuth`, salva sessionStorage. Depois: `if (data.force_password_change)` → seta flag e navega para `/${slug}/set-password`. **A EF nunca retorna `force_password_change`** (ver abaixo) — logo o redirect nunca acontece com senha provisória.
- `handleRecovery`: chama EF `c8-forgot-password` com `{ email, slug }`. Não pede resposta secreta.

#### `src/pages/C8ControlLoginPage.tsx`
- Login do C8 Control via `supabase.auth.signInWithPassword` + EF `crm-validate-access` (session_token) → redirect `VITE_C8_CONTROL_URL/auth?...`. Recovery via `c8-forgot-password`. Não lida com `force_password_change` (fluxo de sessão antigo, profile CRM).

#### `src/pages/public-dashboard/ConfigUsuariosPage.tsx`
- Página interna do dashboard do cliente (rota `/configuracoes/usuarios`). Usa `useDynamicClient` → `crm_users` (Banco A via `useDynamicClient`). Tem role selector e desativar; sem reset de senha por usuário; sem `last_seen_at` update em login do usuário convidado (a EF `client-dashboard-auth` só atualiza `dashboard_users.last_seen_at`, não `crm_users`).

### Edge Functions

#### `supabase/functions/c8-reset-password/index.ts`
- Assinatura do body: `{ tenant_id?: string; email?: string; resend_invite?: boolean }` — **não aceita `user_id` individual**; busca sempre o primeiro `dashboard_users` do tenant (`order created_at asc limit 1`), ignora `body.email` na busca (só usa como fallback do `userEmail`).
- Gera temp password (formato `xxxx-xxxx-xxxx`), `auth.admin.updateUserById` com `force_password_change: true` + `temp_password_expires_at` (+72h), seta `invite_pending = true`, `provisioning_status = 'sent'`, envia e-mail via Resend (template `tenant_welcome` ou `password_reset`).
- **Problema**: não expira a senha após 72h (o metadata `temp_password_expires_at` é gravado mas nada verifica); não há pergunta de segurança.

#### `supabase/functions/c8-forgot-password/index.ts`
- Recuperação por e-mail: rate limit (IP 10/min, e-mail 5/min), Profile 2 (auth.users direto, sem slug) e Profile 1 (dashboard_users, com slug). Envia link de recovery via Resend. **Não pede resposta de pergunta secreta** antes de disparar.

#### `supabase/functions/client-dashboard-auth/index.ts`
- Faz signIn no Banco A (formatos internos `email::slug@c8.internal` / `emaillocal_slug@c8.internal`), rate limit, RPC `get_dashboard_user_by_login_key`, fire-and-forget `update_dashboard_user_last_seen`. Retorna `{ session, user, client_info, slug, mode }`. **Não lê `user_metadata.force_password_change` nem o inclui na resposta** → o redirect para set-password nunca dispara.

#### `supabase/functions/secret-question/index.ts`
- Ações `get-question` (por e-mail, sem auth), `verify-answer` (hash SHA-256 normalizado; se correto, gera link recovery com redirect `${APP_URL}/login?reset=1`), `save` (desativado — diz para usar `auth.updateUser`). Armazena em `user_metadata`: `secret_question`, `secret_answer_hash`. Não integrada ao fluxo do C8 Control (redirect errado, sem slug).

#### `supabase/functions/c8-data-proxy/index.ts`
- `action: "users"`: seleciona de `dashboard_users` os campos `id, auth_user_id, real_email, name, role, active, is_support, last_seen_at, invite_pending, created_at` — **`name` não existe** em `dashboard_users` (é `full_name`, migration 074 linha 54); a query deve falhar com `column dashboard_users.name does not exist` → cai no catch e retorna `{ users: [], count: 0 }` → frontend usa fallback local sem last_access_at → "—" em tudo. Mapeia `last_access_at: u.last_seen_at` (correto, se a query funcionasse).

### Banco de Dados

- `migrations/176_dashboard_users_invite_pending.sql`: coluna `invite_pending` (boolean default false) + trigger `trg_clear_invite_pending` (limpa quando `last_seen_at` muda). ✔ Existe.
- `migrations/074_banco_a_auth_multi_tenant.sql`: `dashboard_users` com `full_name`, `last_seen_at`, `role`, `client_id`, `client_slug`, `organization_id`, `auth_user_id`, `real_email`, `login_key`, `active`, `is_support`; RPC `update_dashboard_user_last_seen` (linha ~391).
- Nenhuma migration cria pergunta/resposta secreta em tabela.
- Próximo número de migration: **177**.

---

## Conclusões e Recomendações (nada implementado — read-only)

### R1 — Corrigir botão "Reenviar Convite"
- Tornar a busca de `invite_pending` confiável: mover para uma edge function (ex.: nova ação em `c8-data-proxy`: `primary_user_status` por tenant, com service-role) ou corrigir a query no `C8TenantDetail` (usar `full_name` inexistente não é o caso aqui; o problema é RLS/retorno nulo). Melhor: estender `c8-data-proxy` action `users` já existente (após corrigir `name`→`full_name`) e usar o primeiro usuário (order created_at) como "principal", expondo `invite_pending` e `last_seen_at`.
- Condição do botão: `invite_pending === true` OU `last_seen_at === null` (usuário nunca logou) — já é essa a intenção do `useEffect`; basta a fonte de dados funcionar. Remover dependência de `tenant.primary_user_email` quando o `real_email` vier do `dashboard_users`.

### R2 — Corrigir aba Usuários (Nome e Último acesso)
- Corrigir `c8-data-proxy` action `users`: selecionar `full_name` (não `name`) e mapear `name: u.full_name`. Verificar se `role` e demais colunas existem (sim, na 074).
- Garantir que `update_dashboard_user_last_seen` rode também para o primeiro login (já roda fire-and-forget na EF de auth — ok assim que o usuário logar).
- No fallback local (`crm_client_users`), adicionar join/busca de `last_seen_at` a partir de `dashboard_users` (ou migrar a listagem inteira para `c8-data-proxy`, que é a fonte correta).

### R3 — Botão "Reset Senha" por usuário individual
- Estender `c8-reset-password` para aceitar `user_id` (auth_user_id de dashboard_users) ou `email` + `tenant_id`, selecionando o usuário correto (não só o primeiro). Reutilizar o resto (temp password 72h, force_password_change, invite_pending=true).
- Adicionar botão "Reset Senha" por linha em `CrmUsersList.tsx` (e opcionalmente "Reenviar Convite" quando `invite_pending`/`last_seen_at === null` daquele usuário).

### R4 — force_password_change no login
- Em `client-dashboard-auth`, após signIn bem-sucedido, ler os `user_metadata` do usuário (o response do `/auth/v1/token` inclui `user.user_metadata`) e retornar `force_password_change: <bool>` no JSON. Isso ativa o redirect existente no `PublicDashboardLoginPage`.
- Opcional: também verificar `temp_password_expires_at` (se expirado, negar login com mensagem "Senha temporária expirada — solicite um novo convite").

### R5 — SetPasswordPage no Banco A
- Remover a dependência de Banco B (`get_client_by_slug` + `createClientSupabase`): usar `supabase` (Banco A) com a sessão do sessionStorage (a sessão já é do Banco A). `auth.updateUser({ password, data: { force_password_change: false } })`.
- Incluir os campos de pergunta de segurança (R6) neste formulário.

### R6 — Pergunta de segurança
- Armazenamento: `user_metadata` (`secret_question`, `secret_answer_hash` SHA-256) — mesmo padrão da EF `secret-question`, agora para usuários do Banco A. Nenhuma migration de coluna é obrigatória; se preferir colunas, criar `migrations/177_security_question.sql` em `dashboard_users` (`security_question TEXT`, `security_answer_hash TEXT`, idempotente, `IF NOT EXISTS`) — mas `user_metadata` já cobre e é o caminho mais simples.
- Fluxo "Esqueceu sua senha" (`PublicDashboardLoginPage` view `recovery` + EF `c8-forgot-password`): antes de disparar o e-mail, chamar `secret-question get-question` (pelo e-mail+slug) e exigir a resposta; `verify-answer` deve, ao validar, gerar o link de recovery com redirect para o C8 Control (`/${slug}/redefine-senha` ou `RecoverySetPasswordPage`), não `/login?reset=1`.
- Fluxo "alterar senha no perfil" (não existe hoje no dashboard do cliente — existe apenas SetPassword/Recovery): criar página/section "Alterar senha" com senha antiga, nova, confirmação e resposta da pergunta secreta; ao redefinir, atualizar pergunta+resposta (via `auth.updateUser` com service-role ou EF própria).
- Toda redefinição de senha (SetPassword, Recovery, perfil) deve gravar/atualizar a pergunta e resposta.

### R7 — Migration
- Próximo número: **177**. Qualquer alteração de schema (se adotar colunas de pergunta secreta em `dashboard_users`) deve ser `migrations/177_<descricao>.sql`, idempotente, Banco A (conforme regra bank-b-schema-sync).
