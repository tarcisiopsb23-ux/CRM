# Expiração de senha temporária no login do dashboard

Implementa a verificação de TTL de 72 horas para senhas temporárias geradas pelo Maestria. Após autenticação bem-sucedida com credenciais corretas, `client-dashboard-auth` consulta `user_metadata` via `admin.auth.admin.getUserById` e, se `force_password_change=true` e `temp_password_expires_at` tiver passado, retorna 401 com `code: "expired_temp_password"` em vez de emitir sessão. O frontend exibe a mensagem de expiração e interrompe o fluxo. Uma rodada de revisão anterior identificou cinco problemas no commit 16580c9 (R1–R5); todos foram corrigidos no commit 3b0b1c0 que faz parte deste range. Esta revisão cobre o estado final.

Watch for: **[confirmed]** nenhuma verificação de expiração acontece quando `getUserById` falha — o login prossegue como se a senha nunca expirasse (fail-open deliberado, mas sem visibilidade operacional suficiente). **[likely]** a limpeza de `force_password_change` em `SetPasswordPage` escreve diretamente em `auth.user_metadata` via `auth.updateUser`, o que funciona no fluxo feliz mas não revoga a sessão já emitida caso algo interrompa após o `setSession`.

**Verdict**: APPROVED

---

## High-level view

A lógica de expiração fica inteiramente no backend: a edge function só emite sessão depois de checar `temp_password_expires_at`. Usuários sem `force_password_change` nos metadados passam diretamente pelo bloco de verificação — a guarda é `meta.force_password_change && meta.temp_password_expires_at`, então logins normais são completamente desviados.

A chamada `getUserById` é síncrona e serial em relação ao fluxo principal — ocorre após autenticação validada e antes da emissão de sessão. Se a chamada falhar, `authUserData` fica `undefined`, `meta` vira `{}`, e a guarda `meta.force_password_change` avalia falso: o login continua normalmente. O erro é agora logado via `console.warn`, mas o fail-open significa que um problema persistente no admin API deixaria senhas temporárias expiradas entrando sem barreira.

A correção de R1 (SetPasswordPage) é substancial: a página abandonou completamente a dependência de credenciais do Banco B e agora usa `supabase.auth.setSession` com o token da sessão já presente no `sessionStorage`, seguido de `auth.updateUser` para definir a senha permanente e zerar `force_password_change` e `temp_password_expires_at`. O guard no layout mantém o usuário preso na página até que a flag seja removida do `sessionStorage`.

O frontend trata o `code: "expired_temp_password"` explicitamente antes do bloco genérico `!resp.ok`, garantindo que a mensagem de expiração chegue ao usuário e não seja engolida pela mensagem genérica de credenciais inválidas.

---

<details>
<summary>Issues (2)</summary>

1. **Fail-open em getUserById** — se a chamada `admin.auth.admin.getUserById` falhar (timeout, service-role revogado, outage), `meta` vira `{}` e a verificação de expiração é silenciosamente pulada; qualquer usuário com senha temporária expirada consegue entrar. O `console.warn` já está presente (R4 corrigido), mas não há alerta ou métrica. Considerar retornar 503 ou pelo menos emitir um log estruturado que seja monitorado.

2. **Sessão emitida antes da troca de senha não é revogada** — `SetPasswordPage` chama `setSession` para restaurar o token da sessão temporária e só então `auth.updateUser`. Se o usuário fechar o browser após `setSession` mas antes de `updateUser`, a sessão do Banco A fica ativa com `force_password_change=true` nos metadados da auth, mas o `sessionStorage` pode ou não ter o flag dependendo de como a página foi fechada. O layout guard lê `sessionStorage`, não os metadados do Supabase Auth diretamente — se o `sessionStorage` for limpo (aba nova, clearing), o usuário acessa o dashboard sem ter trocado a senha. Isso é possível apenas enquanto o token não expirar (1 hora).

</details>

---

