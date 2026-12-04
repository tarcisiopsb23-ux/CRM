# Configurações de atendimento do Maestria — review semântico

Esta mudança adiciona o núcleo de configuração de atendimento para o Maestria: uma tabela de sessões de agentes omni com RPCs de disponibilidade e round-robin, campos de configuração na tabela de distribuição, roteamento por canal no webhook Meta, e o formulário de configuração na tela de Configurações.

**Watch for:** (1) Os flags `whatsapp_bot_active / instagram_bot_active / facebook_bot_active` são salvos no banco mas nunca lidos pelo `meta-webhook-agency` — o bot dispara para todos os canais mesmo quando o switch estiver desligado. (2) O padrão `.or([...].filter(Boolean).join(","))` para construir o filtro de lookup pode gerar uma string `""` se nenhum asset ID estiver presente, levantando um erro do PostgREST em vez de um comportamento silencioso. (3) A constraint DROP-then-DO-$$-ADD é logicamente redundante e deixa uma janela de indisponibilidade.

**Verdict**: NEEDS_CHANGES

---

## High-level view

O SQL é estruturalmente correto e quase inteiramente idempotente. A tabela `omni_agent_sessions`, as três RPCs e o trigger de carga estão bem formados. A única fraqueza idempotente é o padrão DROP CONSTRAINT + DO $$ ADD — se a migration rodar duas vezes o DROP tira a constraint que o DO $$ acabou de criar, porém o segundo `IF NOT EXISTS` a recria, então o estado final é consistente mas há uma janela entre o DROP e o re-ADD onde a tabela fica sem a constraint.

O `meta-webhook-agency` passou de um campo único `metaInboundAgencyWebhookUrl` para três chaves de canal (`whatsappAgentWebhookUrl`, `instagramAgentWebhookUrl`, `facebookAgentWebhookUrl`), que agora batem exatamente com os campos definidos no `N8nSection`. A lógica de lookup por asset ID usa um `.or()` construído dinamicamente filtrando nulos — o que é funcional quando pelo menos um campo está presente, mas produz uma query malformada se todos os quatro forem `null` (evento normalizado sem nenhum asset ID).

O `ChatAttendanceSection` lê e escreve em `omni_distribution_rules` com upsert por `organization_id`. A validação de horário no frontend cobre o caso básico (início >= fim). O componente não protege o campo `fallback_assign_after_mins` contra valores fora do intervalo 1-60 além da restrição `min`/`max` do `<input type="number">`, que não é enforçada em todos os browsers e não há validação no `handleSave`.

A flag por canal (`whatsapp_bot_active`, etc.) é salva mas não consumida em nenhuma parte do `meta-webhook-agency`. O webhook nunca lê `omni_distribution_rules` — ele despacha para o n8n independentemente do estado do switch. O comportamento real do "bot ativo" terá de ser implementado no n8n ou num passo adicional no webhook.

---

<details>
<summary>Issues (4)</summary>

1. **Bot-active flag é dead code no webhook** — `meta-webhook-agency` nunca lê `omni_distribution_rules.whatsapp_bot_active` (nem os outros dois flags). O switch na UI salva o valor mas não tem efeito real enquanto o webhook não consultar essa tabela antes de disparar para o n8n. Adicionar a leitura da flag na etapa de lookup, ou documentar explicitamente que a decisão é delegada ao n8n, para que o usuário não pense que o switch está funcionando.

2. **`.or()` com array vazio produz query inválida** — Se `event.page_id`, `event.instagram_account_id`, `event.waba_id` e `event.phone_number_id` forem todos `undefined` (possível para event_type `facebook_comment` que só preenche `page_id` — mas `page_id` existe, então o caso real seria um evento malformado), `.filter(Boolean)` retorna `[]` e `.join(",")` retorna `""`. O `supabase-js` vai chamar `.or("")` e o PostgREST retornará um erro 400 que será silenciado pelo `if (!conn) continue` — aceitável como fallback, mas o log de `No connection found` vai mascarar o erro real. Guardar o array antes do join e retornar cedo com `console.warn` se estiver vazio.

3. **DROP CONSTRAINT antes do DO $$ é redundante e destrutivo** — A linha `ALTER TABLE ... DROP CONSTRAINT IF EXISTS omni_distribution_rules_org_unique` no topo remove a constraint se ela existir, então o `IF NOT EXISTS` dentro do `DO $$` sempre será verdadeiro na segunda execução — está correto mas ilegível. O verdadeiro risco é que, em produção, o DROP remove a constraint imediatamente e deixa a tabela sem ela enquanto o `DO $$` não completar. Em tabelas com alta concorrência isso pode deixar entrar duplicatas nessa janela. Remover o DROP externo; o `DO $$ IF NOT EXISTS` é suficiente e idempotente.

