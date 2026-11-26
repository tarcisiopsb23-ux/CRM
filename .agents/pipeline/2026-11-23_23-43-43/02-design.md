# Design Técnico (revisado) — Recuperação de senha do C8 Control via Resend

> Revisão 2. Este documento incorpora as correções do design review (seção "Respostas ao review" no final). Substitui a versão anterior integralmente.

## Overview

Substituímos o envio nativo do Supabase (`resetPasswordForEmail`, que depende de SMTP não configurado) por uma nova Edge Function pública **`c8-forgot-password`**, que gera o link de recuperação no auth do **Banco A** e envia o e-mail via **Resend**, com o template gerenciável do Maestria (slug `password_recovery`) e fallback HTML inline. A descoberta central da exploração é que o Banco A é **multi-tenant com e-mails internos**: os usuários do dashboard dos clientes não têm o e-mail real em `auth.users`, e sim um e-mail interno em **quatro formatos possíveis** (`email::slug@c8.internal` legado SQL, `emaillocal_slug@c8.internal` legado v1, `emaillocalclean.slug@c8.internal` legado v2/v3 e `slug.<fnv8>@c8.internal` — padrão atual v4, ver `client-dashboard-auth/index.ts:130-148` e `crm-manage-user`). Por isso **nunca adivinhamos o e-mail interno**: usamos a coluna `dashboard_users.auth_user_id` (migration `074_banco_a_auth_multi_tenant.sql:51`, UNIQUE, com índice) e `admin.auth.admin.getUserById()` para obtê-lo em qualquer formato.

Dois repositórios são afetados, com cópias que **divergem entre si**: **`c:\automacoes\C8 Control`** (app do cliente) e **`c:\automacoes\CRM`** (Maestria). Ambos apontam para o mesmo Banco A (`owwaulaenabbdalycusx.supabase.co`). A replicação é descrita **por cópia** (quais trechos diferem), não como "conteúdo idêntico".

Stack (travada): Deno Edge Functions (`serve` de `std@0.168.0` ou `Deno.serve`, `@supabase/supabase-js@2` via `esm.sh`), React 18 + TypeScript + Vite, Resend HTTP API (`https://api.resend.com/emails`). Sem novas dependências npm.

## Decisões-chave

### D1 — Uma única Edge Function, dois perfis de usuário, resolução sem adivinhação

- **Perfil 1 (usuário do dashboard do cliente):** e-mail interno no auth; a relação com o cliente está em `dashboard_users` (`real_email`, `client_slug`, `active`, `auth_user_id`).
- **Perfil 2 (usuário direto do módulo CRM/Maestria):** e-mail real direto no `auth.users`, autenticado via `signInWithPassword` em `C8ControlLoginPage` (rota `/public/dashboard/:slug/crm/login`, app CRM).

A função `c8-forgot-password` primeiro tenta o perfil 2 chamando `generateLink({ email: emailNorm })` **direto** — sem `listUsers` (que só leria a primeira página e não escala além de 1000 usuários). O erro "usuário não registrado" é usado **internamente** para desambiguar o perfil e nunca vaza ao chamador. Se o perfil 2 não existir, resolve o perfil 1 por `dashboard_users` → `auth_user_id` → `getUserById` → e-mail interno real. Se o e-mail existir nos dois perfis, prevalece o perfil 2 (login direto com esse e-mail existe e é o comportamento menos surpreendente).

### D2 — Link de redefinição, não senha temporária

Como no `secret-question` (`generateLink({ type: "recovery", options.redirectTo })`), geramos um **link** com expiração padrão do Supabase (60 min). O fluxo admin de senha temporária (`c8-reset-password`) permanece intacto (fora de escopo).

### D3 — Página de conclusão `/redefine-password` no app C8 Control, com retorno correto por perfil

