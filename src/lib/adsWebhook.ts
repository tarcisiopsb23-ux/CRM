/**
 * callAdsWebhook
 *
 * Dispara o webhook n8n `adsWebhookUrl` ("Sync de Ads — Meta + Google") para
 * sincronizar campanhas de Meta Ads / Google Ads dos clientes do C8 Control.
 *
 * Um único webhook atende três ações, diferenciadas pelo campo `action`:
 *   - "sync"     → sincronizar uma integração/cliente específico
 *                  (com client_id + integration_id + account_id + platform)
 *   - "sync_all" → sincronizar todos os clientes da organização (sem client_id)
 *   - "backfill" → backfill histórico de uma integração (com campaign_ids)
 *                  ou de todos os clientes (sem client_id)
 *
 * A listagem de campanhas para o dialog de backfill continua na Edge Function
 * `trigger-ads-sync` (action: "list_campaigns") — não passa por aqui.
 *
 * Padrão de chamada: aguarda a resposta, normaliza
 * respostas de n8n (array ou objeto) e lança erro em caso de falha, para que o
 * chamador possa exibir o toast apropriado.
 */

export type AdsSyncAction = "sync" | "backfill" | "sync_all";

export interface AdsWebhookBody {
  action: AdsSyncAction;
  organization_id: string;
  /** Presente para sync/backfill de um cliente específico; ausente = todos. */
  client_id?: string;
  /** Conveniência para identificação do cliente no n8n (opcional). */
  client_name?: string;
  /** ID da integração de ads (client_integrations.id). */
  integration_id?: string;
  /** ID da conta de anúncios (Meta/Google). */
  account_id?: string;
  /** Plataforma normalizada ("meta" ou "google"). */
  platform?: "meta" | "google";
  /** Campanhas selecionadas para backfill de uma integração específica. */
  campaign_ids?: string[];
}

/**
 * POSTa o body para o webhook n8n e retorna a resposta normalizada.
 * Lança um Error quando o n8n responde falha (não-OK e sem `success: true`),
 * para que o chamador decida o toast a exibir.
 */
export async function callAdsWebhook(
  webhookUrl: string,
  body: AdsWebhookBody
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
