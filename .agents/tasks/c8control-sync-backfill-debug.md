# Investigação: Botões Sync e Backfill no módulo C8 Control

## Resumo Executivo

**Não existe botão de "backfill" no código atual do módulo C8 Control do CRM.** O que existe são dois botões de "sync", e ambos funcionam via Edge Function do Supabase — **não via webhook do n8n**. A razão mais provável para os botões não "dispararem" nada visível no n8n é que eles simplesmente não chamam o n8n: a chamada vai direto para a Edge Function `c8-sync-tenants` hospedada no Supabase, e o n8n não participa desse fluxo.

---

## 1. Mapeamento dos Botões de Sync/Backfill

### 1.1 Botão "Sincronizar C8 Control" (lista de tenants)

**Arquivo:** `c:\automacoes\CRM\src\components\c8control\C8TenantList.tsx`, função `handleSyncAll` (linha ~135)

```typescript
const handleSyncAll = async () => {
  setIsSyncing(true);
  try {
    const { data, error } = await supabase.functions.invoke("c8-sync-tenants", {
      body: {},
    });
    if (error) throw error;
    toast.success(`Sync concluído: ${data.synced} sincronizado(s)...`);
  } catch (e: unknown) {
    toast.error((e as Error)?.message ?? "Erro ao sincronizar.");
  } finally {
    setIsSyncing(false);
  }
};
```

**Destino:** `supabase.functions.invoke("c8-sync-tenants")` → Edge Function Supabase, **sem envolvimento do n8n**.

---

### 1.2 Botão "Sincronizar" individual (detalhe do tenant)

**Arquivo:** `c:\automacoes\CRM\src\components\c8control\C8TenantDetail.tsx`, função `handleSyncTenant` (linha ~431)

```typescript
const handleSyncTenant = async () => {
  setIsSyncingTenant(true);
  try {
    const { data, error } = await supabase.functions.invoke("c8-sync-tenants", {
      body: { client_id: tenant.client_id },
    });
    if (error) throw error;
    if (data?.failed > 0) {
      toast.warning(`Sincronização com aviso: ${data.results?.[0]?.error ?? "verifique os dados"}`);
    } else {
      toast.success("Cliente sincronizado com o C8 Control.");
    }
  } catch (e: unknown) {
    toast.error((e as Error)?.message ?? "Erro ao sincronizar.");
  } finally {
    setIsSyncingTenant(false);
  }
};
```

**Destino:** Mesma Edge Function `c8-sync-tenants`, **sem envolvimento do n8n**.

---

### 1.3 Sobre "Backfill" — Não existe no frontend atual

Nenhuma pesquisa por `backfill` nos arquivos `.tsx`/`.ts` do `src/` retornou resultado. O termo "backfill" aparece apenas em:
- Documentos de tasks/specs em `.agents/tasks/` e `.kiro/specs/`
- Arquivos SQL de migration

**Conclusão: Não existe botão de backfill no módulo C8 Control atualmente.**

---

## 2. Fluxo Completo — Do Clique até a Chamada HTTP

```
Usuário clica em "Sincronizar C8 Control" (ou "Reset Senha")
    ↓
C8TenantList.handleSyncAll() / C8TenantDetail.handleSyncTenant()
    ↓
supabase.functions.invoke("c8-sync-tenants", { body: { client_id? } })
    ↓
Edge Function: c:\automacoes\C8 Control\supabase\functions\c8-sync-tenants\index.ts
    ↓
1. Valida JWT do CRM (apenas owner/admin)
2. Busca crm_client_plans (Banco A) para obter credenciais dos clientes
3. Para cada cliente: conecta diretamente ao Banco B via client_supabase_url + client_supabase_service_key
4. Verifica/cria usuário principal no Banco B via bankBAdmin.auth.admin
5. Atualiza provisioning_status no Banco A
    ↓
Retorna { success, synced, failed, results[] } para o frontend
```

**O n8n não participa deste fluxo em nenhum momento.**

---

## 3. Onde o n8n Entra no Módulo C8 Control

