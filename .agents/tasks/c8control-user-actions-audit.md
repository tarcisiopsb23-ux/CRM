# Auditoria — Botões de ação de usuário/senha no módulo C8 Control (Maestr.ia)

Investigação read-only. Nenhum arquivo de código foi modificado.

---

## Resumo (respostas diretas)

**Quais botões ainda chamam webhooks n8n em vez de Edge Functions?**

Apenas **um** botão de tratamento de usuário/senha chama webhook n8n:

- **"Reset Senha"** no modal de tenant (`C8TenantDetail.tsx`) → `callClientOps(webhookUrl, "reset_password", ...)` → webhook n8n `c8-client-ops` configurável em `n8nConfig.c8ClientOpsWebhookUrl` (tabela `organization_integrations`, `integration_type = 'n8n'`, chave "C8 Control — Operações" na tela Configurações → n8n).

Os botões **"Sincronizar"** e **"Backfill"** também chamam webhook n8n (`adsWebhookUrl` via `callAdsWebhook`), mas são de métricas de Meta/Google Ads, não de usuário/senha.

Todos os demais botões (Suspender, Bloquear, Liberar/Reativar, Cancelar, Renovar, Revogar/Liberar Acesso Gratuito, Excluir, convidar/remover usuário) operam direto no Banco A (queries Supabase, RPCs ou Edge Functions) — **porém várias das Edge Functions por trás deles ainda escrevem no "Banco B" legado** (`clients.client_supabase_url` / `client_supabase_service_key`), que segundo a regra `bank-b-schema-sync` não existe mais.

**Existe Edge Function para reset de senha / suspensão / revogação?**

- Reset de senha: **sim, duas** — `supabase/functions/c8-reset-password/index.ts` (senha temporária + e-mail Resend, 72h) e `supabase/functions/c8-forgot-password/index.ts` (link de recuperação; usado pelo botão de reset na aba de usuários do C8ControlTab). **Ambas ainda miram o Banco B** (`c8-reset-password` exige `client_supabase_url`; `c8-forgot-password` lê `dashboard_users` do Banco A — este é o caminho correto pós-migração).
- Suspensão: **não** — é update direto em `crm_client_plans.subscription_status` no Banco A pelo hook `useC8TenantActions.suspendTenant`.
- Revogação de acesso gratuito: **não** — RPC `revoke_c8_free_access` no Banco A (migration 048).

**Como o convite inicial é enviado?**

Pela Edge Function `c8-provision-tenant` (invocada em `saveTenant` do `useC8TenantActions.ts`), com `send_welcome_email` = checkbox "enviar credenciais". Ela gera senha temporária, define `force_password_change: true` e `temp_password_expires_at = now + 72h`, e envia e-mail via Resend (template `tenant_welcome`). **Porém cria/atualiza o usuário no Banco B** (`bankBAdmin.auth.admin.createUser`, lendo `clients.client_supabase_url`), não na tabela `dashboard_users` do Banco A. O convite de usuários adicionais (aba Usuários) usa a Edge Function `crm-manage-user` (action `invite`) — que **também opera no Banco B**. `partner-invite` é do Portal Parceiro (fluxo separado, já 100% Banco A, com token de 72h em `partner_invite_tokens`).

**Existe campo de controle de 'primeiro acesso' / 'convite pendente'?**

- Em `dashboard_users` (Banco A, migration 074): **existe `last_seen_at`** (atualizado por trigger no login) — `last_seen_at IS NULL` é o sinal de "nunca acessou". **Não existe** campo explícito de convite pendente/primeiro acesso.
- Em `crm_client_plans` (Banco A): existe `provisioning_status` (`pending`/`sent`/`confirmed`) e `provisioned_at` — 'confirmed' é setado quando o usuário reseta a senha (ver `c8-reset-password` linha ~152), funcionando como proxy indireto de "acesso concluído".
- Em `crm_client_users` (Banco A): existe `active`, `is_primary`, `last_access_at` — sem campo de convite pendente.

---

## Mapa completo dos botões

### Modal de tenant — `src/components/c8control/C8TenantDetail.tsx`

