# Investigação: Senha Temporária com Validade de 72 Horas — Maestria / C8 Control

## Resposta Resumida

A geração de senha temporária para usuários do C8 Control ocorre em **quatro Edge Functions** do projeto Maestria (Banco A). Todas já calculam `temp_password_expires_at = now + 72h` e gravam esse valor em `user_metadata`, mas **nenhuma das funções de login verifica esse campo no momento da autenticação**. A validade de 72 horas existe no dado, mas não é aplicada: um usuário pode fazer login com a senha temporária vencida sem receber erro. Além disso, `client-dashboard-auth` nunca retorna `force_password_change` ao frontend, tornando o bloqueio de troca de senha inoperante para o fluxo principal de login do C8 Control.

---

## Evidências por Arquivo

### 1. Geração da senha temporária

#### `supabase/functions/c8-reset-password/index.ts`
Função principal chamada pela interface Maestria quando um admin redefine a senha de um cliente do C8 Control. Opera no **Banco B** do cliente (cliente específico).

**Função `generateTempPassword()`** (linha ~43):
```ts
function generateTempPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const groups = 3; const groupLen = 4;
  // gera 3 grupos de 4 chars separados por "-"
  // ex.: "xkm2-nq4r-h7wz"
}
```

**Onde grava a senha e os metadados** (linhas ~109–135):
- Se o usuário **já existe** no Banco B: chama `bankBAdmin.auth.admin.updateUserById` com:
  ```ts
  user_metadata: {
    force_password_change:    true,
    temp_password_expires_at: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
  }
  ```
- Se o usuário **não existe** no Banco B: chama `bankBAdmin.auth.admin.createUser` com os mesmos campos em `user_metadata`.

Esses metadados ficam em `auth.users.raw_user_meta_data` do **Banco B** do cliente.

---

#### `supabase/functions/crm-manage-user/index.ts`
Cria novos usuários de dashboard (Banco A — um `auth.user` por par email × cliente). Grava em `user_metadata`:
```ts
force_password_change:    true,
temp_password_expires_at: new Date(Date.now() + 72*60*60*1000).toISOString(),
```
(linhas ~160–161). A senha gerada pela função local `generatePassword()` tem 12 chars (lower + upper + digits + special).

---

#### `supabase/functions/validate-access/index.ts` — ação `invite` e `resend-invite`
Convite de usuários para tenants do C8 Control Parceiro/Multi-tenant. Grava `force_password_change: true` em `user_metadata` ao criar usuário (linha ~194) e ao reenviar convite (linha ~303). **Não grava `temp_password_expires_at`** — lacuna neste fluxo.

---

#### `supabase/functions/provision-tenant/index.ts`
Provisiona o admin de um novo tenant. Grava `force_password_change: adminPassword ? true : false` (linhas ~341, ~416). **Não grava `temp_password_expires_at`** quando `adminPassword` é fornecida — lacuna.

---

#### `supabase/functions/c8-provision-tenant/index.ts`
Provisiona clientes a partir do Maestria. Mesmo padrão de `force_password_change` + `temp_password_expires_at` nos metadados (linhas ~119–120 e ~134–135).

---

### 2. Armazenamento

| Local | Tabela / campo | Descrição |
|-------|----------------|-----------|
| Banco B (cliente específico) | `auth.users.raw_user_meta_data` | Chave `force_password_change` (bool) e `temp_password_expires_at` (ISO string). Usada por `c8-reset-password`. |
| Banco A (multi-tenant) | `auth.users.raw_user_meta_data` | Mesmo padrão. Usada por `crm-manage-user`, `validate-access`, `provision-tenant`. |
| Banco A | `c8_support_passwords` | Tabela `public.c8_support_passwords` (migration `00136_c8_support_passwords.sql`): colunas `password TEXT`, `organization_id`, `client_id`, `c8_user_id`. **Não tem `expires_at`** — senha de suporte não expira. |

Não existe tabela dedicada de "tokens de senha temporária" para o fluxo principal de reset do C8 Control. O mecanismo de token com `expires_at` que existe em `c8_password_reset_tokens` (Banco B) e `set_password_tokens` (Banco A) é para o fluxo de **convite de colaboradores**, não para o reset de senha de clientes. O `set_password_tokens.expires_at` é gerado com `NOW() + INTERVAL '72 hours'` na RPC `create_set_password_token` (migration `00111_set_password_tokens.sql`, linha ~37).

