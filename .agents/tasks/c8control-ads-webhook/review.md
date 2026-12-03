# Reconnect C8 Control ads sync/backfill buttons to the n8n ads webhook

This change rewires the ads sync, backfill, and sync-all buttons across the C8 Control UI so they POST directly to the configured `adsWebhookUrl` ("Sync de Ads — Meta + Google") instead of going through the `trigger-ads-sync` Edge Function. The "Webhooks C8 Control" settings block is removed from the UI while its underlying `N8nConfig` fields are kept in the type and `FIELD_DEFS` so previously saved values still round-trip. A new `callAdsWebhook` helper replaces the now-deleted `c8SyncWebhook` helper. Campaign listing for the backfill dialog is the one path that stays on the Edge Function (`action: "list_campaigns"`), as required.

**Watch for:** removing the C8 Control webhook inputs also removes the only UI for `c8ClientOpsWebhookUrl` (password reset) and `c8ProvisionWebhookUrl` (client provisioning), which are still read by live code — confirm that trade-off is intended. The same `action: "sync"` now carries two payload shapes (integration-level vs client-level), so the n8n workflow must branch on `integration_id` rather than treating "sync" as one shape.

**Verdict: APPROVED**

## High-level view

The ads buttons in C8AdIntegrationsTab, C8TenantList, and C8TenantDetail now resolve `adsWebhookUrl` from `useN8nConfig(organizationId)` and POST a single `action`-keyed body to it: sync of one integration sends `integration_id`/`account_id`/`platform`, sync-all sends only `organization_id`, and backfill adds `campaign_ids` for one integration or omits them for "all". The backfill campaign picker still fetches its list from the `trigger-ads-sync` Edge Function via the retained `callTriggerSync`, keeping `list_campaigns` on the Edge Function.

The "Webhooks C8 Control" settings block is gone from N8nSection, but its five fields stay in `N8nConfig` and `FIELD_DEFS`. The save handler does `Object.assign(updated, existingConfig)` before re-writing local values, and those local values are still seeded from the server config on load, so already-configured C8 webhook URLs survive a save. New configuration of those fields is no longer possible through the UI — only via previously-saved values or, for provisioning, the `VITE_N8N_C8_PROVISION_WEBHOOK` env var. `c8ClientOpsWebhookUrl` has no env fallback.

<details>
<summary>Issues (2)</summary>

1. **C8 webhook UI removed for still-consumed fields** — `c8ClientOpsWebhookUrl` (password reset in C8TenantDetail) and `c8ProvisionWebhookUrl` (client provisioning in useC8PendingActivation) are still read by code but now have no settings input; `c8ClientOpsWebhookUrl` has no env-var fallback, and the reset-password toast still directs users to the removed "C8 Control — Operações" section. Confirm this is intended; if not, keep a minimal input for those two fields or add an env fallback and fix the toast text.
2. **Overloaded `action: "sync"` shape** — C8AdIntegrationsTab sends `{ integration_id, account_id, platform }` while C8TenantDetail sends `{ client_id, client_name }` with no `integration_id`, both under `action: "sync"`. Ensure the n8n workflow branches on `integration_id` presence rather than treating "sync" as a single shape (the tenant-level call previously used `action: "sync_client"`).

</details>

<details>
<summary>Details</summary>

### Ads buttons repointed to adsWebhookUrl; list_campaigns stays on the Edge Function

`handleSync` in C8AdIntegrationsTab now takes the integration object (not just an id) and POSTs `{ action: "sync", organization_id, client_id, integration_id, account_id, platform }`, with `platform` normalized to `meta`/`google`. Sync-all has two entry points that both send `{ action: "sync_all", organization_id }`: `SyncGeralSection` (the "Sincronizar Todas" button inside the ads tab) and `C8TenantList` ("Sincronizar C8 Control"). Backfill has three shapes: integration-level (`BackfillDialog` adds `account_id`, `platform`, `campaign_ids`), client-level (`C8TenantDetail` sends `organization_id` + `client_id`), and org-level (`C8TenantList` sends only `organization_id`). The discriminator is the presence of `campaign_ids` (integration-level) or `client_id` (client-level).