O n8n é chamado apenas em **uma** situação neste módulo:

**Reset de Senha** (`C8TenantDetail.handleSendReset`):

```typescript
const webhookUrl = (n8nConfig as any)?.c8ClientOpsWebhookUrl ?? null;
if (!webhookUrl) {
  toast.error("Webhook de operações não configurado.", {
    description: "Configure em Configurações → n8n → C8 Control — Operações.",
  });
  return;
}
const result = await callClientOps(webhookUrl, "reset_password", tenant.client_id, {
  email: tenant.primary_user_email,
  client_name: tenant.client_name,
});
```

**Arquivo:** `c:\automacoes\CRM\src\components\c8control\C8TenantDetail.tsx`, linha ~550  
**Webhook configurável:** `n8nConfig.c8ClientOpsWebhookUrl`  
**Campo no banco:** `organization_integrations.config.c8ClientOpsWebhookUrl` onde `integration_type = 'n8n'`  
**Tela de configuração:** Configurações → n8n → seção "Webhooks C8 Control" → campo "Webhook: Operações no Banco do Cliente"

---

## 4. Variáveis de Ambiente / Configuração Relevantes

### No Frontend (CRM)
Lidas do `organization_integrations` via `useN8nConfig`:

| Campo Config            | Finalidade                                    | Usado onde                                   |
|------------------------|-----------------------------------------------|----------------------------------------------|
| `c8ProvisionWebhookUrl`     | Provisionar novo cliente (banco B schema)     | **Não usado no frontend atual** (só definido) |
| `c8UpdateSchemaWebhookUrl`  | Atualizar schema em todos os clientes         | **Não usado no frontend atual** (só definido) |
| `c8ClientOpsWebhookUrl`     | Operações no banco: test, reset, apply schema | Apenas para "Reset Senha" no C8TenantDetail   |
| `c8SchemaRawUrl`            | URL raw do schema no GitHub                   | **Não usado no frontend atual**              |
| `githubToken`               | PAT para repositório privado                  | **Não usado no frontend atual**              |

### Na Edge Function `c8-sync-tenants` (Banco A)
Variáveis injetadas automaticamente pelo Supabase:
- `SUPABASE_URL` — URL do Banco A (Maestr.ia)
- `SUPABASE_SERVICE_ROLE_KEY` — Service Key do Banco A

**Não usa nenhuma variável do n8n.**

### Credenciais necessárias no Banco A (tabela `clients`)
Para que o sync funcione, cada cliente **precisa ter**:
- `clients.client_supabase_url` — URL do Banco B do cliente
- `clients.client_supabase_service_key` — Service Key do Banco B

Se qualquer uma dessas estiver ausente, o sync retorna `success: false, error: "Banco B não configurado"`.

---

## 5. Diagnóstico: Por que os Botões "Não Disparam no n8n"

### Causa raiz: Expectativa incorreta do fluxo

Os botões de sync **nunca chamaram o n8n**. Eles chamam a Edge Function `c8-sync-tenants` diretamente via `supabase.functions.invoke`. O n8n não está no caminho.

### Causas possíveis para o sync não funcionar:

**A) Credenciais do Banco B não configuradas no cliente**
- Sintoma: o sync roda mas retorna `failed: 1`, com `error: "Banco B não configurado (sem client_supabase_url ou service_key)"`
- Verificação: abrir o cadastro do cliente e conferir se `client_supabase_url` e `client_supabase_service_key` estão preenchidos
- Localização no banco: tabela `clients`, colunas `client_supabase_url` e `client_supabase_service_key`

**B) Sem e-mail de usuário principal**
- Sintoma: `error: "Sem e-mail principal definido"`
- Verificação: `crm_client_plans.primary_user_email` precisa estar preenchido

**C) Permissão insuficiente**
- A Edge Function exige `profile.role` = `owner` ou `admin`
- Se o usuário logado for `member` ou outro papel, retorna 403