O `redirectTo` aponta sempre para o app C8 Control, nova rota pública `/redefine-password, com um parâmetro de perfil:

- Perfil 1: `${C8_CONTROL_URL}/redefine-password?slug=${slug}` — CTA pós-sucesso: `${C8_CONTROL_URL}/${slug}/login`.
- Perfil 2: `${C8_CONTROL_URL}/redefine-password?profile=crm&return_to=${encodeURIComponent(crmLoginUrl)}`, onde `crmLoginUrl = ${C8_CRM_URL}/public/dashboard/${slug}/crm/login` (novo secret `C8_CRM_URL`, a URL pública do app CRM/Maestria; o slug vem do formulário de origem). O CTA pós-sucesso usa o `return_to` da URL — o beco sem saída do perfil 2 fica resolvido.

A página existe no repo **C8 Control** (o CRM não ganha página nova). O clique no link → Supabase `/auth/v1/verify` → sessão na URL → página → `supabase.auth.updateUser({ password })`. A sessão do link é sempre do Banco A (para o perfil 1 é a do usuário interno; para o perfil 2, a do usuário real) — ambos funcionam com o client do app C8 Control.

**Captura da sessão (especificada):** o client do app C8 Control (`src/lib/supabase.ts`) passa a definir `auth: { flowType: "pkce", detectSessionInUrl: true }`. Na montagem da página, se a URL contiver `?code=`, chamamos `supabase.auth.exchangeCodeForSession(window.location.href)`; caso contrário, `detectSessionInUrl` + `getSession()` cobrem o formato de tokens na URL. O PRIMEIRO teste de integração (antes de congelar o componente) valida qual formato o Banco A devolve.

**Pré-requisito operacional:** `${C8_CONTROL_URL}/redefine-password*` (com e sem query) deve estar na allow-list de Redirect URLs do Auth do Banco A (Supabase Dashboard → Authentication → URL Configuration). Entra no checklist de deploy.

### D4 — Múltiplos clientes por e-mail: um e-mail por cliente, determinístico

Quando o e-mail real está ativo em N clientes, a query de `dashboard_users` usa `.order("client_slug", { ascending: true })` (mesmo critério do `lookup-clients-by-email`) e a função envia **um e-mail por cliente** (cap 5; excedentes registrados em log), cada um com o `dashboard_url` daquele slug. Descartada a alternativa de e-mail único com vários botões: quebraria o contrato de variáveis do template.

### D5 — Anti-enumeração com escape administrativo

Para chamadores anônimos, toda resposta de sucesso (e-mail existente, inexistente, rate-limited, erro interno) é o mesmo 200 genérico — nunca devolvemos o link no corpo (o chamador é anônimo). **Exceção:** quando a requisição traz `Authorization: Bearer <JWT>` válido de um `profiles.role` `owner`/`admin` (chamada do Maestria, ex. botão da `C8ControlTab`), a resposta inclui `sent: <n>` (quantos e-mails foram disparados) e o `warning` do Resend — o admin já conhece os usuários, não há enumeração a proteger.

### D6 — Template `password_recovery` no Maestria, idempotente nos DOIS repos

Novo template em `DEFAULT_TEMPLATES` (`useEmailTemplates.ts`, ambos os repos) e **correção do seed** na cópia do C8 Control de `EmailTemplatesTab.tsx` (hoje só semeia tabela vazia; passa a usar a lógica `missingSlugs` da cópia do CRM, para que o novo template apareça em organizações que já têm templates). Nenhuma migration: `email_templates` já existe com `variables text[]`; o upsert usa `onConflict: "organization_id,slug,is_default"`, `ignoreDuplicates: true`.

## Edge Function `c8-forgot-password`

**Arquivo:** `supabase/functions/c8-forgot-password/index.ts` — criar nos DOIS repos (a EF em si é idêntica; é o mesmo projeto Banco A, deploy a partir de qualquer um).

**Config:** bloco em ambos `supabase/config.toml`:
```toml
[functions.c8-forgot-password]
verify_jwt = false
```

**Secrets:** `RESEND_API_KEY`, `C8_FROM_EMAIL`, `C8_CONTROL_URL` (base do app cliente, fallback `https://app.c8control.com.br`), **novo:** `C8_CRM_URL` (base pública do app CRM/Maestria, ex. `https://crm.agenciac8.com.br`).

