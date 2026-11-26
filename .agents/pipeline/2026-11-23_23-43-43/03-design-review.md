# Design Review — 02-design.md (Recuperação de senha via Resend)

Revisor fresh, sem o contexto que produziu o design. Todas as claims sobre código foram verificadas contra os fontes em `c:\automacoes\C8 Control` e `c:\automacoes\CRM`.

## Findings

### 1. HIGH — Resolução do e-mail interno usa 2 de 4 formatos e erra o formato atual (v4)

**Onde:** seção "Fluxo", passo 5 do `c8-forgot-password`.

O design resolve o e-mail interno do auth a partir de dois candidatos: `${emailNorm}::${slug}@c8.internal` e `${emailLocal}_${slug}@c8.internal`. O código real usa **quatro** formatos (`client-dashboard-auth/index.ts:140-148`): o padrão **atual v4** é `${slugSafe}.${fnv8}@c8.internal` (FNV-1a de `email::slug`, sem o e-mail real em lugar nenhum — ver `crm-manage-user/index.ts:52-54`), além de `email::slug@c8.internal` (legado SQL), `emaillocal_slug@c8.internal` (legado v1) e `emaillocalclean.slug@c8.internal` (legado v2/v3). Usuários criados pelo fluxo atual simplesmente não serão encontrados pelos dois candidatos do design: a linha é "pulada com log" e o usuário nunca recebe o e-mail — o bug que o projeto pretende corrigir.

**Correção (concreta):** não adivinhe o e-mail. `dashboard_users` tem a coluna `auth_user_id UUID REFERENCES auth.users(id)` (migration `074_banco_a_auth_multi_tenant.sql:51`, já consumida por `get_dashboard_user_by_login_key`). O fluxo passa a ser:

1. `select auth_user_id, client_slug, organization_id, full_name from dashboard_users where real_email = $1 and active = true` (+ filtro `client_slug` quando houver slug);
2. para cada linha, `const { data: u } = await admin.auth.admin.getUserById(du.auth_user_id)` → `u.email` é o e-mail interno real, qualquer que seja o formato;
3. `generateLink({ type: "recovery", email: u.email, options: { redirectTo } })`.

Isso elimina também o mapa `listUsers` para o perfil 1 e é imune a novos formatos futuros.

### 2. MEDIUM — `listUsers({ perPage: 1000 })` só lê a primeira página

**Onde:** passo 3 ("Listar auth users ... perPage 1000 — mesmo padrão do c8-reset-password").

Com mais de 1000 usuários no auth do Banco A (multi-tenant, plausível), um perfil-2 além da página 1 não é encontrado; a função cai no perfil 1, não acha `dashboard_users`, e responde sucesso genérico sem enviar nada. Se o finding 1 for aceito, o `listUsers` só é necessário para o perfil 2; nesse caso, nem liste: chame `generateLink({ email: emailNorm })` diretamente — o erro "user not found" desambigua o perfil (a função é anônima, mas o erro não é repassado ao chamador, apenas usado internamente). Se manter `listUsers`, faça paginação com `page++` até `users.length < perPage`.

### 3. MEDIUM — O `warning` do Resend nunca chega à UI

**Onde:** passo 8 da EF × F1/F2 do frontend.

FR3 e AC7/AC8 exigem aviso explícito quando `RESEND_API_KEY` falta ou o Resend falha. A EF devolve 200 com `warning`, mas F1/F2 tratam **qualquer 2xx** como `recovery_sent`/`setView("recovery_sent")` e ignoram o corpo. O usuário vê "você receberá o link" e o e-mail não chega — exatamente o sintoma que motivou o ticket.

**Correção:** em F1/F2, após 2xx, ler o JSON e, se `data.warning` existir, exibi-lo (inline ou `toast.warning`) mantendo a tela de confirmação; distinguir isso do erro 5xx (mensagem amigável já especificada). Exemplo:

```ts
if (res.ok) {
  const data = await res.json().catch(() => ({}));
  if (data.warning) toast.warning(data.warning);
  setView("recovery_sent");
}
```

### 4. MEDIUM — Usuário perfil 2 termina em beco sem saída após redefinir a senha

**Onde:** D3/F3 (redirectTo e CTA pós-sucesso).

Perfil 2 é o usuário do módulo CRM que autentica com e-mail real via `signInWithPassword` em `C8ControlLoginPage` (rota `/public/dashboard/:slug/crm/login`, app CRM, outro domínio). O design manda o link para `${C8_CONTROL_URL}/redefine-password` (sem slug) e o CTA de sucesso para `/login` do app C8 Control — que é a tela de login do **dashboard do cliente** (`client-dashboard-auth`), onde esse usuário não tem registro em `dashboard_users` e não consegue logar. Ele recuperou a senha e não tem para onde voltar.