**D) Usuário clicou esperando ver algo no n8n**
- Os webhooks `c8ProvisionWebhookUrl`, `c8UpdateSchemaWebhookUrl` e `c8ClientOpsWebhookUrl` estão configurados nas Settings, mas **os botões de sync no frontend não os usam**
- Esses campos estão definidos no tipo `N8nConfig` e na tela de configurações, mas nenhum componente do `src/components/c8control/` lê `c8UpdateSchemaWebhookUrl` ou `c8ProvisionWebhookUrl` para disparar uma chamada HTTP

---

## 6. Log de Erros Visível

**No frontend:**
- Erros de sync são exibidos via `toast.error((e as Error)?.message ?? "Erro ao sincronizar.")`
- Warnings de sync (ex: Banco B não configurado) são exibidos via `toast.warning(...)`
- O resultado com detalhes está disponível em `data.results[]`

**No Console do Browser:**
- O hook `callC8DataApi` faz `console.log` de cada ação: `[C8DataApi] action=... tenant_id=... response: ...`
- A Edge Function `c8-sync-tenants` faz `console.error("[c8-sync-tenants]", err)` em erros internos (visível nos logs do Supabase)

**No Supabase (Edge Function Logs):**
- Acesse o dashboard do Supabase → Edge Functions → `c8-sync-tenants` → Logs

---

## 7. Conclusions e Recomendações

### O problema real

O usuário esperava que os botões de sync/backfill **disparassem eventos no n8n**. Mas eles são implementados exclusivamente via Edge Function Supabase e nunca tocam o n8n.

### Se a intenção é ter sync que passe pelo n8n

Os três webhooks C8 Control (`c8ProvisionWebhookUrl`, `c8UpdateSchemaWebhookUrl`, `c8ClientOpsWebhookUrl`) já estão **definidos no tipo `N8nConfig`** e aparecem nas Configurações, mas nenhum botão do módulo C8 Control os usa.

**Para conectar os botões de sync ao n8n, seria necessário:**

1. **Para "Sincronizar C8 Control" (lista):** alterar `C8TenantList.handleSyncAll` para usar `n8nConfig.c8UpdateSchemaWebhookUrl` via `fetch()` (como a função `callClientOps` já faz para reset de senha)

2. **Para sincronização individual (detalhe):** alterar `C8TenantDetail.handleSyncTenant` para usar `n8nConfig.c8ClientOpsWebhookUrl` com `action: "sync"` (ou `action: "apply_schema"`)

3. **Para "backfill":** o botão não existe — precisaria ser criado, com a lógica de chamar `c8UpdateSchemaWebhookUrl` com `action: "backfill"`

### Se o sync via Edge Function já funciona corretamente

Verificar na tela do cliente se `client_supabase_url` e `client_supabase_service_key` estão preenchidos. O toast de resultado já mostra se houve sucesso ou erro. Verificar nos logs da Edge Function no Supabase para detalhes.

---

## Arquivos Relevantes

| Arquivo | Relevância |
|---------|-----------|
| `c:\automacoes\CRM\src\components\c8control\C8TenantList.tsx` | Botão "Sincronizar C8 Control" — `handleSyncAll` |
| `c:\automacoes\CRM\src\components\c8control\C8TenantDetail.tsx` | Botão sync individual (`handleSyncTenant`) + botão reset senha (único que usa n8n via `callClientOps`) |
| `c:\automacoes\CRM\src\hooks\useN8nConfig.ts` | Lê `c8ClientOpsWebhookUrl` do banco (`organization_integrations`) |
| `c:\automacoes\CRM\src\types\settings.ts` | Tipo `N8nConfig` com todos os campos de webhook C8 |
| `c:\automacoes\CRM\src\components\settings\N8nSection.tsx` | Tela onde os webhooks C8 Control são configurados |
| `c:\automacoes\C8 Control\supabase\functions\c8-sync-tenants\index.ts` | Edge Function que executa o sync (sem n8n) |
| `c:\automacoes\C8 Control\supabase\functions\c8-data-proxy\index.ts` | Edge Function para leitura de dados do Banco B |