4. **`fallback_assign_after_mins` sem validação no `handleSave`** — O `parseInt(...) || 2` no `onChange` silencia `NaN` voltando para 2, mas o usuário pode digitar `0` ou valores negativos (que passam pelo `parseInt`). O `min={1}` do input não é enforçado em todos os browsers ao enviar via programático. Adicionar `Math.max(1, Math.min(60, value))` no `handleSave` antes do upsert.

</details>

---

<details>
<summary>Detalhes</summary>

### Bot-active flags salvos mas não lidos pelo webhook

A migration adiciona `whatsapp_bot_active`, `instagram_bot_active` e `facebook_bot_active` em `omni_distribution_rules` e o `ChatAttendanceSection` os persiste corretamente. No entanto, `meta-webhook-agency` não consulta essa tabela em nenhum momento. A sequência no webhook é: lookup `meta_connections` → cria/localiza contato → persiste mensagem → lê `organization_integrations` para obter a URL do n8n → dispara. O `omni_distribution_rules` não aparece. Portanto, o switch "WhatsApp Bot ativo" salva um valor que não tem efeito enquanto o webhook não implementar o passo:

```
SELECT whatsapp_bot_active FROM omni_distribution_rules WHERE organization_id = $1
```

antes de decidir se despacha para o n8n.

### Lookup por asset ID com `.or()` dinâmico

```typescript
.or([
  event.page_id              ? `facebook_page_id.eq.${event.page_id}` : null,
  event.instagram_account_id ? `...` : null,
  event.waba_id              ? `...` : null,
  event.phone_number_id      ? `...` : null,
].filter(Boolean).join(","))
```

Quando pelo menos um campo está presente (o caso normal), isso gera uma query `OR` válida. O risco de array vazio existe mas é restrito a eventos malformados — qualquer evento normalizado pelas três ramificações de `normalizeWebhookPayload` preenche pelo menos `page_id` ou `waba_id` ou `instagram_account_id`. O problema prático é que um erro 400 do PostgREST chegaria aqui e seria capturado pelo `try/catch` externo como `conn = null`, emitindo "No connection found" em vez do erro real.

### SQL — constraint DROP/ADD redundante

O ponto de atenção é o par DROP/ADD para a constraint em `omni_distribution_rules`: o `DROP CONSTRAINT IF EXISTS` na linha 33 e o bloco `DO $$ IF NOT EXISTS ADD CONSTRAINT` na linha 35 são redundantes entre si. No segundo run, o DROP remove o que foi criado no primeiro run, e o `IF NOT EXISTS` dentro do `DO $$` fica sempre verdadeiro — resultado final correto, mas a lógica é mais frágil que necessário.

### ChatAttendanceSection — comportamento e UX

O upsert usa `onConflict: "organization_id"` que depende da constraint adicionada nesta migration. Se a migration não tiver rodado, o upsert falha com um erro de constraint; o `catch` mostra o toast de erro, o que é aceitável.

O fetch inicial usa `.maybeSingle()` com `.then()` em vez de `async/await`, e silencia o erro de Supabase (o destructuring `{ data }` ignora `error`). Um erro de rede ou permissão na carga inicial deixa o componente travado com `loading: false` mostrando o formulário com defaults — não há toast de erro no load.

</details>

---

<details>
<summary>Arquivos alterados</summary>

| Arquivo | O que mudou |
|---|---|
| `migrations/138_omni_agent_sessions_rpc.sql` | Nova tabela `omni_agent_sessions`, 3 novos campos em `omni_agents`, 10 novos campos em `omni_distribution_rules`, constraint única em `omni_distribution_rules`, 3 RPCs, 1 trigger |
| `supabase/functions/meta-webhook-agency/index.ts` | Roteamento por canal substituindo campo único `metaInboundAgencyWebhookUrl` por três chaves separadas |
| `src/components/settings/ChatAttendanceSection.tsx` | Novo componente de configuração de atendimento |
| `src/pages/SettingsPage.tsx` | `ChatAttendanceSection` inserido na tab `integrations` após `N8nSection` |
| `src/components/settings/index.ts` | Export de `ChatAttendanceSection` |

</details>