**Input (POST, JSON, anônimo):**

| Campo | Obrigatório | Tipo | Regras | Falha |
|---|---|---|---|---|
| `email` | sim | string | trim + lowercase; regex `^[^@\s]+@[^@\s]+\.[^@\s]+$`; máx 254 | 400 `{ error: "E-mail inválido" }` |
| `slug` | não | string | trim + lowercase; se presente, restringe a resolução àquele cliente | ignorado se inválido |

Header opcional: `Authorization: Bearer <JWT>` (modo admin, D5).

**Fluxo (service role no Banco A):**

1. **CORS/preflight:** `OPTIONS` → 200; headers como `lookup-clients-by-email` (`*`, POST/OPTIONS).
2. **Rate limit duplo** (tabela `dashboard_login_attempts`, mesmo mecanismo do lookup): chave `forgot:${IP}` max 10/60s **e** chave `forgot_email:${emailNorm}` max 5/60s. Bloqueado em qualquer uma → 200 genérico (não revela bloqueio); log `[c8-forgot-password] rate-limited IP=... email=...`.
3. **Perfil 2:** `generateLink({ type: "recovery", email: emailNorm, options: { redirectTo } })`. Sucesso → um alvo: `client_name` = nome do `clients` pelo `slug` informado (se houver; senão "C8 Control"), `dashboard_url` = `crmLoginUrl`, `redirectTo` = `${C8_CONTROL_URL}/redefine-password?profile=crm&return_to=...`. Org do template: `profiles.organization_id` do `generateLink.data.user.id`; se não houver linha em `profiles`, tentar `organization_id` de qualquer `dashboard_users` com esse `real_email`; se também não houver, HTML inline. Erro 400 "usuário não registrado" → segue para o passo 4 (perfil 1); **outro** erro → log e segue também (o perfil 1 ainda pode ser atendido).
4. **Perfil 1:** query
   ```ts
   admin.from("dashboard_users")
     .select("auth_user_id, client_slug, organization_id, full_name, clients!inner(name, company, c8_control_enabled)")
     .eq("real_email", emailNorm)
     .eq("active", true)
     .order("client_slug", { ascending: true })
   ```
   com `.eq("client_slug", slug)` quando `slug` informado. Filtra `c8_control_enabled !== false`. Se `slug` informado e sem match → 200 genérico. Para cada linha (cap 5): `getUserById(du.auth_user_id)` → `u.email` (o interno real, qualquer formato); sem `auth_user_id` ou erro → pula a linha com log. `generateLink({ type: "recovery", email: u.email, options: { redirectTo: C8_CONTROL_URL + "/redefine-password?slug=" + du.client_slug } })`; `dashboard_url = ${C8_CONTROL_URL}/${du.client_slug}`; `client_name = clients.company || clients.name || full_name`; org do template = `du.organization_id`.
5. **Nenhum alvo:** 200 `{ success: true, message: "Se o e-mail estiver cadastrado, você receberá o link." }` sem envio — mensagem idêntica à do sucesso (AC4).
6. **Template:** por envio, `getEmailTemplate(admin, orgId, "password_recovery", { user_email, recovery_link, client_name, dashboard_url })` (`_shared/emailTemplate.ts`, já existente: custom ativo → default → null). Null → fallback HTML inline (esqueleto do fallback do `c8-reset-password`, botão "Redefinir Senha" → `{{recovery_link}}`, aviso de expiração 1h).
7. **Envio:** `POST https://api.resend.com/emails`, `from = C8_FROM_EMAIL ?? "noreply@c8control.com.br"`, `to = [emailNorm]` (o e-mail REAL, nunca o interno), subject do template. `RESEND_API_KEY` ausente ou Resend 4xx/5xx → `console.warn("[c8-forgot-password] LINK MANUAL: " + action_link)` e a resposta carrega `warning: "RESEND_API_KEY não configurado — e-mail não enviado. Link registrado nos logs da função."` (ou `Resend falhou (status)`). O link **nunca** vai no corpo para chamador anônimo; no modo admin (D5) a resposta traz `warning` + `sent`.
8. **Resposta:** 200 `{ success: true, message: "Se o e-mail estiver cadastrado, você receberá o link de redefinição." }` (+ `warning`/`sent` conforme D5).

