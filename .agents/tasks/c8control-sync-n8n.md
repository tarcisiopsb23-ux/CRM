# Conectar botões de sync ao n8n no módulo C8 Control

Branch: `feat/c8control-sync-n8n`

## Objetivo

Os botões de sync do módulo C8 Control disparavam a Edge Function `c8-sync-tenants`
diretamente e nunca tocavam o n8n. Foram reconectados para disparar o webhook n8n
`c8UpdateSchemaWebhookUrl` (configurado em Configurações → n8n). Todos os botões
usam o **mesmo webhook**, diferenciados pelo campo `action`. O escopo é fixo:
atualizar Meta Ads e dados demográficos de campanha. Não provisionam banco e não
resetam senha (essas ações continuam usando outros webhooks).

## Arquivos alterados

### 1. `src/lib/c8SyncWebhook.ts` (novo)

Helper reutilizável `callC8SyncWebhook(webhookUrl, body)`, extraído a partir do
padrão já existente de `callClientOps` (C8TenantDetail):

- POSTa o body para o webhook e **aguarda** a resposta (não é fire-and-forget).
- Normaliza respostas de n8n (array ou objeto) para objeto.
- Lança `Error` quando o n8n responde falha (`!res.ok && !data.success`), para que
  o chamador exiba o toast adequado.

Tipos exportados: `C8SyncAction` (`"sync_all" | "sync_client" | "backfill"`) e
`C8SyncWebhookBody` (com `action`, `organization_id`, `scope` fixo
`"meta_ads_and_demographics"`, e `client_id`/`client_name` opcionais).

### 2. `src/components/c8control/C8TenantList.tsx`

- Importou `useN8nConfig`, `callC8SyncWebhook` e o ícone `History` (lucide).
- Removeu o import de `supabase` (não usado em mais nenhum lugar do arquivo após
  a troca do `handleSyncAll`).
- Obtenção do webhook via `useN8nConfig(organizationId)`.
- **`handleSyncAll`** (botão "Sincronizar C8 Control"): substitui
  `supabase.functions.invoke("c8-sync-tenants")` por `callC8SyncWebhook` com
  `{ action: "sync_all", organization_id, scope }`.
  - Sem webhook: `toast.error("Webhook não configurado. Configure em Configurações → n8n.")`.
  - Sucesso: `toast.success("Sincronização de todos os clientes disparada no n8n.")`.
- **Novo `handleBackfillAll`** (botão "Backfill todos"): mesmo webhook com
  `{ action: "backfill", organization_id, scope }` (sem `client_id`).
  - Sucesso: `toast.success("Backfill de todos os clientes disparado no n8n.")`.
- Botão "Backfill todos" posicionado logo após o botão "Sincronizar C8 Control",
  no mesmo estilo (size="sm" variant="outline", ícone `History`).
- Atualizado o `title` do botão de sync para refletir o novo comportamento
  ("Sincronizar Meta Ads e dados demográficos de todos os clientes via n8n").

### 3. `src/components/c8control/C8TenantDetail.tsx`

`useN8nConfig`, `useOrganization` e `n8nConfig` já existiam no componente (usados
pelo reset de senha). Apenas importou `callC8SyncWebhook` e o ícone `History`.

- **`handleSyncTenant`** (botão "Sincronizar" na seção Ações): substitui
  `supabase.functions.invoke("c8-sync-tenants", { body: { client_id } })` por
  `callC8SyncWebhook` com
  `{ action: "sync_client", organization_id, client_id, client_name, scope }`.
  - Sem webhook: mesmo toast de "não configurado".
  - Sucesso: `toast.success("Sincronização do cliente disparada no n8n.")`.
- **Novo `handleBackfillTenant`** (botão "Backfill" na seção Ações): mesmo webhook
  com `{ action: "backfill", organization_id, client_id, scope }`.
  - Sucesso: `toast.success("Backfill do cliente disparado no n8n.")`.
- Adicionados estado `isBackfilling` (ao lado de `isSyncingTenant`).
- Antes desta tarefa, `handleSyncTenant`/`isSyncingTenant` existiam mas **nenhum
  botão os renderizava** (o único botão `RefreshCcw` era "Renovar"). Foram então
  adicionados à seção "Ações" os botões "Sincronizar" e "Backfill", no mesmo
  estilo dos demais (`size="sm" variant="outline" className="h-7 text-xs px-2"`),
  ambos sob `canEdit`.

## Payloads enviados ao webhook (`c8UpdateSchemaWebhookUrl`)

| Origem | action | organization_id | client_id | client_name | scope |
|---|---|---|---|---|---|
| C8TenantList — Sincronizar C8 Control | `sync_all` | sim | — | — | `meta_ads_and_demographics` |
| C8TenantList — Backfill todos | `backfill` | sim | — | — | `meta_ads_and_demographics` |
| C8TenantDetail — Sincronizar | `sync_client` | sim | sim | sim | `meta_ads_and_demographics` |
| C8TenantDetail — Backfill | `backfill` | sim | sim | — | `meta_ads_and_demographics` |

## Verificação

- `npx tsc --noEmit` (em `c:\automacoes\CRM`): **EXIT_CODE=0**, zero erros de tipo
  (zero novas saídas). Não há erros pré-existentes relevantes introduzidos.
- A regra `bank-b-schema-sync` **não se aplica**: a tarefa é exclusivamente
  frontend (componentes React + helper TS). Nenhuma tabela do Banco B foi criada,
  alterada ou removida; nenhuma migration SQL nem Edge Function foi tocada, em
  conformidade com a restrição explícita do enunciado.

## Observações

- O projeto `c:\automacoes\C8 Control` possui cópias de `C8TenantList.tsx` e
  `C8TenantDetail.tsx` que ainda chamam `c8-sync-tenants`. Esses arquivos **não
  foram alterados** — a tarefa é restrita ao projeto CRM.
- A `N8nSection.tsx` (Configurações → n8n) já expõe o campo
  `c8UpdateSchemaWebhookUrl` na seção "Webhooks C8 Control", então nenhum ajuste
  de UI de configuração foi necessário.
