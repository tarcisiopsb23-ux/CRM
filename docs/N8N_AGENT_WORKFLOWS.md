# N8N Agent Workflows — C8 Control Omnichannel

Documentação dos workflows n8n para o módulo de atendimento omnichannel via IA + distribuição humana.

## Workflows Disponíveis

| Arquivo | Canal | Webhook Path |
|---------|-------|--------------|
| `n8n_whatsapp_agent.json` | WhatsApp Business API | `POST /webhook/whatsapp-agent` |
| `n8n_instagram_agent.json` | Instagram DM + Comentários | `POST /webhook/instagram-agent` |
| `n8n_facebook_agent.json` | Facebook DM + Comentários | `POST /webhook/facebook-agent` |
| `meta_inbound_client.json` | Dispatcher central (todos os canais) | `POST /webhook/meta-inbound-client` |

## Variáveis de Ambiente Necessárias

Configurar em **Settings → Environment Variables** no n8n:

| Variável | Descrição | Exemplo |
|----------|-----------|--------|
| `SUPABASE_URL` | URL do projeto Supabase do Banco A | `https://xxxxx.supabase.co` |
| `SUPABASE_SERVICE_KEY` | Service Role Key do Supabase (não a anon key) | `eyJhbGciOiJIUzI1...` |
| `OPENAI_API_KEY` | Chave de API da OpenAI | `sk-proj-...` |
| `META_VERIFY_TOKEN` | Token de verificação do webhook Meta | `c8control_verify_2024` |

> ⚠️ **NUNCA** use a anon key para `SUPABASE_SERVICE_KEY`. Os workflows chamam RPCs com SECURITY DEFINER que exigem service_role.

## Importando os Workflows no n8n

1. Acesse seu n8n em `https://seu-n8n.dominio.com`
2. Vá em **Workflows → Import from File**
3. Importe na seguinte ordem:
   - `n8n_whatsapp_agent.json`
   - `n8n_instagram_agent.json`
   - `n8n_facebook_agent.json`
   - `meta_inbound_client.json` (dispatcher — importar por último)
4. **Ative** cada workflow após importar (toggle no canto superior direito)

## Configurando Credenciais no n8n

### Supabase API
1. Vá em **Credentials → New → Supabase API**
2. URL: valor de `SUPABASE_URL`
3. Service Role Secret: valor de `SUPABASE_SERVICE_KEY`
4. Nome da credencial: `Supabase C8 Control`

### OpenAI
1. Vá em **Credentials → New → OpenAI API**
2. API Key: valor de `OPENAI_API_KEY`
3. Nome da credencial: `OpenAI C8 Control`

## Configurando o Webhook na Meta

### URL do Webhook
Use o webhook do **dispatcher** `meta_inbound_client` como URL principal na Meta:
```
https://seu-n8n.dominio.com/webhook/meta-inbound-client
```

Ou configure webhooks individuais por canal:
- WhatsApp: `https://seu-n8n.dominio.com/webhook/whatsapp-agent`
- Instagram: `https://seu-n8n.dominio.com/webhook/instagram-agent`
- Facebook: `https://seu-n8n.dominio.com/webhook/facebook-agent`

### Configuração no Meta for Developers
1. Acesse [developers.facebook.com](https://developers.facebook.com)
2. Selecione seu App → **WhatsApp → Configuration**
3. Em **Webhook**: cole a URL, token de verificação = valor de `META_VERIFY_TOKEN`
4. Assine os campos: `messages` (WhatsApp), `messaging` (Instagram/Facebook), `feed` (comentários)

## RPCs Usadas por Workflow

| RPC | Workflow | Finalidade |
|-----|----------|------------|
| `get_agent_context_by_phone(p_phone_number_id)` | WhatsApp | Resolve cliente + contexto completo pelo phone_number_id da Meta |
| `get_next_available_agent(p_client_id, p_channel_type, p_rule_type)` | Todos | Busca próximo agente disponível por round-robin |
| `assign_client_conversation(p_conversation_id, p_agent_id, p_from_bot, p_reason)` | Todos | Atribui conversa ao agente encontrado |
| `get_agent_channel_config(p_client_id, p_channel_type)` | Todos | Configurações de bot/atendimento por canal |

### TODO — RPCs Pendentes
- `get_agent_context_by_instagram_id(p_instagram_account_id)` — Equivalente para Instagram (atualmente usa query direta em `meta_connections`)
- `get_agent_context_by_page_id(p_facebook_page_id)` — Equivalente para Facebook

## Tabelas Envolvidas

| Tabela | Banco | Uso |
|--------|-------|-----|
| `meta_connections` | A (CRM) | Lookup de cliente por phone_number_id / instagram_account_id / facebook_page_id |
| `client_ai_settings` | A (CRM) | bot_active, auto_assign, contexto de contato |
| `client_knowledge_faqs` | A (CRM) | FAQs do cliente para system prompt |
| `client_knowledge_policies` | A (CRM) | Políticas para system prompt |
| `client_knowledge_services` | A (CRM) | Serviços/produtos para system prompt |
| `client_ai_notices` | A (CRM) | Avisos ativos para system prompt |
| `client_channel_messages` | B (Cliente) | Histórico de mensagens |
| `client_channel_conversations` | B (Cliente) | Conversas ativas |
| `client_queue_entries` | B (Cliente) | Fila de espera quando todos os agentes estão ocupados |

## Fluxo de Teste Passo a Passo

### Teste 1: Bot Ativo (resposta automática)
1. Configure `bot_active = true` em `client_ai_settings` para o cliente de teste
2. Envie uma mensagem WhatsApp para o número configurado
3. Verifique no n8n: execução do workflow `n8n_whatsapp_agent`
4. Verifique: `get_agent_context_by_phone` retornou contexto com `bot_active: true`
5. Verifique: OpenAI chamado e resposta enviada via `send-message`
6. Esperado: cliente recebe resposta em até 5 segundos

### Teste 2: Handoff para humano
1. Com bot ativo, envie mensagem contendo "quero falar com um atendente"
2. Verifique: OpenAI responde com `[HANDOFF]`
3. Verifique: `get_next_available_agent` chamado
4. Esperado: conversa atribuída ao agente disponível ou cliente enfileirado

### Teste 3: Bot Inativo + Auto Assign
1. Configure `bot_active = false` em `client_ai_settings`
2. Envie mensagem WhatsApp
3. Verifique: fluxo ignora OpenAI e vai direto para distribuição
4. Esperado: `assign_client_conversation` chamado com agente disponível

### Teste 4: Bot Inativo + Auto Assign Desativado
1. Configure `bot_active = false` e `auto_assign = false`
2. Envie mensagem
3. Esperado: workflow termina sem resposta (no-op)

## Logs e Debug

- Ative **Execution Log** no n8n (Settings → Log Level: info)
- Cada execução fica disponível em **Executions** por 7 dias (padrão)
- Para debug: use o modo **Test Webhook** no n8n e envie payload de teste manualmente

## Considerações de Segurança

- Todos os workflows usam `SUPABASE_SERVICE_KEY` apenas server-side (n8n)
- A Edge Function `send-message` valida JWT antes de enviar — os workflows precisam passar um token válido
- Considere implementar verificação de assinatura do webhook Meta (`X-Hub-Signature-256`) em um nó de validação antes do Respond 200