**Correção:** para perfil 2, incluir slug e um marcador no redirect (`/redefine-password?profile=crm&slug=${slug}`) e o CTA apontar para a URL de login do CRM (`VITE_CRM_PUBLIC_URL`/`C8_CRM_URL`, a definir no design com allow-list), ex.: `${CRM_URL}/public/dashboard/${slug}/crm/login`. Alternativa: aceitar `return_url` do formulário que originou a solicitação, validado contra allow-list de domínios.

### 5. MEDIUM — Premissa "arquivos idênticos entre os repos" é falsa; o plano de replicação quebra

**Onde:** Overview ("o plano de reconciliação mantém esses arquivos idênticos") e F1/F2.

Verificado que as cópias **divergem**:
- `PublicDashboardLoginPage.tsx`: a cópia do CRM exige `slug` (rota com `:slug` obrigatório) e hoje redireciona para `/public/dashboard/${slug}/set-password`; a do C8 Control resolve slug por e-mail e usa `/:slug/set-password`. Uma "reescrita idêntica" aplicada às duas produz a cópia do CRM errada (a cópia do CRM não tem o caso sem slug, e o `redirectTo`/rota de retorno são outros).
- `useEmailTemplates.ts`: só a cópia do CRM tem `partner_invite`.
- `EmailTemplatesTab.tsx`: o seed on-mount da cópia do CRM insere **slugs faltantes** (novos templates aparecem sozinhos); a cópia do C8 Control só semeia quando `templates.length === 0`, ou seja, o novo `password_recovery` **não será semeado** nela para organizações que já têm templates — contrariando a claim do design ("O seed on-mount (slugs faltantes) já cobre FR5").

**Correção:** (a) no design, descrever a mudança por cópia (quais trechos diferem por repo), não "conteúdo idêntico"; (b) alinhar o `useEffect` de seed da cópia do C8 Control ao da do CRM (`missingSlugs`), para que FR5/AC9 valham nos dois; (c) se a cópia do CRM do `PublicDashboardLoginPage` não é usada em produção, declarar isso explicitamente e excluir da tabela de arquivos.

### 6. MEDIUM — Terceira chamada a `resetPasswordForEmail` (admin) fica quebrada e não é tratada

**Onde:** fora da tabela "Arquivos a criar/alterar".

`C8ControlTab.tsx:387` (nos DOIS repos) chama `supabase.auth.resetPasswordForEmail(resetTarget.email)` — o botão admin "enviar link de redefinição". Esse é exatamente o envio nativo com SMTP não configurado: continua não funcionando depois desta implementação. AC10 só exige a remoção no formulário, mas o design deveria (a) rotear essa chamada também pela nova EF (mesma função já resolve), ou (b) declarar explicitamente fora de escopo com o motivo — hoje o documento é omisso e o revisor/coder pode tanto estourar escopo quanto deixar o botão morto.

### 7. MEDIUM — Mecanismo de captura da sessão pelo link não está especificado/verificado

**Onde:** D3 ("o cliente supabase ... detectSessionInUrl: true, captura a sessão que o link de verificação instala na URL").

A config foi verificada (`src/lib/supabase.ts:23`, ambos os repos), mas o design não especifica **como** o link do `generateLink` instala a sessão: se o projeto/auth devolver `?code=` (PKCE) na URL final, o cliente precisa ter `flowType: "pkce"` (ou tratar o `code` explicitamente); se devolver tokens implícitos, o `detectSessionInUrl` parseia. O cliente atual não define `flowType`. Sem isso, AC3 pode falhar no deploy mesmo com a allow-list correta.

**Correção:** acrescentar ao design: definir `auth: { flowType: "pkce", detectSessionInUrl: true }` no client do C8 Control, e na `RecoverySetPasswordPage` tratar ambos os formatos na montagem (ex.: chamar `supabase.auth.exchangeCodeForSession(window.location.href)` quando `?code` estiver presente), ou documentar o teste que valida qual formato o Banco A devolve antes de congelar o componente.

### 8. NIT — Rate limit só por IP

**Onde:** passo 2.

O NFR pede rate-limit "por e-mail/IP"; o design só usa `forgot:${IP}`. Acrescente a chave por e-mail (`forgot_email:${emailNorm}`, mesmo mecanismo) ou um rate key composto, para não permitir varredura de muitos e-mails a partir de IPs rotativos.

### 9. NIT — Organização do template no perfil 2 pode não existir