---

### 3. Mecanismos de expiração existentes

| Mecanismo | Onde | Status |
|-----------|------|--------|
| `temp_password_expires_at` em `user_metadata` | `c8-reset-password`, `crm-manage-user`, `c8-provision-tenant` | **Gravado mas nunca lido/verificado no login** |
| `set_password_tokens.expires_at` | Tabela `set_password_tokens`; RPC `consume_set_password_token` | **Verificado** — `AND expires_at > NOW()` na query de consumo |
| `c8_password_reset_tokens.expires_at` | Tabela `c8_password_reset_tokens`; RPCs `validate_c8_reset_token` / `consume_c8_reset_token` | **Verificado** — `AND expires_at > NOW()` |
| `used_at` nos tokens | Ambas as tabelas acima | Marca o token como usado — funciona corretamente |

---

### 4. O que acontece após o uso ou expiração

#### Fluxo de login principal — `client-dashboard-auth/index.ts`
A função de login do C8 Control usa `fetch` para autenticar na API GoTrue do Supabase (`/auth/v1/token?grant_type=password`). O JWT retornado pela API já inclui os `user_metadata`, mas **a Edge Function não os lê nem os propaga**. A resposta final da Edge Function não contém `force_password_change` nem qualquer referência a expiração:
```ts
return json({
  session: signInRes.session,
  user: { id, email, full_name, role },
  client_info: { ... },
  slug: slugNorm,
  mode: "bank_a",
});
// NÃO retorna: force_password_change
```

O frontend em `PublicDashboardLoginPage.tsx` (linha 187) faz:
```ts
if (data.force_password_change) {
  // redireciona para /set-password
}
```
Mas como `data.force_password_change` nunca é retornado pela Edge Function, **essa verificação nunca dispara** no fluxo de login do C8 Control.

#### Fluxo de Banco B — `c8-reset-password/index.ts`
O reset grava `force_password_change: true` e `temp_password_expires_at` nos metadados do Banco B. A `SetPasswordPage` do dashboard público lê `force_password_change` do `sessionStorage` local (`client_auth_v2_${slug}`). Para que essa flag chegue ao frontend, o login precisaria:
1. Depois de autenticar, buscar os `user_metadata` do usuário do Banco B.
2. Verificar se `temp_password_expires_at < now()` → se vencido, rejeitar o login.
3. Incluir `force_password_change` na resposta.

Nada disso acontece atualmente.

#### Senha de suporte (`c8-support-user/index.ts`)
A senha do usuário de suporte é armazenada em `c8_support_passwords.password` (texto simples) e **não tem nenhum mecanismo de expiração**. Atualiza ao chamar `action: provision` novamente.

---

## Fluxo Completo Atual (diagrama simplificado)

```
Admin (Maestria)
  → chama c8-reset-password
      → grava senha em auth.users do Banco B
      → grava user_metadata { force_password_change: true, temp_password_expires_at: +72h }
      → envia e-mail com senha temporária

Usuário
  → acessa /{slug}/login
  → faz login via client-dashboard-auth
      → autentica contra Banco A (email interno)
      → retorna session, user, client_info  ← NÃO inclui force_password_change
  → frontend verifica data.force_password_change → undefined → não redireciona
  → usuário acessa o dashboard normalmente, mesmo com senha temporária vencida
```

---

## Lacunas Identificadas

1. **`client-dashboard-auth` não lê nem propaga `force_password_change` ou `temp_password_expires_at`** dos metadados do usuário autenticado. É a lacuna principal.

2. **Não há verificação de expiração no login**: a senha temporária pode ser usada indefinidamente após os 72h, pois o campo `temp_password_expires_at` não é consultado em nenhum ponto do fluxo de autenticação.

3. **`validate-access` (invite/resend-invite)** não grava `temp_password_expires_at`, apenas `force_password_change: true`. A validade de 72h não se aplica a convites de tenant.

4. **`provision-tenant`** não grava `temp_password_expires_at` mesmo quando `adminPassword` é fornecida.

5. **A `SetPasswordPage` do dashboard público** verifica `force_password_change` no `sessionStorage`, mas esse flag nunca chega até lá pelo fluxo atual de login.

---

## Recomendações

### Correção mínima para aplicar a validade de 72h