<details>
<summary>Detalhes</summary>

### Verificação de expiração no backend

A verificação introduzida em 16580c9 e ajustada em 3b0b1c0 roda na Fase 3 de `handleRequest`, após `Promise.all([duRes, signInRes])` retornar com sucesso e confirmar que `duRow.auth_user_id` existe. O fluxo é:

```
signIn OK + duRow válido
  → getUserById(signInRes.userId)
  → meta = user_metadata ?? {}
  → se force_password_change && temp_password_expires_at:
      se NaN: warn, continua
      se expirado: 401 expired_temp_password (sem recordFailure)
      se válido: continua, retorna force_password_change: true
  → emite sessão
```

O ponto crítico: se `authUserErr` for não-nulo, `authUserData` é `undefined`, `meta` fica `{}`, e o bloco de verificação inteiro é desviado. O fix R4 adicionou `console.warn` para o erro, mas o comportamento é fail-open **confirmado**: um admin API degradado equivale a nenhuma verificação de expiração.

### Guard de sessão no SetPasswordPage

O layout bloqueia navegação enquanto `parsed.force_password_change === true` no `sessionStorage`. A limpeza é feita localmente:

```ts
const updated = { ...parsed, force_password_change: false };
sessionStorage.setItem(`client_auth_v2_${slug}`, JSON.stringify(updated));
```

Isso acontece **após** `auth.updateUser` retornar sem erro. O problema: se o usuário fechar a aba depois de `setSession` mas antes de `updateUser`, o Supabase Auth terá uma sessão ativa com `force_password_change: true` nos metadados, mas essa sessão pode ser restaurada em outra aba sem passar pelo guard (já que o `sessionStorage` não persiste entre abas e o guard lê apenas o `sessionStorage`). Nesse cenário, o `PublicDashboardLoginPage` checa `parsed.session.expires_at` ao redirecionar, não os metadados da auth — o usuário entraria direto no dashboard.

Esse é um edge case de janela estreita (~1h de validade do token) e requer comportamento deliberado do usuário. Não é um bloqueador para operação normal.

### Tratamento de erro no frontend

O bloco de expiração em `PublicDashboardLoginPage` está posicionado antes do `!resp.ok` genérico:

```ts
if (resp.status === 401 && data.code === "expired_temp_password") {
  setError(data.error ?? "A senha temporária expirou. Solicite uma nova senha ao administrador.");
  return;
}
```

O `resp.json().catch(() => ({}))` garante que corpo não-JSON não estoura — se a edge function retornar 401 sem corpo JSON (gateway error), `data.code` será `undefined`, a guarda de expiração falha e o usuário vê "E-mail ou senha inválidos" em vez de um erro de parse.

### Cobertura de testes

O projeto não possui testes automatizados. Os comportamentos não cobertos incluem: getUserById retornando erro (fail-open path), `temp_password_expires_at` com valor inválido (NaN path), e o race condition de SetPasswordPage descrito acima. A verificação pós-commit foi `npx tsc --noEmit` — só checa tipos.

</details>

---

<details>
<summary>Arquivos alterados</summary>

| Arquivo | O que mudou |
|---|---|
| `supabase/functions/client-dashboard-auth/index.ts` | Adicionada Fase 3: `getUserById` + verificação de `force_password_change`/`temp_password_expires_at`; `force_password_change` incluído na resposta; formato de email interno v4 (FNV-1a) adicionado; `getUserById` error agora logado (3b0b1c0) |
| `src/pages/PublicDashboardLoginPage.tsx` | Tratamento explícito de `code: "expired_temp_password"`; `resp.json()` com `.catch(() => ({}))` |
| `src/pages/public-dashboard/SetPasswordPage.tsx` | Reescrita para usar Banco A (`supabase.auth.setSession` + `auth.updateUser`); limpa `force_password_change` e `temp_password_expires_at` nos metadados |

Diff completo: `git diff 16580c9~1...HEAD`

</details>
