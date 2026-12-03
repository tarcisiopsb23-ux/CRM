# Arquitetura de E-mails Transacionais

> Decisão arquitetural registrada em outubro 2026.

---

## Princípio

**E-mails transacionais críticos** são enviados diretamente pela Edge Function via Resend,
usando `RESEND_API_KEY` como Supabase Secret. Sem dependência do n8n.

**E-mails operacionais/marketing** (lembretes, relatórios, notificações de campanha)
são enviados pelo n8n via webhook, com flexibilidade de lógica condicional.

---

## E-mails Transacionais (Supabase Secrets → Resend)

| Slug do template  | Edge Function          | Evento                                  |
|-------------------|------------------------|-----------------------------------------|
| `tenant_welcome`  | `c8-provision-tenant`  | Novo cliente ativado no C8 Control      |
| `password_reset`  | `c8-reset-password`    | Reset de senha do C8 Control            |
| `user_invite`     | `crm-manage-user`      | Convite de novo usuário interno         |
| `partner_invite`  | `partner-invite`       | Convite de parceiro ao Portal Parceiro  |

Todos os templates acima:
- São personalizáveis em **Configurações → E-mails** no Maestr.IA (editor Unlayer)
- Têm HTML inline de fallback (funciona sem template customizado)
- Usam variáveis `{{variavel}}` substituídas dinamicamente
- São buscados pelo helper `supabase/functions/_shared/emailTemplate.ts`

---

## Variáveis de Ambiente (Supabase Secrets)

| Secret               | Obrigatório | Descrição                                          |
|----------------------|-------------|----------------------------------------------------|
| `RESEND_API_KEY`     | ✅ Sim      | Chave da API Resend                                |
| `C8_FROM_EMAIL`      | Recomendado | Remetente (padrão: `noreply@c8control.com.br`)     |
| `C8_CONTROL_URL`     | Recomendado | Base URL do C8 Control (padrão: `https://app.c8control.com.br`) |
| `C8_PARTNER_URL`     | Sim (parceiro) | Base URL do Portal Parceiro (`https://parceiro.c8control.com.br`) |

---

## E-mails Operacionais (n8n)

Enviados via webhook n8n, configurados em **Configurações → n8n**:

| Finalidade                              | Webhook                    |
|-----------------------------------------|----------------------------|
| Notificação de campanha concluída       | configurar no n8n          |
| Lembrete de aprovação pendente (48h)    | configurar no n8n          |
| Relatório periódico de entregáveis      | configurar no n8n          |
| Alertas de conteúdo atrasado            | configurar no n8n          |

---

## Variáveis por template

### `partner_invite`
```
{{partner_name}}    Nome do parceiro
{{partner_email}}   E-mail real do parceiro
{{partner_slug}}    Slug do parceiro
{{temp_password}}   Senha provisória (72h)
{{login_url}}       URL do portal: parceiro.c8control.com.br/{slug}
{{token_url}}       URL com token: .../login?token={token}
{{org_name}}        Nome da organização/agência
{{expires_hours}}   Horas até expiração (72)
```

### `tenant_welcome`
```
{{client_name}}     Nome do cliente
{{admin_email}}     E-mail do usuário admin
{{temp_password}}   Senha temporária
{{dashboard_url}}   URL do dashboard do cliente
{{plan_name}}       Nome do plano
{{max_users}}       Limite de usuários
```

### `password_reset`
```
{{client_name}}     Nome do cliente
{{user_email}}      E-mail do usuário
{{temp_password}}   Nova senha temporária
{{dashboard_url}}   URL do dashboard
```

### `user_invite`
```
{{client_name}}     Nome do cliente/organização
{{user_name}}       Nome do usuário convidado
{{user_email}}      E-mail do usuário
{{temp_password}}   Senha temporária
{{dashboard_url}}   URL do dashboard
```

---

## Como personalizar um template

1. Acesse o Maestr.IA → **Configurações** → **E-mails**
2. Clique no template que deseja personalizar
3. Edite com o editor visual (Unlayer) ou o modo HTML
4. Use as variáveis `{{variavel}}` listadas acima
5. Salve — o novo template será usado automaticamente no próximo envio

Se nenhum template customizado for encontrado, o HTML inline da Edge Function
é usado como fallback garantindo que o e-mail sempre será enviado.