**Erros — classificação:**

| Falha | Recuperável? | Resposta | Log |
|---|---|---|---|
| JSON inválido / e-mail inválido | Sim (cliente corrige) | 400 com mensagem | nenhum |
| `generateLink` 400 "not found" (perfil 2) | Sim (fluxo continua no perfil 1) | segue passo 4 | nenhum (caso esperado) |
| `generateLink` outro erro / `getUserById` erro | Não, para aquele alvo | pula o alvo; sem alvos → 200 genérico | `console.error("[c8-forgot-password] generateLink/getUserById:", err.message)` |
| Query `dashboard_users` erro | Não | 200 genérico | `console.error("[c8-forgot-password] DB:", ...)` |
| Resend 4xx/5xx / key ausente | Sim (retry posterior) | 200 + `warning` | `console.error("[c8-forgot-password] Resend:", status, body)` |
| Exceção não tratada | Não | 500 `{ error: "Erro interno" }` | `console.error("[c8-forgot-password] UNCAUGHT:", err)` |

A expiração do link é a padrão do Supabase (60 min) — FR2 sem configuração extra.

## Frontend

### F1 — `PublicDashboardLoginPage` (repo C8 Control)

Reescrever `handleRecovery`: remove a query direta em `dashboard_users` (a resolução do slug passa para a EF) e o `supabase.auth.resetPasswordForEmail`. Novo corpo:

```ts
const fnUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/c8-forgot-password`;
const res = await fetch(fnUrl, {
  method: "POST",
  headers: { "Content-Type": "application/json", apikey: anonKey, Authorization: `Bearer ${anonKey}` },
  body: JSON.stringify({ email: email.trim().toLowerCase(), ...(slug ? { slug } : {}) }),
});
if (res.ok) {
  const data = await res.json().catch(() => ({}));
  if (data.warning) setWarning(data.warning);          // exibido inline acima do form/na confirmação
  setView("recovery_sent");
} else {
  setError("Não foi possível enviar o e-mail agora. Tente novamente em instantes.");
}
```
- 400 (e-mail inválido) → `setError("E-mail inválido.")`.
- Falha de rede/5xx → mensagem amigável, sem stack.
- O estado `recovery_sent` mostra a mensagem genérica; se `warning` existir, exibi-lo em um bloco amarelo inline (AC7/AC8 chegam à UI).
- Remove o import de `supabase` se não sobrar uso.

### F1b — `PublicDashboardLoginPage` (cópia do repo CRM — difere da do C8 Control)

A cópia do CRM tem `slug` sempre presente (rota `:slug` obrigatória) e hoje redireciona para `/public/dashboard/${slug}/set-password`. A mesma troca pela EF se aplica, sempre passando `slug`, mas **mantendo os paths do CRM** onde a página referencia rotas próprias. O corpo do `handleRecovery` é o mesmo de F1 (sem o branch sem slug).

### F2 — `C8ControlLoginPage` (repo CRM; replicar a mesma troca na cópia morta do repo C8 Control)

Mesma troca de F1 em `handleRecovery`, passando `slug` do `useParams`, incluindo a leitura de `data.warning`. A mensagem de confirmação passa a ser "Se o e-mail estiver cadastrado, você receberá o link de redefinição." (FR8). A cópia no repo C8 Control não é roteada lá (a rota `/public/dashboard/:slug/crm/login` só existe no App.tsx do CRM), mas mantemos a replicação para preservar o espelhamento dos arquivos — nenhum risco, mesmo código.

### F3 — Botão admin "enviar link de redefinição" (`C8ControlTab.tsx`, repo CRM; replicar na cópia do C8 Control)

`handleResetPassword` troca `supabase.auth.resetPasswordForEmail(resetTarget.email)` por chamada à EF em modo admin (D5): `fetch(fnUrl, { headers: { Authorization: Bearer ${session access_token} }, body: { email: resetTarget.email, slug: clientSlugDaTab } })`. Sucesso → `toast.success("Link de redefinição enviado para ${email}")`; se `data.warning` → `toast.warning(data.warning)`; `data.sent === 0` → `toast.error("Nenhum usuário ativo encontrado para esse e-mail.")`.

### F4 — Nova página `RecoverySetPasswordPage` (repo C8 Control)

**Arquivo:** `src/pages/public-dashboard/RecoverySetPasswordPage.tsx`. **Rota:** `/redefine-password` (pública, `App.tsx`, junto às rotas do dashboard).

- On mount: se `window.location.search` tem `code` → `await supabase.auth.exchangeCodeForSession(window.location.href)`; senão `await supabase.auth.getSession()`. Sem sessão → estado "Link inválido ou expirado" com botão de reenvio (volta ao login de origem).
- Lê `slug` e `return_to` (perfil CRM) da query. **Validação do `return_to`:** só é usado se o `origin` do valor casar com o `C8_CRM_URL` (o valor foi construído pela EF a partir do secret, mas a página valida mesmo assim antes de redirecionar); fora disso, cai no CTA padrão.
- Formulário com as mesmas regras do `public-dashboard/SetPasswordPage` (mín. 8, maiúscula, minúscula, número — copiar o array `RULES` localmente).
- Submit: `supabase.auth.updateUser({ password, data: { force_password_change: false } })` (Banco A). Erro `session_expired`/link usado → "Sua sessão expirou. Solicite um novo link." com botão de reenvio.
- Sucesso → confirmação com CTA: perfil CRM → `return_to`; senão `/${slug ?? ""}/login`.
- Tema dark forçado, como as demais páginas públicas.

### F5 — Client Supabase do app C8 Control

`src/lib/supabase.ts`: adicionar `flowType: "pkce"` ao bloco `auth` (junto de `detectSessionInUrl: true` já presente). Sem outros usos afetados (login do dashboard não passa por esse client).

## Template no Maestria (FR4–FR6)

**Arquivo:** `src/hooks/useEmailTemplates.ts` (DOIS repos) — adicionar ao `DEFAULT_TEMPLATES`:

```
slug: "password_recovery"
name: "Recuperação de Senha — C8 Control"
description: "Enviado quando o usuário solicita a redefinição de senha pelo link 'Esqueceu sua senha'."
subject: "Redefinição de senha — C8 Control"
variables: ["client_name", "user_email", "recovery_link", "dashboard_url"]
is_default: true, is_active: true
```

`html_body`: esqueleto do `password_reset` (container 600px, caixa `#f8fafc`), título "Redefinição de senha", saudação `{{client_name}}`, botão "Redefinir minha senha" com `href="{{recovery_link}}"` (background `#2D8CC7`, marca C8), aviso de expiração 1h e nota "se não solicitou, ignore". `design_json`: rows texto+button espelhando os demais, id `password_recovery`.

**Seed:** `EmailTemplatesTab.tsx` — a cópia do CRM já insere slugs faltantes (`missingSlugs`); **a cópia do C8 Control deve ser alinhada a essa mesma lógica** (hoje só semeia `templates.length === 0`). Assim FR5/AC9 valem nos dois repos. O botão "restaurar padrões" (upsert `onConflict organization_id,slug,is_default`, `ignoreDuplicates`) já é idempotente. **Nenhuma alteração de DDL em nenhum banco** — auth, `email_templates` e `dashboard_users` são Banco A; banco B intocado (regra bank-b-schema-sync não acionada).