`listCampaigns` is refactored to call the existing `callTriggerSync` with `{ organization_id, action: "list_campaigns" }` instead of duplicating the fetch/auth boilerplate, so `callTriggerSync` is now used solely for `list_campaigns`. All five missing-webhook paths emit the same toast (`"Configure o Webhook de Sync de Ads em Configurações → n8n."`).

### Removed C8 Control webhook inputs vs still-live consumers

The removal deletes the UI for `c8ProvisionWebhookUrl`, `c8UpdateSchemaWebhookUrl`, `c8ClientOpsWebhookUrl`, `c8SchemaRawUrl`, and `githubToken`, but leaves them in `N8nConfig` and `FIELD_DEFS` so TypeScript stays intact and saved values round-trip. Two of those fields are still consumed by code outside this task's scope: `c8ProvisionWebhookUrl` is read by `useC8PendingActivation` (with a `VITE_N8N_C8_PROVISION_WEBHOOK` env fallback), and `c8ClientOpsWebhookUrl` is read by `C8TenantDetail.handleSendReset` for password resets — with no env fallback. After this PR, `c8ClientOpsWebhookUrl` can only be set via a previously-saved value or by editing the `organization_integrations` config JSON directly; there is no UI or env path. The reset-password error toast still reads "Configure em Configurações → n8n → C8 Control — Operações", pointing users at a section that no longer exists. The task explicitly asked for the removal, so this is a trade-off to confirm rather than a coder error — but the dangling toast and the missing fallback for client-ops are worth resolving either by keeping a minimal input for the two still-used fields or by adding an env fallback and updating the toast.

### Overloaded `action: "sync"` contract

The tenant-level sync in `C8TenantDetail` changed its action from `sync_client` (the old `c8SyncWebhook` vocabulary) to `sync`, sending `{ organization_id, client_id, client_name }` with no `integration_id`, `account_id`, or `platform`. The integration-level sync in `C8AdIntegrationsTab` also uses `action: "sync"` but with the full integration payload. Both hit the same webhook, so the n8n workflow has to disambiguate by the presence of `integration_id` (or `account_id`): present → sync one integration's campaigns; absent → sync all of that client's ad integrations. This is a contract change from the distinct `sync_client` action, so the n8n side must be updated to match and the dual shape should be documented alongside the payloads table in the task report.

</details>

<details>
<summary>File map</summary>

- `.agents/tasks/c8control-ads-webhook.md` — task report describing the changes and payloads.
- `src/components/c8control/C8AdIntegrationsTab.tsx` — sync/backfill/sync-all now POST `adsWebhookUrl` via `callAdsWebhook`; `handleSync` takes the integration object; `listCampaigns` DRY'd onto `callTriggerSync`; missing-webhook guards added.
- `src/components/c8control/C8TenantList.tsx` — sync-all and backfill-all repointed from `callC8SyncWebhook`/`c8UpdateSchemaWebhookUrl` to `callAdsWebhook`/`adsWebhookUrl`; `scope` dropped.
- `src/components/c8control/C8TenantDetail.tsx` — per-tenant sync and backfill repointed to `callAdsWebhook`/`adsWebhookUrl`; action changed from `sync_client` to `sync`.
- `src/components/settings/N8nSection.tsx` — "Webhooks C8 Control" UI block removed; `adsWebhookUrl` section and `FIELD_DEFS` c8 entries retained.
- `src/lib/adsWebhook.ts` (new) — `callAdsWebhook` helper + `AdsWebhookBody` type.
- `src/lib/c8SyncWebhook.ts` (deleted) — superseded by `callAdsWebhook`.

Full diff: `git -C c:\automacoes\CRM diff a76a3e1842555bbf6b8aae376c4f531dec860aa5 HEAD`.

</details>
