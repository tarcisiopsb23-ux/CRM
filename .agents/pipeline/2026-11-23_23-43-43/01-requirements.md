# Requirements — Recuperação de senha do C8 Control via Resend

## Summary

Hoje, o fluxo "Esqueceu a senha" da tela de login do C8 Control (`C8ControlLoginPage.tsx`, no repo CRM/Maestria) chama `supabase.auth.resetPasswordForEmail()` do Banco A. Esse envio depende do SMTP padrão do Supabase, que não está configurado, então o usuário jamais recebe o e-mail (comportamento relatado nas mensagens). A recuperação de senha deve passar a ser enviada pelo Resend, seguindo a mesma lógica do `invite-by-email`: uma Edge Function valida a entrada, gera o token/link de recuperação e envia o e-mail via Resend, usando um template de e-mail gerenciado nas configurações do Maestria (tabela `email_templates`, helper `_shared/emailTemplate.ts`), com fallback para HTML inline. Um novo template padrão ("Recuperação de Senha — C8 Control") deve ser incluído junto aos demais templates (`user_invite`, `password_reset`, `tenant_welcome`, `partner_invite`) em `DEFAULT_TEMPLATES`.

## Assumptions (inferidas, confirmar no design)

1. Os usuários do dashboard dos clientes autenticam no **Banco A** (o login usa `signInWithPassword` no cliente Supabase do CRM), portanto o token de recuperação é gerado no auth do Banco A (padrão já usado em `secret-question` via `auth.admin.generateLink({ type: "recovery" })`).
2. "Lógica igual ao invite-by-email" = Edge Function pública (com CORS), validação de e-mail, geração de link/token com expiração, envio via `https://api.resend.com/emails` com `RESEND_API_KEY`, e template buscado por slug na organização com fallback inline. O usuário espera **link de redefinição** (padrão do invite); a alternativa "senha temporária" (padrão do `c8-reset-password`, admin-triggered) permanece como está.
3. "Maestria" = o painel do repo CRM. Se o repo `C8 Control` mantém cópias dos mesmos arquivos (`useEmailTemplates.ts`, `_shared/emailTemplate.ts`), a alteração deve ser replicada nele — o design deve confirmar quais repos são afetados.
4. O e-mail de recuperação deve funcionar tanto na tela com slug (`/slug`) quanto na tela sem slug, resolvendo o cliente/dashboard pelo e-mail informado (relacionado ao problema relatado de "não identifica o slug pelo e-mail").

## Functional Requirements

**FR1 — Substituição do envio nativo.** O formulário "Recuperar senha" da `C8ControlLoginPage` não deve mais chamar `supabase.auth.resetPasswordForEmail`. Deve chamar uma nova Edge Function (ex.: `c8-forgot-password`) que orquestra a geração do token e o envio.

**FR2 — Geração do link de recuperação.** A Edge Function deve gerar um link de recuperação válido para o auth do Banco A (tipo "recovery", com `redirectTo` de volta para a tela de login/redefinição), com expiração limitada (mesma janela que o Supabase aplica, tipicamente 1h).

**FR3 — Envio via Resend.** O e-mail deve ser enviado pela API do Resend, com remetente no domínio `c8control.com.br` (`C8_FROM_EMAIL` / fallback `noreply@c8control.com.br`), seguindo o padrão das funções existentes (`invite-by-email`, `c8-reset-password`). Se `RESEND_API_KEY` não estiver configurada, a resposta deve indicar o problema explicitamente (não silenciosamente).

**FR4 — Template gerenciável no Maestria.** A Edge Function deve buscar o template pelo slug (sugerido: `password_recovery`) via `_shared/emailTemplate.ts` (custom ativo → default → fallback HTML inline). Variáveis mínimas do template: `{{user_email}}`, `{{recovery_link}}`, `{{client_name}}`, `{{dashboard_url}}`.