| Botão | Handler | Destino | Banco |
|---|---|---|---|
| Editar | `onEdit` (abre `C8TenantForm`) | — | — |
| Sincronizar | `handleSyncTenant` (linha ~437) | **webhook n8n** `adsWebhookUrl` via `callAdsWebhook` (action `sync`) | n8n (Ads, não usuário) |
| Backfill | `handleBackfillTenant` (linha ~455) | **webhook n8n** `adsWebhookUrl` (action `backfill`) | n8n (Ads, não usuário) |
| Suspender | `handleSuspend` → `actions.suspendTenant` | update direto `crm_client_plans.subscription_status='suspenso'`, `suspended_at` | **Banco A** ✔ |
| Liberar/Reativar | `handleUnblock` → `actions.unblockTenant` / `reactivateTenant` | update direto `crm_client_plans` + `clients.c8_control_enabled` | **Banco A** ✔ |
| Bloquear | `handleBlock` → `actions.blockTenant` | update `crm_client_plans` + revoga `crm_sessions.revoked=true` | **Banco A** ✔ |
| Cancelar | `handleCancel` → `actions.cancelTenant` | update `crm_client_plans` + `clients` | **Banco A** ✔ |
| Renovar | `handleRenew` → `actions.renewContract` | update `crm_client_plans.contract_end` + `contracts.end_date` | **Banco A** ✔ |
| **Reset Senha** | `handleSendReset` (linha ~613) | **webhook n8n** `c8ClientOpsWebhookUrl`, action `reset_password` | **n8n → Banco B (legado)** ✘ |
| Revogar Acesso Gratuito | `handleRevokeFreeAccess` | RPC `revoke_c8_free_access` | **Banco A** ✔ |
| Liberar Acesso Gratuito | `handleGrantFreeAccess` | RPC `grant_c8_free_access` | **Banco A** ✔ |
| Excluir (deleteTenant no form/list) | `actions.deleteTenant` | Edge Functions `c8-delete-user` (2×: principal + suporte) + deletes Banco A | **EF mira Banco B** ✘ |
| Usuários (aba) | `CrmUsersList` → `useCrmClientUsers` | EF `crm-manage-user` (invite/remove) | **EF mira Banco B** ✘ |

### Salvar plano — `useC8TenantActions.saveTenant`

Chama (fire-and-forget, via `fetch` com token de sessão):
1. Edge Function `c8-provision-tenant` (com `send_welcome_email`) — **mira Banco B** ✘ (gera senha 72h + e-mail Resend)
2. Edge Function `c8-support-user` (action `provision`, usuário de suporte) — **mira Banco B** ✘
3. Edge Function `c8-sync-payments` — sincronização financeira

### Aba C8 Control no cliente — `src/components/clients/C8ControlTab.tsx`

- **Convidar usuário** → `useCrmClientUsers.inviteUser` → EF `crm-manage-user` action `invite` — **mira Banco B** ✘
- **Remover usuário** → EF `crm-manage-user` action `remove` — **mira Banco B** ✘
- **Reset senha (por usuário da lista)** → `handleResetPassword` (linha ~387) → Edge Function `c8-forgot-password` (POST `{email}`) — lê `dashboard_users` do Banco A ✔ (padrão correto)

### Listagem de usuários (fonte de verdade)

`useCrmClientUsers` tenta primeiro `callC8DataApi` → Edge Function `c8-data-proxy` (action `users`) — **consulta o Banco B** de cada cliente ✘; fallback local: tabela `crm_client_users` no Banco A.

---

## Edge Functions existentes relacionadas (inventário)

| Função | O que faz | Banco alvo |
|---|---|---|
| `c8-provision-tenant` | Cria/atualiza usuário principal, senha temp 72h, e-mail boas-vindas Resend | **Banco B** ✘ |
| `c8-reset-password` | Reset/criação de senha do usuário principal + e-mail | **Banco B** ✘ |
| `c8-forgot-password` | Link de recuperação por e-mail | **Banco A** (dashboard_users) ✔ |
| `crm-manage-user` | invite / remove de usuários do dashboard | **Banco B** ✘ |
| `c8-support-user` | provision/remove/check do usuário de suporte | **Banco B** ✘ |
| `c8-delete-user` | Exclui usuário do auth | **Banco B** ✘ |
| `c8-data-proxy` | Leitura de dados (users, all_tenants_summary) | **Banco B** ✘ |
| `c8-sync-tenants` / `c8-sync-payments` | Sincronização de dados | misto |
| `tenant-status` | Status do tenant p/ frontend do C8 (cache `tenant_config_cache`) | Banco A ✔ |
| `client-dashboard-auth` | Login do dashboard (login_key em dashboard_users) | **Banco A** ✔ |
| `partner-invite` | Convite de parceiro (portal Parceiro), token 72h | **Banco A** ✔ (fluxo separado) |
| `provision-client-db` / `bank_b_full_schema.sql` | **Legado — não tocar** (regra workspace) | — |