**Onde:** passo 4 ("org do template = profiles.organization_id ... se existir").

Se o usuário direto não tiver linha em `profiles`, o design pula a busca de template e vai direto ao HTML inline, mesmo existindo template padrão para a organização do cliente. Defina um fallback (ex.: organization_id do `clients` via um lookup opcional, ou aceitar inline e documentar).

### 10. NIT — Cap de 5 e-mails deve usar `order by`

**Onde:** D4/passo 5.

"Acima disso, só os 5 primeiros" — sem critério de ordenação, os 5 são arbitrários. Adicione `order by created_at` (ou `client_slug`) à query para o comportamento ser determinístico e o log do cap ter significado.

## Verified Assumptions

- **E-mails internos multi-tenant no auth do Banco A** existem em 4 formatos (`email::slug`, `emaillocal_slug`, `emaillocalclean.slug`, `slug.fnv8`, todos `@c8.internal`) — `client-dashboard-auth/index.ts:130-148`, `crm-manage-user/index.ts:52-54`.
- **`dashboard_users`** (migration `074_banco_a_auth_multi_tenant.sql`, presente nos dois repos) tem `real_email`, `client_slug`, `organization_id`, `active`, `auth_user_id` com índices; a RPC `get_dashboard_user_by_login_key` expõe essas colunas.
- **Chamadas atuais a `resetPasswordForEmail`** confirmadas: `PublicDashboardLoginPage.tsx` (C8 Control ~linha 232 e CRM ~linha 203), `C8ControlLoginPage.tsx:140` (ambos), `C8ControlTab.tsx:387` (ambos).
- **`generateLink({ type: "recovery", ... redirectTo })`** já é padrão no projeto (`secret-question/index.ts:112-118`, ambos os repos).
- **Padrão de envio do `c8-reset-password`**: `https://api.resend.com/emails`, `from = C8_FROM_EMAIL ?? "noreply@c8control.com.br"`, template via `_shared/emailTemplate.ts` (custom ativo → default → null/inline), `C8_CONTROL_URL` com fallback — tudo confere.
- **Padrão do `lookup-clients-by-email`**: CORS `*`, rate limit 10/60s por IP em `dashboard_login_attempts` com `blocked_until`, respostas silenciosas anti-enumeração — confere.
- **`DEFAULT_TEMPLATES` + upsert idempotente** (`onConflict: "organization_id,slug,is_default"`, `ignoreDuplicates: true`) e listagem por `bySlug` a partir de `DEFAULT_TEMPLATES` — confere em `useEmailTemplates.ts` e `EmailTemplatesTab.tsx`.
- **Rotas**: `/:slug/login`, `/login`, `/:slug/set-password` existem no App.tsx do C8 Control; `/public/dashboard/:slug/crm/login` e `/public/dashboard/:slug/login` no do CRM. `SetPasswordPage` existente exige `client_auth_v2_${slug}` no sessionStorage (redireciona para o login sem sessão) — a justificativa do D3 para página nova é correta.
- **`config.toml`** nos dois repos usa blocos `[functions.X] verify_jwt = false` — o bloco novo se encaixa.
- Ambos os repos apontam para o mesmo Banco A (`owwaulaenabbdalycusx.supabase.co` nos `.env`).

## Unverified/Wrong Assumptions

- **"Os mesmos arquivos são idênticos entre os repos"** — FALSO para `PublicDashboardLoginPage.tsx`, `useEmailTemplates.ts` e `EmailTemplatesTab.tsx` (detalhes no finding 5).
- **"E-mail interno = `email::slug@c8.internal` ou `emaillocal_slug@c8.internal`"** — INCOMPLETO/ERRADO: o formato atual de criação é `slug.<fnv8>@c8.internal`; a coluna `auth_user_id` torna a adivinhação desnecessária (finding 1).
- **"O seed on-mount insere slugs faltantes"** — verdade só na cópia do CRM; a cópia do C8 Control só semeia tabela vazia (finding 5).
- **`detectSessionInUrl` captura a sessão do link para os dois perfis** — a config existe, mas o mecanismo (flowType/PKCE vs implicit, formato da URL final do `verify`) não foi verificado nem especificado (finding 7).
- **(Requisito, não design) "invite-by-email é pública e tem rate limit"** — na verdade `invite-by-email` exige `Authorization`, valida o caller, não tem rate limit e devolve o link no corpo. O design corretamente NÃO a torna o modelo de segurança (usa lookup), mas a premissa do NFR está erra; o design poderia tê-lo apontado.

## Veredito

HIGH: 1. MEDIUM: 6. **CHANGES_REQUESTED.**