**FR5 — Novo template padrão.** Adicionar a `DEFAULT_TEMPLATES` (em `useEmailTemplates.ts`) um template padrão com slug, nome ("Recuperação de Senha — C8 Control"), descrição, assunto e HTML, seguindo o estilo visual dos templates existentes. O botão "restaurar padrões" do Maestria deve semear o novo template (idempotente, `onConflict: organization_id,slug,is_default DO NOTHING`).

**FR6 — Edição do template no Maestria.** O novo template deve aparecer e ser editável/ativável/desativável na tela de templates de e-mail das configurações do Maestria, igual aos demais slugs.

**FR7 — Tela sem slug.** A recuperação deve funcionar também quando o usuário está na tela de login sem slug: a função deve identificar o(s) cliente(s)/slug associado(s) ao e-mail (ou usar a URL base do C8 Control quando não houver slug) e montar o `dashboard_url` correto no e-mail.

**FR8 — Resposta do formulário.** Em caso de sucesso (ou e-mail inexistente — para não vedar enumeração de usuários), a UI mostra a confirmação "Se o e-mail estiver cadastrado, você receberá o link de redefinição". Erros reais (função indisponível, Resend fora do ar) exibem mensagem de erro clara.

**FR9 — Conclusão da redefinição.** Após clicar no link, o usuário deve conseguir definir uma nova senha e logar no dashboard do cliente com ela (fluxo `reset=1`/updateUser já existente ou equivalente).

## Non-Functional Requirements

- **Segurança:** a Edge Function é pública (sem login); exigir e-mail válido, rate-limit básico por e-mail/IP (mesmo nível de proteção que `invite-by-email`), e nunca responder de forma que permita enumerar usuários.
- **Logs:** falhas de Resend e de geração de link devem ser logadas no console da Edge Function com prefixo identificador (padrão `[c8-forgot-password]`).
- **Idempotência/compatibilidade:** nenhuma alteração de schema no Banco B envolvida (auth é Banco A); adição do template é upsert idempotente.

## Acceptance Criteria

1. Na tela de login do C8 Control (com slug), ao submeter "Esqueceu a senha" com um e-mail de usuário existente, o e-mail chega via Resend em menos de 1 minuto, contendo o link de redefinição e o branding do template.
2. Na tela sem slug, o mesmo fluxo funciona e o e-mail aponta para o dashboard correto do cliente (slug resolvido pelo e-mail) ou para a URL base do C8 Control.
3. Clicando no link recebido, o usuário define uma nova senha e consegue autenticar no dashboard do cliente com ela.
4. Um e-mail não cadastrado não gera erro diferente de um e-mail cadastrado (mesma mensagem de confirmação; sem enumeração).
5. Nas configurações do Maestria, o template "Recuperação de Senha — C8 Control" aparece na lista de templates; ao editar o HTML (ex.: alterar o texto do botão) e repetir a recuperação, o e-mail enviado reflete a edição.
6. Com o template desativado ou inexistente para a organização, o e-mail é enviado com o HTML inline de fallback.
7. Com `RESEND_API_KEY` ausente, a resposta da função contém aviso explícito e o link é devolvido (ou registrado) para envio manual — mesmo comportamento de `invite-by-email`.
8. Erros do Resend (ex.: 4xx/5xx) são registrados nos logs da Edge Function e a UI exibe mensagem de erro amigável, sem stack trace.
9. O botão "restaurar templates padrão" no Maestria cria o novo template sem duplicar registros em execuções repetidas.
10. A chamada antiga a `supabase.auth.resetPasswordForEmail` não existe mais no código do formulário de recuperação.

## Out of Scope

- Alterar o fluxo admin de `c8-reset-password` (senha temporária gerada pelo Maestria), que já envia via Resend.
- Configurar SMTP do Supabase; a solução substitui a dependência dele.
- Redesign da tela de login; mudanças além do fluxo de recuperação.
- Templates de outras funções (agenda, provisionamento), exceto a adição do novo template padrão.
- A correção dos erros de WebSocket do Vite/HMR e do `content.js` (extensão do navegador, fora do sistema) mencionados nos logs.
