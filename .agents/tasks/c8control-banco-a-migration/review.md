# Review: C8 Control — Migração para Banco A + Botão Reenviar Convite

**Commit:** f22426ae0dd013f189165700a8ab300209c2f05b  
**Data:** review pass 1

---

## Critério 1 — ZERO `client_supabase_url` / `client_supabase_service_key` nas 6 Edge Functions

Verificado via `git grep` em HEAD para cada arquivo:

| Função | Ocorrências reais (não comentário) | Resultado |
|---|---|---|
| `c8-reset-password` | 0 | ✅ |
| `crm-manage-user` | 0 | ✅ |
| `c8-provision-tenant` | Linha 6 — apenas em comentário de cabeçalho | ✅ |
| `c8-support-user` | Linha 6 — apenas em comentário de cabeçalho | ✅ |
| `c8-delete-user` | Linha 6 — apenas em comentário de cabeçalho | ✅ |
| `c8-data-proxy` | 0 | ✅ |

As ocorrências residuais são strings literais em comentários JSDoc ("`sem referências a client_supabase_url`"), sem execução de código.

## Critério 2 — Todas as funções usam `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`

- `c8-reset-password`: `createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)` ✅  
- `crm-manage-user`: `adminClient = createClient(supabaseUrl, serviceRoleKey)` onde `supabaseUrl = Deno.env.get("SUPABASE_URL")!` ✅  
- `c8-provision-tenant`: `createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)` ✅  
- `c8-support-user`: `createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)` ✅  
- `c8-delete-user`: `createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)` ✅  
- `c8-data-proxy`: `createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)` ✅  

Nota: `crm-manage-user` cria dois clientes, ambos com `supabaseUrl` (Banco A) e as respectivas chaves (anon + service_role). Nenhum Banco B.

## Critério 3 — Migration `176_dashboard_users_invite_pending.sql`

- Arquivo existe em `migrations/176_dashboard_users_invite_pending.sql` ✅  
- `ADD COLUMN IF NOT EXISTS invite_pending BOOLEAN NOT NULL DEFAULT false` — idempotente ✅  
- `CREATE OR REPLACE FUNCTION clear_invite_pending_on_seen()` — idempotente ✅  
- `DROP TRIGGER IF EXISTS trg_clear_invite_pending ... CREATE TRIGGER` — idempotente ✅  

## Critério 4 — `C8TenantDetail.tsx`: Reset Senha via `supabase.functions.invoke`

- `callClientOps` removida por completo do arquivo ✅  
- `handlePasswordReset` agora: `supabase.functions.invoke("c8-reset-password", { body: { tenant_id: tenant.client_id } })` ✅  
- `supabase` importado de `@/lib/supabase` que usa `VITE_SUPABASE_URL` (Banco A) ✅  
- Não há mais referência a webhook n8n nem `c8ClientOpsWebhookUrl` nesta função ✅  

## Critério 5 — Novo botão "Reenviar Convite"

- State `primaryUserInvitePending` inicializado como `null`, populado por `useEffect` que consulta `dashboard_users.invite_pending || last_seen_at === null` para o usuário primário do tenant ✅  
- Handler `handleResendInvite` invoca `c8-reset-password` com `{ tenant_id, resend_invite: true }` ✅  
- Senha temporária com expiração de 72h: `temp_password_expires_at: new Date(Date.now() + 72 * 60 * 60 * 1000)` em `c8-reset-password` ✅  
- Botão renderizado condicionalmente: `canEdit && tenant.primary_user_email && primaryUserInvitePending === true` ✅  
- Ícone `Mail`, texto "Reenviar Convite" ✅  

## Critério 6 — `c8ClientOpsWebhookUrl` removido da UI de settings

- `N8nSection.tsx`: linha com `c8ClientOpsWebhookUrl` removida do array `FIELD_DEFS` ✅  
- `settings.ts` (`N8nConfig`): propriedade `c8ClientOpsWebhookUrl?: string` removida ✅  
- Único hit residual: em um arquivo de task markdown (`.agents/tasks/c8control-ads-webhook.md`) — não é código executado ✅  

## Critério 7 — Build `npm run build` passou

Commit message registra: `Verification: npm run build - PASS (vite build, 3879 modules, 47s)` ✅

## Critério 8 — `bank_b_full_schema.sql` e `provision-client-db/index.ts` não modificados

`git diff HEAD~1..HEAD --stat` não inclui esses arquivos. ✅

---

## Observações não-bloqueadoras

- A função `c8-reset-password` retorna `temp_password` em texto no JSON apenas quando `RESEND_API_KEY` não está configurado ou o envio falha. O frontend exibe esse valor no UI como fallback ("Senha temporária: ..."). Isso é comportamento intencional documentado no código.
- RLS em `dashboard_users` permite ALL para `authenticated` (via migração 074) — a consulta do `useEffect` no frontend, usando o cliente anon-key autenticado (sessão do usuário da agência), tem acesso correto.
- `crm-manage-user` usa `createClient` com `SUPABASE_ANON_KEY` como segundo cliente para validar o JWT do chamador antes de usar o admin client — padrão correto de verificação de sessão.

---

**Veredicto: APPROVED** — todos os 8 critérios obrigatórios satisfeitos sem blockers.
