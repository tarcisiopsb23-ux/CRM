/**
 * get-google-ads-metrics — v1
 *
 * Busca Google Ads Insights para todas as contas conectadas de uma organização.
 * Lê tokens de client_integrations (platform=google_ads) ou oauth_tokens (legado).
 * Suporta persistência em campaign_data via persist=true.
 *
 * POST /get-google-ads-metrics
 * Headers: Authorization: Bearer <service_role_key>
 * Body: {
 *   organization_id: string,
 *   client_id?:      string,     // filtrar por cliente específico
 *   integration_id?: string,     // atualizar sync_status em client_integrations
 *   date_from?:      string,     // YYYY-MM-DD
 *   date_to?:        string,     // YYYY-MM-DD
 *   date_preset?:    string,     // ex: "last_30d", "last_3d"
 *   persist?:        boolean,
 *   mode?:           "sync" | "backfill",
 * }
 *
 * Requer secrets:
 *   GOOGLE_CLIENT_ID
 *   GOOGLE_CLIENT_SECRET
 *   GOOGLE_ADS_DEVELOPER_TOKEN
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GADS_API = "https://googleads.googleapis.com/v16";

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

// ── Converte date_preset em from/to ──────────────────────────────────────────

function presetToDates(preset: string): { from: string; to: string } {
  const today = new Date();
  const fmt   = (d: Date) => d.toISOString().slice(0, 10);
  const ago   = (days: number) => { const d = new Date(today); d.setDate(d.getDate() - days); return d; };

  const presets: Record<string, { from: string; to: string }> = {
    today:        { from: fmt(today),    to: fmt(today) },
    yesterday:    { from: fmt(ago(1)),   to: fmt(ago(1)) },
    last_3d:      { from: fmt(ago(3)),   to: fmt(today) },
    last_7d:      { from: fmt(ago(7)),   to: fmt(today) },
    last_14d:     { from: fmt(ago(14)),  to: fmt(today) },
    last_30d:     { from: fmt(ago(30)),  to: fmt(today) },
    last_90d:     { from: fmt(ago(90)),  to: fmt(today) },
    this_month:   {
      from: fmt(new Date(today.getFullYear(), today.getMonth(), 1)),
      to:   fmt(today),
    },
    last_month:   {
      from: fmt(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      to:   fmt(new Date(today.getFullYear(), today.getMonth(), 0)),
    },
  };
  return presets[preset] ?? { from: fmt(ago(30)), to: fmt(today) };
}

// ── Refresh do access token Google ───────────────────────────────────────────

async function refreshGoogleToken(refreshToken: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id:     Deno.env.get("GOOGLE_CLIENT_ID")     ?? "",
      client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "",
      grant_type:    "refresh_token",
    }),
  });
  const data = await res.json() as { access_token?: string; error?: string; error_description?: string };
  if (data.error) throw new Error(data.error_description ?? data.error);
  return data.access_token!;
}

// ── Tipos ─────────────────────────────────────────────────────────────────────

interface IntegrationRow {
  id:            string;
  client_id:     string;
  organization_id: string;
  account_id:    string;  // gads_customer_id — ex: "1234567890" ou "123-456-7890"
  access_token:  string | null;
  refresh_token: string | null;
  token_expires_at: string | null;
}

interface CampaignDayRow {
  client_id:               string;
  organization_id:         string;
  date:                    string;
  platform:                string;
  campaign_id:             string;
  campaign_name:           string;
  objective:               string | null;
  objective_metric_label:  string | null;
  objective_metric_value:  number | null;
  spend:                   number;
  clicks:                  number;
  impressions:             number;
  reach:                   number;
  leads:                   number;
  sales:                   number;
  revenue:                 number;
}

interface AccountResult {
  integration_id:  string;
  customer_id:     string;
  client_id:       string;
  error?:          string;
  totals?:         Record<string, unknown>;
  by_campaign?:    unknown[];
  by_day?:         unknown[];
  persisted?:      { inserted: number; updated: number; total: number };
}

// ── Normaliza customer ID (remove hífens) ─────────────────────────────────────

function normalizeCustomerId(raw: string): string {
  return raw.replace(/-/g, "");
}

// ── Fetch métricas de uma conta Google Ads ────────────────────────────────────

async function fetchGoogleAdsMetrics(
  integration: IntegrationRow,
  accessToken: string,
  dateFrom: string,
  dateTo: string,
  persist: boolean,
  supabase: ReturnType<typeof createClient>,
): Promise<AccountResult> {
  const customerId = normalizeCustomerId(integration.account_id);
  const devToken   = Deno.env.get("GOOGLE_ADS_DEVELOPER_TOKEN") ?? "";

  const result: AccountResult = {
    integration_id: integration.id,
    customer_id:    customerId,
    client_id:      integration.client_id,
  };

  const headers = {
    "Authorization":   `Bearer ${accessToken}`,
    "developer-token": devToken,
    "Content-Type":    "application/json",
  };

  try {
    // ── Totais da conta ──────────────────────────────────────────────────────
    const totalsQuery = `
      SELECT
        metrics.cost_micros,
        metrics.impressions,
        metrics.clicks,
        metrics.ctr,
        metrics.average_cpc,
        metrics.conversions,
        metrics.conversions_value
      FROM customer
      WHERE segments.date BETWEEN '${dateFrom}' AND '${dateTo}'
    `;

    const totalsRes  = await fetch(`${GADS_API}/customers/${customerId}/googleAds:search`, {
      method: "POST",
      headers,
      body: JSON.stringify({ query: totalsQuery }),
    });
    const totalsData = await totalsRes.json() as {
      results?: unknown[];
      error?: { message: string; code: number; status: string };
    };

    if (totalsData.error) {
      result.error = `${totalsData.error.code}: ${totalsData.error.message}`;
      return result;
    }

    // Agrega totais (a API retorna 1 linha por dia — somar tudo)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const totalsRows = (totalsData.results ?? []) as any[];
    const totSpend   = totalsRows.reduce((s, r) => s + (r.metrics?.costMicros ?? 0), 0) / 1_000_000;
    const totImpr    = totalsRows.reduce((s, r) => s + parseInt(r.metrics?.impressions ?? "0"), 0);
    const totClicks  = totalsRows.reduce((s, r) => s + parseInt(r.metrics?.clicks ?? "0"), 0);
    const totConv    = totalsRows.reduce((s, r) => s + parseFloat(r.metrics?.conversions ?? "0"), 0);
    const totRevenue = totalsRows.reduce((s, r) => s + parseFloat(r.metrics?.conversionsValue ?? "0"), 0);

    result.totals = {
      spend:       totSpend,
      impressions: totImpr,
      clicks:      totClicks,
      ctr:         totImpr > 0 ? totClicks / totImpr : 0,
      cpc:         totClicks > 0 ? totSpend / totClicks : 0,
      conversions: totConv,
      revenue:     totRevenue,
      roas:        totSpend > 0 ? totRevenue / totSpend : 0,
    };

    // ── Por campanha (agregado) ───────────────────────────────────────────────
    const campQuery = `
      SELECT
        campaign.id,
        campaign.name,
        metrics.cost_micros,
        metrics.impressions,
        metrics.clicks,
        metrics.conversions,
        metrics.conversions_value
      FROM campaign
      WHERE segments.date BETWEEN '${dateFrom}' AND '${dateTo}'
        AND campaign.status IN ('ENABLED', 'PAUSED')
      ORDER BY metrics.cost_micros DESC
      LIMIT 20
    `;

    const campRes  = await fetch(`${GADS_API}/customers/${customerId}/googleAds:search`, {
      method: "POST",
      headers,
      body: JSON.stringify({ query: campQuery }),
    });
    const campData = await campRes.json() as { results?: unknown[] };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    result.by_campaign = ((campData.results ?? []) as any[]).map(r => {
      const spend   = (r.metrics?.costMicros ?? 0) / 1_000_000;
      const revenue = parseFloat(r.metrics?.conversionsValue ?? "0");
      return {
        campaign_id:   String(r.campaign?.id ?? ""),
        campaign_name: r.campaign?.name ?? "",
        spend,
        impressions:   parseInt(r.metrics?.impressions ?? "0"),
        clicks:        parseInt(r.metrics?.clicks ?? "0"),
        leads:         0, // Google Ads não separa leads de conversions neste query
        conversions:   parseFloat(r.metrics?.conversions ?? "0"),
        roas:          spend > 0 ? revenue / spend : 0,
      };
    });

    // ── Por campanha × dia (para persistência) ────────────────────────────────
    if (persist) {
      const dayQuery = `
        SELECT
          campaign.id,
          campaign.name,
          campaign.advertising_channel_type,
          segments.date,
          metrics.cost_micros,
          metrics.impressions,
          metrics.clicks,
          metrics.conversions,
          metrics.conversions_value
        FROM campaign
        WHERE segments.date BETWEEN '${dateFrom}' AND '${dateTo}'
          AND campaign.status IN ('ENABLED', 'PAUSED')
        ORDER BY segments.date ASC
        LIMIT 500
      `;

      const dayRes  = await fetch(`${GADS_API}/customers/${customerId}/googleAds:search`, {
        method: "POST",
        headers,
        body: JSON.stringify({ query: dayQuery }),
      });
      const dayData = await dayRes.json() as { results?: unknown[] };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      result.by_day = ((dayData.results ?? []) as any[]).map(r => ({
        date:        r.segments?.date,
        campaign_id: String(r.campaign?.id ?? ""),
        spend:       (r.metrics?.costMicros ?? 0) / 1_000_000,
        impressions: parseInt(r.metrics?.impressions ?? "0"),
        clicks:      parseInt(r.metrics?.clicks ?? "0"),
        conversions: parseFloat(r.metrics?.conversions ?? "0"),
      }));

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const campNameMap: Record<string, string> = {};
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const campChannelMap: Record<string, string> = {};
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((campData.results ?? []) as any[]).forEach(r => {
        if (r.campaign?.id) {
          campNameMap[String(r.campaign.id)]    = r.campaign.name ?? "";
          campChannelMap[String(r.campaign.id)] = r.campaign.advertisingChannelType ?? "";
        }
      });

      // Mapeamento Google channel type → objective/label
      function googleObjective(channelType: string): { objective: string; label: string } {
        const map: Record<string, { objective: string; label: string }> = {
          SEARCH:        { objective: "SEARCH",        label: "clicks" },
          DISPLAY:       { objective: "DISPLAY",       label: "impressions" },
          SHOPPING:      { objective: "SHOPPING",      label: "conversions" },
          VIDEO:         { objective: "VIDEO",         label: "impressions" },
          SMART:         { objective: "SMART",         label: "conversions" },
          PERFORMANCE_MAX: { objective: "PERFORMANCE_MAX", label: "conversions" },
        };
        return map[channelType] ?? { objective: channelType || "UNKNOWN", label: "conversions" };
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rows: CampaignDayRow[] = ((dayData.results ?? []) as any[]).map(r => {
        const channelType = r.campaign?.advertisingChannelType
          ?? campChannelMap[String(r.campaign?.id)] ?? "";
        const { objective, label } = googleObjective(channelType);
        const conversions = parseFloat(r.metrics?.conversions ?? "0");
        const clicks      = parseInt(r.metrics?.clicks ?? "0");
        const impressions = parseInt(r.metrics?.impressions ?? "0");
        const objectiveValue = label === "clicks" ? clicks
          : label === "impressions" ? impressions
          : conversions;

        return {
          client_id:               integration.client_id,
          organization_id:         integration.organization_id,
          date:                    r.segments?.date ?? todayStr(),
          platform:                "google",
          campaign_id:             String(r.campaign?.id ?? ""),
          campaign_name:           campNameMap[String(r.campaign?.id)] ?? r.campaign?.name ?? "",
          objective:               objective || null,
          objective_metric_label:  label || null,
          objective_metric_value:  objectiveValue || null,
          spend:                   (r.metrics?.costMicros ?? 0) / 1_000_000,
          clicks,
          impressions,
          reach:                   0,
          leads:                   0,
          sales:                   conversions,
          revenue:                 parseFloat(r.metrics?.conversionsValue ?? "0"),
        };
      });

      if (rows.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: upsertResult, error: upsertErr } = await (supabase.rpc as any)(
          "upsert_campaign_data_batch",
          { p_records: rows },
        );
        if (upsertErr) {
          result.error = `persist_failed: ${upsertErr.message}`;
        } else {
          result.persisted = upsertResult as { inserted: number; updated: number; total: number };
        }
      } else {
        result.persisted = { inserted: 0, updated: 0, total: 0 };
      }
    }

  } catch (e: unknown) {
    result.error = e instanceof Error ? e.message : "unknown_error";
  }

  return result;
}

// ── Handler ───────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  let body: {
    organization_id?:  string;
    client_id?:        string;
    integration_id?:   string;
    date_from?:        string;
    date_to?:          string;
    date_preset?:      string;
    persist?:          boolean;
    mode?:             "sync" | "backfill";
  };
  try { body = await req.json(); }
  catch { return json({ error: "Body inválido" }, 400); }

  const {
    organization_id, client_id, integration_id,
    persist = false, mode = "sync",
  } = body;
  let { date_from, date_to, date_preset } = body;

  if (!organization_id) return json({ error: "organization_id é obrigatório" }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // ── Busca integrações Google Ads ──────────────────────────────────────────
  let query = admin
    .from("client_integrations")
    .select("id, client_id, organization_id, account_id, access_token, refresh_token, token_expires_at")
    .eq("organization_id", organization_id)
    .in("platform", ["google", "google_ads"])
    .not("account_id", "is", null);

  if (client_id)      query = query.eq("client_id", client_id);
  if (integration_id) query = query.eq("id", integration_id);

  const { data: integrations, error: intErr } = await query;
  if (intErr) return json({ error: intErr.message }, 500);
  if (!integrations || integrations.length === 0) {
    return json({ results: [], total_accounts: 0, message: "Nenhuma conta Google Ads conectada" });
  }

  // ── Determinar período ────────────────────────────────────────────────────
  if (!date_from && !date_to && !date_preset) {
    if (integration_id) {
      const { data: intRow } = await admin
        .from("client_integrations")
        .select("created_at, last_sync_at")
        .eq("id", integration_id)
        .maybeSingle();

      if (intRow?.last_sync_at) {
        date_preset = "last_3d";
      } else if (intRow?.created_at) {
        date_from = (intRow.created_at as string).slice(0, 10);
        date_to   = todayStr();
      } else {
        date_preset = "last_30d";
      }
    } else {
      date_preset = "last_30d";
    }
  }

  // Resolve preset para datas concretas (Google Ads API não aceita preset — só datas)
  if (!date_from || !date_to) {
    const resolved = presetToDates(date_preset ?? "last_30d");
    date_from = resolved.from;
    date_to   = resolved.to;
  }

  // ── Atualizar sync_status para 'syncing' ──────────────────────────────────
  if (persist && integration_id) {
    await admin
      .from("client_integrations")
      .update({ sync_status: "syncing" })
      .eq("id", integration_id);
  }

  // ── Processar cada integração ─────────────────────────────────────────────
  const results = await Promise.all(
    (integrations as IntegrationRow[]).map(async (integration) => {
      // Verifica e refresha token se necessário
      let accessToken = integration.access_token ?? "";

      if (!accessToken && !integration.refresh_token) {
        return {
          integration_id: integration.id,
          customer_id:    normalizeCustomerId(integration.account_id),
          client_id:      integration.client_id,
          error:          "no_token_configured",
        } as AccountResult;
      }

      // Refresh se expirado ou ausente
      if (
        integration.refresh_token &&
        (!accessToken || (integration.token_expires_at && new Date(integration.token_expires_at) < new Date()))
      ) {
        try {
          accessToken = await refreshGoogleToken(integration.refresh_token);
          // Salva o novo access token
          await admin
            .from("client_integrations")
            .update({
              access_token:    accessToken,
              token_expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
            })
            .eq("id", integration.id);
        } catch (e: unknown) {
          return {
            integration_id: integration.id,
            customer_id:    normalizeCustomerId(integration.account_id),
            client_id:      integration.client_id,
            error:          `token_refresh_failed: ${e instanceof Error ? e.message : "unknown"}`,
          } as AccountResult;
        }
      }

      return fetchGoogleAdsMetrics(
        integration,
        accessToken,
        date_from!,
        date_to!,
        persist,
        admin,
      );
    })
  );

  // ── Atualizar sync_status final ───────────────────────────────────────────
  if (persist && integration_id) {
    const anyError    = results.some(r => r.error);
    const totalRecs   = results.reduce((s, r) => s + (r.persisted?.total ?? 0), 0);
    const errorMsg    = results.find(r => r.error)?.error ?? null;

    await admin
      .from("client_integrations")
      .update({
        sync_status:       anyError ? "error" : "success",
        sync_error:        anyError ? errorMsg : null,
        last_sync_at:      new Date().toISOString(),
        last_sync_records: totalRecs,
      })
      .eq("id", integration_id);
  }

  const successful = results.filter(r => !r.error);
  const failed     = results.filter(r =>  r.error);

  return json({
    total_accounts: integrations.length,
    successful:     successful.length,
    failed:         failed.length,
    results,
  });
});