## Tabelas relevantes no Banco A (migrations/)

- **`dashboard_users`** (migration `074_banco_a_auth_multi_tenant.sql`): login_key `email::slug`, real_email, auth_user_id (auth.users Banco A, e-mail interno `<email>::<slug>@c8.internal`), role, active, is_support, **last_seen_at** (sinal de primeiro acesso), bank_b_user_id. RPCs `get_dashboard_user_by_login_key`, `create_dashboard_user`, `update_dashboard_user_auth_id`.
- **`client_crm_users`** (migration `065_bank_b_to_bank_a_migration.sql`): espelho de crm_users; view de compat `crm_users` (migration 077).
- **`crm_client_users`** (registro local; fallback da listagem).
- **`crm_client_plans`**: `subscription_status` (ativo/bloqueado/suspenso/cancelado), `suspended_at`, `blocked_reason`, `provisioning_status`, `provisioned_at`, `c8_activation_status` (migration 047), `primary_user_email`, `modules_config`.
- **`c8_free_access`** (migration 048): RPCs `grant_c8_free_access` / `revoke_c8_free_access`.
- **`partner_invite_tokens`** (supabase/migrations/00128): tokens 72h — modelo a imitar para convite pendente.
- Última migration em `migrations/`: `175_crm_pipeline_limits.sql` → próxima = `176_...`.

---

## Conclusões

1. **Único botão de usuário/senha via n8n**: "Reset Senha" do `C8TenantDetail` (`c8ClientOpsWebhookUrl` → n8n `c8-client-ops`). Deve virar Edge Function do Banco A.
2. **Padrão legado Banco B espalhado nas EFs**: `c8-provision-tenant`, `crm-manage-user`, `c8-support-user`, `c8-delete-user`, `c8-reset-password`, `c8-data-proxy` todas leem `clients.client_supabase_url`/`client_supabase_service_key`. Como o Banco B não existe mais, convites/remoções/resets falham silenciosamente (fire-and-forget com `console.warn`) ou com erro "sem Banco B configurado".
3. **O fluxo correto já existe parcialmente**: `c8-forgot-password` + `client-dashboard-auth` + `dashboard_users` (Banco A) mostram o caminho: auth.users do Banco A com e-mail interno `<email>::<slug>@c8.internal`, `create_dashboard_user`, login por `login_key`.
4. **Não há campo explícito de "convite pendente"**: `last_seen_at IS NULL` em `dashboard_users` (ou `last_access_at` em `crm_client_users`) é o sinal disponível para "ainda não acessou". O botão de reenvio pedido pelo usuário pode se basear nisso, ou receber coluna dedicada via migration 176.

## Recomendações (nada implementado)

1. **Migrar "Reset Senha"** do webhook n8n para uma Edge Function do Banco A (ex.: reescrever `c8-reset-password` para operar em `dashboard_users`/auth.users do Banco A, mantendo senha temporária de 72h + Resend, reusando `create_dashboard_user`).
2. **Reescrever `crm-manage-user` (invite/remove) e `c8-provision-tenant`** para criar/remover usuários no auth do Banco A + `dashboard_users`, sem tocar `client_supabase_url`.
3. **Novo botão "Reenviar Convite/Boas-vindas"** no `C8TenantDetail`, exibido quando o usuário principal tem `last_seen_at IS NULL` (ou campo novo `invite_pending` em `dashboard_users` via migration `176_...`), regenerando senha temporária com validade de 72h — mesma mecânica do convite inicial (`force_password_change`, `temp_password_expires_at`), e-mail `tenant_welcome`.
4. **Descontinuar o uso de `c8-data-proxy`** como fonte de verdade de usuários; usar `dashboard_users` do Banco A.
5. Remover da UI de configurações o campo `c8ClientOpsWebhookUrl` (N8nSection.tsx linha 47) quando o botão de reset for migrado.
6. Nova tabela/coluna de convite pendente, se necessária, via migration numerada idempotente em `migrations/176_...sql` (regra `bank-b-schema-sync`).
