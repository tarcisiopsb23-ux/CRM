/**
 * callC8SyncWebhook
 *
 * Dispara o webhook n8n `c8UpdateSchemaWebhookUrl` para sincronizar Meta Ads
 * e dados demográficos de campanha dos clientes do C8 Control.
 *
 * O mesmo webhook atende três ações, diferenciadas pelo campo `action`:
 *   - "sync_all"    → sincronizar todos os clientes (sem client_id)
 *   - "sync_client" → sincronizar um cliente específico (com client_id + client_name)
 *   - "backfill"    → backfill histórico (client_id opcional — omitido = todos)
 *
 * Não provisiona banco e não reseta senha — essas ações usam outros webhooks.
 *
 * Segue o mesmo padrão de `callClientOps` (C8TenantDetail): aguarda a resposta,
 * normaliza respostas de n8n (array ou objeto) e lança erro em caso de falha,
 * para que o chamador possa exibir o toast apropriado.
 */

export type C8SyncAction = "sync_all" | "sync_client" | "backfill";

export interface C8SyncWebhookBody {
  action: C8SyncAction;
  organization_id: string;
  /** Escopo fixo: este webhook só atualiza Meta Ads e dados demográficos. */
  scope: "meta_ads_and_demographics";
  /** Presente apenas para sync_client e backfill de um único cliente. */
  client_id?: string;
  /** Presente apenas para sync_client (facilita identificação no n8n). */
  client_name?: string;
}

/**
 * POSTa o body para o webhook n8n e retorna a resposta normalizada.
 * Lança um Error quando o n8n responde falha (não-OK e sem `success: true`),
 * para que o chamador decida o toast a exibir.
 */
export async function callC8SyncWebhook(
  webhookUrl: string,
  body: C8SyncWebhookBody
): Promise<{ success: boolean; [key: string]: unknown }> {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const raw = await res.json().catch(() => ({}));
  // n8n pode retornar array ou objeto — normaliza para objeto
  const data = Array.isArray(raw) ? (raw[0] ?? {}) : raw;
  if (!res.ok && !data.success) {
    throw new Error(data.error ?? data.message ?? `HTTP ${res.status}`);
  }
  return data;
}