## Casos de borda

1. **Múltiplos clientes (perfil 1, sem slug):** um e-mail por cliente, ordenado por `client_slug`, cap 5 com log do excedente.
2. **E-mail nos dois perfis:** prevalece o perfil 2.
3. **`dashboard_users` ativo sem `auth_user_id` (órfão):** linha pulada com log; sem alvos → 200 genérico.
4. **Link expirado/uso duplo:** `updateUser` falha com `session_expired` → estado de erro com reenvio.
5. **Redirect URL não allow-listada:** o link cai no Site URL — detectável no AC3; item de deploy.
6. **Rate limit (IP ou e-mail):** 200 genérico sem envio, log do bloqueio.
7. **`RESEND_API_KEY` ausente / Resend fora:** `warning` na resposta (exibido na UI — F1/F2) + link no log da função.
8. **Cliente `subscription_status = "bloqueado"`:** e-mail enviado mesmo assim (redefinir senha não dá acesso; login continua bloqueado) — documentado, sem tratamento especial.
9. **Perfil 2 sem `profiles`:** org do template via `dashboard_users` daquele `real_email` ou HTML inline.
10. **Formato da sessão do link (PKCE `?code=` vs implícito):** F4 trata os dois; teste de integração nº 1 valida qual o Banco A devolve.

## Testabilidade

- **Unitário (EF):** extrair a resolução "rows de `dashboard_users` + mapa auth_user_id→email → alvos" como função pura com entradas mockadas. Casos: só perfil 2; perfil 1 com 1 cliente; N clientes; cap 5; nenhum; slug informado sem match; cliente com `c8_control_enabled = false`; linha sem `auth_user_id`.
- **Integração manual (QA):** (1) recuperação com e-mail real de cliente (com e sem slug) — validar e-mail no Resend **e** o formato da URL final do `/auth/v1/verify` (define o ramo de F4); (2) e-mail não cadastrado → mesma mensagem; (3) clicar o link, definir senha, logar via `/:slug/login` (perfil 1) e via `${C8_CRM_URL}/public/dashboard/${slug}/crm/login` (perfil 2); (4) editar o template no Maestria e repetir; (5) desativar o template e ver o fallback; (6) remover `RESEND_API_KEY` num ambiente de teste e ver o `warning` na UI; (7) botão da `C8ControlTab` retorna `sent >= 1`.
- **Frontend:** `recovery_sent` incondicional em 2xx (AC4), `warning` exibido, erro amigável em 5xx — via devtools.

## Arquivos a criar/alterar

| Arquivo | Repo | Ação |
|---|---|---|
| `supabase/functions/c8-forgot-password/index.ts` | CRM + C8 Control | criar (idêntico) |
| `supabase/config.toml` | CRM + C8 Control | bloco `[functions.c8-forgot-password]` `verify_jwt = false` |
| `src/pages/PublicDashboardLoginPage.tsx` | C8 Control | reescrever `handleRecovery` (com branch sem slug) |
| `src/pages/PublicDashboardLoginPage.tsx` | CRM | reescrever `handleRecovery` (slug sempre presente) |
| `src/pages/C8ControlLoginPage.tsx` | CRM + C8 Control | reescrever `handleRecovery` (passa `slug`) |
| `src/components/clients/C8ControlTab.tsx` | CRM + C8 Control | `handleResetPassword` via EF em modo admin |
| `src/pages/public-dashboard/RecoverySetPasswordPage.tsx` | C8 Control | criar |
| `src/App.tsx` | C8 Control | rota pública `/redefine-password` |
| `src/lib/supabase.ts` | C8 Control | `flowType: "pkce"` |
| `src/hooks/useEmailTemplates.ts` | CRM + C8 Control | template `password_recovery` |
| `src/components/settings/EmailTemplatesTab.tsx` | C8 Control | alinhar seed à lógica `missingSlugs` do CRM |

