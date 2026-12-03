# Reconectar botões Sync e Backfill de Ads ao webhook n8n correto

## Campo do N8nConfig que armazena o webhook de ads

`adsWebhookUrl` (em `src/types/settings.ts`, interface `N8nConfig`), lido via
`useN8nConfig(organizationId)` — o hook retorna o `N8nConfig` completo (localStorage + DB).
O campo `adsWebhookUrl` já era configurável na seção "Ads — Meta & Google" de `N8nSection.tsx`.

## Resumo das mudanças

### 1. `src/components/settings/N8nSection.tsx`
- Removido o bloco de UI **"Webhooks C8 Control"** (cabeçalho, caixa de variáveis n8n e os
  `SettingsInput` de `c8ProvisionWebhookUrl`, `c8UpdateSchemaWebhookUrl`,
  `c8ClientOpsWebhookUrl`, `c8SchemaRawUrl`, `githubToken`).
- **Mantida** a seção "Ads — Meta & Google" (`adsWebhookUrl`).
- **Mantidas** as entradas `section: "c8"` em `FIELD_DEFS` e os campos em `N8nConfig`
  (somente a UI foi removida), para não quebrar TypeScript e para que valores já salvos
  continuem preservados no save (`Object.assign(updated, existingConfig)`).

### 2. `src/components/c8control/C8AdIntegrationsTab.tsx`
- Adicionado `useN8nConfig(organizationId)` → `adsWebhookUrl = n8nConfig?.adsWebhookUrl?.trim()`.
- **Sync individual** (`handleSync`): agora recebe o objeto da integração e faz
  `callAdsWebhook(adsWebhookUrl, { action: "sync", organization_id, client_id, integration_id, account_id, platform })`.
  `platform` é normalizado (`meta_ads`→`meta`, `google_ads`→`google`) via `normalizePlatform`.
- **Backfill** (`BackfillDialog.handleRun`): `callAdsWebhook` com
  `{ action: "backfill", organization_id, client_id, integration_id, account_id, platform, campaign_ids }`.
  Mensagem alterada para "disparado no n8n" (o webhook é assíncrono).
- **Sync de todos** (`SyncGeralSection.handleSyncAll`): `callAdsWebhook` com
  `{ action: "sync_all", organization_id }`. `adsWebhookUrl` passado como prop do componente.
- **Listagem de campanhas** (`listCampaigns`): permanece na Edge Function `trigger-ads-sync`
  (`action: "list_campaigns"`), agora via `callTriggerSync` (DRY). `callTriggerSync` só é usado
  para `list_campaigns`, conforme exigido.
- Webhook ausente → `toast.error("Configure o Webhook de Sync de Ads em Configurações → n8n.")`.
- Call sites de `handleSync` passam o objeto da integração (`metaIntegration`,
  `googleIntegration`, `created` no fluxo de migração).

### 3. `src/components/c8control/C8TenantList.tsx`
- `handleSyncAll` ("Sincronizar C8 Control") e `handleBackfillAll` ("Backfill todos")
  agora usam `adsWebhookUrl` (via `useN8nConfig`) e `callAdsWebhook`:
  - sync → `{ action: "sync_all", organization_id }` (sem client_id = todos).
  - backfill → `{ action: "backfill", organization_id }` (todos).
- Removido o `scope` (não usado pelo webhook de ads). Toast de webhook ausente padronizado.

### 4. `src/components/c8control/C8TenantDetail.tsx`
- `handleSyncTenant` ("Sincronizar") e `handleBackfillTenant` ("Backfill") agora usam
  `adsWebhookUrl` e `callAdsWebhook`:
  - sync → `{ action: "sync", organization_id, client_id, client_name }` (cliente específico).
  - backfill → `{ action: "backfill", organization_id, client_id }` (cliente específico).
- Repontados porque a UI de `c8UpdateSchemaWebhookUrl` foi removida — evita botões quebrados e
  atende ao intento do usuário de um único webhook para ads (individual / todos / backfill).

### 5. `src/lib/adsWebhook.ts` (novo) e `src/lib/c8SyncWebhook.ts` (removido)
- Novo helper `callAdsWebhook(webhookUrl, body)` com `AdsWebhookBody`
  (`action: "sync" | "backfill" | "sync_all"` + campos opcionais). Mesmo padrão do helper
  anterior (POST JSON, normaliza array/objeto, lança erro em falha).
- `c8SyncWebhook.ts` foi removido: seus dois únicos consumidores (C8TenantList e
  C8TenantDetail) foram migrados para `callAdsWebhook`, tornando-o código morto.

## Payloads do webhook (todos no mesmo endpoint `adsWebhookUrl`)

| Ação | Body |
|------|-----|
| Sync individual | `{ action:"sync", organization_id, client_id, integration_id, account_id, platform }` |
| Sync de todos | `{ action:"sync_all", organization_id }` |
| Backfill individual | `{ action:"backfill", organization_id, client_id, integration_id, account_id, platform, campaign_ids }` |
| Backfill de todos | `{ action:"backfill", organization_id }` |
| Sync de um cliente (tenant) | `{ action:"sync", organization_id, client_id, client_name }` |
| Listar campanhas (dialog backfill) | Edge Function `trigger-ads-sync`, `{ organization_id, action:"list_campaigns" }` |

## Restrições atendidas
- Sem alterar migrations SQL nem Edge Functions.
- `callTriggerSync` mantido apenas para `list_campaigns`.
- Sem novos erros TypeScript (`npx tsc --noEmit` → exit 0).

## Verificação
- Comando: `npx tsc --noEmit` em `c:\automacoes\CRM`.
- Resultado: exit code 0, sem erros.