As mudanças necessárias se concentram em **dois arquivos**:

#### Arquivo 1: `supabase/functions/client-dashboard-auth/index.ts`

Após o `signInRes.ok`, antes de retornar, buscar os metadados do usuário autenticado e verificar a expiração:

```ts
// Após a autenticação bem-sucedida:
const { data: authUser } = await admin.auth.admin.getUserById(signInRes.userId!);
const meta = authUser?.user?.user_metadata ?? {};

// Verificar expiração da senha temporária
const expiresAt = meta.temp_password_expires_at as string | undefined;
if (meta.force_password_change && expiresAt) {
  if (new Date(expiresAt).getTime() < Date.now()) {
    // Senha temporária vencida: rejeitar login e pedir novo reset
    await recordFailure();
    return json({
      error: "A senha temporária expirou (validade: 72 horas). Solicite uma nova senha ao administrador.",
      expired_temp_password: true,
    }, 401);
  }
}

// Na resposta final, incluir o flag:
return json({
  session: signInRes.session,
  user: { ... },
  client_info: { ... },
  slug: slugNorm,
  mode: "bank_a",
  force_password_change: !!meta.force_password_change,  // ← ADICIONAR
});
```

**Por que esse arquivo?** É o único ponto de entrada de autenticação para todos os usuários do dashboard público. Corrigir aqui aplica a regra para 100% dos logins, independente de qual função gerou a senha.

#### Arquivo 2: `src/pages/PublicDashboardLoginPage.tsx`

A lógica de verificação de `force_password_change` já existe (linha 187), mas só não funciona porque a Edge Function não retornava o campo. Com a correção acima, o frontend passa a funcionar sem mudança de lógica.

Opcionalmente, adicionar mensagem específica quando `data.expired_temp_password === true`:
```ts
if (data.expired_temp_password) {
  setError("Senha temporária expirada. Solicite uma nova senha ao administrador.");
  return;
}
```

---

### Correções complementares (menor prioridade)

| Arquivo | Lacuna | Correção |
|---------|--------|----------|
| `supabase/functions/validate-access/index.ts` | `invite` e `resend-invite` não gravam `temp_password_expires_at` | Adicionar `temp_password_expires_at: new Date(Date.now() + 72*60*60*1000).toISOString()` junto com `force_password_change: true` |
| `supabase/functions/provision-tenant/index.ts` | Não grava `temp_password_expires_at` quando `adminPassword` é definido | Mesmo padrão |

---

## Resumo dos Arquivos Envolvidos

| Arquivo | Papel |
|---------|-------|
| `supabase/functions/c8-reset-password/index.ts` | **Geração** da senha temporária + metadados de expiração (Banco B) |
| `supabase/functions/crm-manage-user/index.ts` | **Geração** da senha temporária + metadados de expiração (Banco A, criação de usuário) |
| `supabase/functions/c8-provision-tenant/index.ts` | **Geração** de senha temporária + metadados de expiração (Banco A, provisionamento) |
| `supabase/functions/validate-access/index.ts` | Geração de senha temporária, **sem** `temp_password_expires_at` |
| `supabase/functions/provision-tenant/index.ts` | Senha de admin, `force_password_change` mas **sem** `temp_password_expires_at` |
| `supabase/functions/client-dashboard-auth/index.ts` | **Login principal** — lacuna: não lê metadados nem propaga `force_password_change` |
| `src/pages/PublicDashboardLoginPage.tsx` | Verifica `force_password_change` na resposta do login (funciona quando o campo chegar) |
| `src/pages/public-dashboard/PublicDashboardLayout.tsx` | Guard de rota: bloqueia dashboard se `force_password_change === true` no sessionStorage |
| `src/pages/public-dashboard/SetPasswordPage.tsx` | Tela de troca de senha obrigatória após login com senha temporária |
| `supabase/migrations/00111_set_password_tokens.sql` | Tokens de convite de colaboradores (72h, verificado) — fluxo diferente |
| `docs/c8control_migrations/001_password_reset_tokens.sql` | Tokens de reset via link (Banco B) — fluxo diferente |
| `supabase/migrations/00136_c8_support_passwords.sql` | Tabela de senhas de suporte (sem expiração) |
| `supabase/migrations/20260325000001_support_password_rpc.sql` | RPCs de senha de suporte no `metadata` da tabela `clients` |