**Deploy:** `supabase functions deploy c8-forgot-password` (Banco A, a partir de qualquer repo); secrets `RESEND_API_KEY`, `C8_FROM_EMAIL`, `C8_CONTROL_URL` confirmados + **definir `C8_CRM_URL`**; adicionar `${C8_CONTROL_URL}/redefine-password*` às Redirect URLs do Auth; confirmar o valor real de `C8_CONTROL_URL` (`.env` do CRM mostra `https://c8control.agenciac8.com.br`, o exemplo usa `https://app.c8control.com.br` — usar o domínio em produção).

---

## Respostas ao review (loop-back)

| # | Finding | Resolução |
|---|---|---|
| 1 (HIGH) | Adivinhar e-mail interno erra o formato v4 | **Aceito.** Fluxo reescrito: `dashboard_users.auth_user_id` → `getUserById` → e-mail interno real (D1, passo 4). Imune a formatos presentes e futuros. |
| 2 (MED) | `listUsers perPage 1000` só lê página 1 | **Aceito.** `listUsers` eliminado; perfil 2 detectado chamando `generateLink` direto e usando o erro 400 internamente (D1, passo 3). |
| 3 (MED) | `warning` do Resend não chega à UI | **Aceito.** F1/F1b/F2 leem o corpo em 2xx e exibem `data.warning` inline mantendo a confirmação genérica (código de exemplo incluído). |
| 4 (MED) | Perfil 2 termina em beco sem saída | **Aceito.** `redirectTo` com `profile=crm&return_to=` construído pela EF a partir do novo secret `C8_CRM_URL`; CTA da página usa o `return_to` validado contra o origin do CRM (D3, F4). |
| 5 (MED) | Arquivos não são idênticos; seed do C8 Control não semeia slugs novos | **Aceito.** Replicação descrita por cópia (F1 vs F1b; tabela distingue as ações); seed da cópia C8 Control alinhado ao `missingSlugs` do CRM (D6). A cópia da `PublicDashboardLoginPage` do CRM é roteada no app CRM, então não é excluída — recebe a mesma troca adaptada. |
| 6 (MED) | Terceira chamada `resetPasswordForEmail` (admin, `C8ControlTab:387`) fica morta | **Aceito.** Botão roteado pela nova EF em modo admin (D5, F3); modo admin também explica por que a resposta pode trazer `sent`/`warning` sem quebrar o anti-enumeração anônimo. |
| 7 (MED) | Mecanismo de captura de sessão não especificado | **Aceito.** `flowType: "pkce"` no client (F5); F4 trata `?code=` via `exchangeCodeForSession` e tokens via `detectSessionInUrl`; teste de integração nº 1 valida o formato real antes de congelar. |
| 8 (NIT) | Rate limit só por IP | **Aceito.** Chave adicional `forgot_email:${emailNorm}` 5/60s (passo 2). |
| 9 (NIT) | Org do template no perfil 2 pode não existir | **Aceito.** Fallback em cascata: `profiles` → `dashboard_users.organization_id` do mesmo `real_email` → HTML inline (passo 3, caso de borda 9). |
| 10 (NIT) | Cap de 5 sem ordenação | **Aceito.** `.order("client_slug", ascending)` — mesmo critério do `lookup-clients-by-email` (D4, passo 4). |

Nota adicional ao review: a premissa do requisito de que `invite-by-email` é pública com rate limit estava errada (ela exige `Authorization` e devolve o link no corpo). O modelo de segurança adotado aqui não é o do `invite-by-email`, e sim o do `lookup-clients-by-email` (anônima, rate-limited, anti-enumeração, nunca devolve o link) — já era o que a versão anterior fazia; agora explícito.
