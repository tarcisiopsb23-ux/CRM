/**
 * get-ads-demographics — v1
 *
 * Busca dados demográficos de campanhas (Meta + Google Ads) e persiste
 * em campaign_demographics via RPC upsert_campaign_demographics_batch.
 *
 * Meta: breakdown por age, gender, device, region, country
 * Google: segments.age_range, gender, device, geo_target_region, geo_target_country
 *
 * POST /get-ads-demographics
 * Headers: Authorization: Bearer <service_role_key>
 * Body: {
 *   organization_id: string,
 *   client_id?:      string,
 *   integration_id?: string,  // para client_integrations (google)
 *   date_from?:      string,
 *   date_to?:        string,
 *   date_preset?:    string,
 *   persist?:        boolean,
 *   mode?:           "sync" | "backfill",
 *   campaign_ids?:   string[],
 * }
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GRAPH    = "https://graph.facebook.com/v19.0";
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

function presetToDates(preset: string): { from: string; to: string } {
  const today = new Date();
  const fmt   = (d: Date) => d.toISOString().slice(0, 10);
  const ago   = (days: number) => { const d = new Date(today); d.setDate(d.getDate() - days); return d; };
  const map: Record<string, { from: string; to: string }> = {
    today:     { from: fmt(today),   to: fmt(today) },
    last_3d:   { from: fmt(ago(3)),  to: fmt(today) },
    last_7d:   { from: fmt(ago(7)),  to: fmt(today) },
    last_30d:  { from: fmt(ago(30)), to: fmt(today) },
    last_90d:  { from: fmt(ago(90)), to: fmt(today) },
    this_month: {
      from: fmt(new Date(today.getFullYear(), today.getMonth(), 1)),
      to:   fmt(today),
    },
  };
  return map[preset] ?? { from: fmt(ago(30)), to: fmt(today) };
}

// ── Normalize gender/device ───────────────────────────────────────────────────

function normalizeGender(raw: string): "male" | "female" | "unknown" {
  if (/female/i.test(raw)) return "female"; // female ANTES de male (evita captura por /male/)
  if (/male/i.test(raw))   return "male";
  return "unknown";
}

function normalizeDevice(raw: string): "mobile" | "desktop" | "tablet" | "unknown" {
  if (/mobile|smartphone/i.test(raw))   return "mobile";
  if (/desktop/i.test(raw))             return "desktop";
  if (/tablet|ipad/i.test(raw))         return "tablet";
  return "unknown";
}

// ── Resolve Meta token ────────────────────────────────────────────────────────

async function resolveMetaToken(
  connectionId: string,
  orgId: string,
  supabaseUrl: string,
  serviceKey: string,
  internalSecret: string,
): Promise<string | null> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/meta-credential-provider`, {
      method: "POST",
      headers: {
        "Content-Type":      "application/json",
        "Authorization":     `Bearer ${serviceKey}`,
        "X-Internal-Secret": internalSecret,
      },
      body: JSON.stringify({ connection_id: connectionId, organization_id: orgId, action: "get_token" }),
    });
    if (!res.ok) return null;
    const data = await res.json() as { access_token?: string };
    return data.access_token ?? null;
  } catch { return null; }
}

// ── Refresh Google token ──────────────────────────────────────────────────────

async function refreshGoogleToken(refreshToken: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token:  refreshToken,
      client_id:     Deno.env.get("GOOGLE_CLIENT_ID")     ?? "",
      client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "",
      grant_type:    "refresh_token",
    }),
  });
  const data = await res.json() as { access_token?: string; error?: string; error_description?: string };
  if (data.error) throw new Error(data.error_description ?? data.error);
  return data.access_token!;
}

interface DemoRow {
  organization_id: string;
  client_id:       string;
  period_date:     string;
  platform:        string;
  campaign_id:     string | null;
  campaign_name:   string | null;
  age_range:       string | null;
  gender:          string;
  device:          string;
  country:         string | null;
  state:           string | null;
  city:            string | null;
  impressions:     number;
  clicks:          number;
  spend:           number;
  conversions:     number;
}

// ── Meta demographics ─────────────────────────────────────────────────────────

async function fetchMetaDemographics(
  connectionId: string,
  accountIdRaw: string,
  clientId: string,
  orgId: string,
  token: string,
  dateFrom: string,
  dateTo: string,
  campaignIds: string[] | undefined,
): Promise<{ rows: DemoRow[]; error?: string }> {
  const accountId = accountIdRaw.startsWith("act_") ? accountIdRaw : `act_${accountIdRaw}`;
  const base      = `access_token=${encodeURIComponent(token)}`;
  const timeRange = `time_range=${encodeURIComponent(JSON.stringify({ since: dateFrom, until: dateTo }))}`;
  const campFilter = campaignIds && campaignIds.length > 0
    ? `&filtering=${encodeURIComponent(JSON.stringify([{ field: "campaign.id", operator: "IN", value: campaignIds }]))}`
    : "";

  const rows: DemoRow[] = [];

  // age + gender breakdown
  try {
    const url =
      `${GRAPH}/${accountId}/insights` +
      `?fields=campaign_id,campaign_name,spend,impressions,clicks,actions` +
      `&breakdowns=age,gender` +
      `&level=campaign&time_increment=1` +
      `&${timeRange}&limit=500${campFilter}&${base}`;
    const res  = await fetch(url);
    const body = await res.json() as {
      data?: unknown[];
      error?: { message: string; code: number };
    };
    if (body.error) return { rows: [], error: `${body.error.code}: ${body.error.message}` };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const r of (body.data ?? []) as any[]) {
      const leads = parseFloat(
        r.actions?.find((a: { action_type: string; value: string }) => a.action_type === "lead")?.value ?? "0"
      ) + parseFloat(
        r.actions?.find((a: { action_type: string; value: string }) => a.action_type === "onsite_conversion.lead_grouped")?.value ?? "0"
      );
      const purchases = parseFloat(
        r.actions?.find((a: { action_type: string; value: string }) => a.action_type === "purchase")?.value ?? "0"
      );
      rows.push({
        organization_id: orgId,
        client_id:       clientId,
        period_date:     r.date_start ?? dateFrom,
        platform:        "meta",
        campaign_id:     r.campaign_id ?? null,
        campaign_name:   r.campaign_name ?? null,
        age_range:       r.age ?? null,
        gender:          normalizeGender(r.gender ?? ""),
        device:          "unknown",
        country:         null,
        state:           null,
        city:            null,
        hour_of_day:     null,
        day_of_week:     new Date((r.date_start ?? dateFrom) + "T00:00:00").getDay(),
        impressions:     parseInt(r.impressions ?? "0"),
        clicks:          parseInt(r.clicks ?? "0"),
        spend:           parseFloat(r.spend ?? "0"),
        conversions:     leads + purchases,
      });
    }
  } catch (e) {
    return { rows: [], error: e instanceof Error ? e.message : "meta_demo_error" };
  }

  // device + region breakdown
  try {
    const url2 =
      `${GRAPH}/${accountId}/insights` +
      `?fields=campaign_id,campaign_name,spend,impressions,clicks` +
      `&breakdowns=device_platform,country,region` +
      `&level=campaign&time_increment=1` +
      `&${timeRange}&limit=500${campFilter}&${base}`;
    const res2  = await fetch(url2);
    const body2 = await res2.json() as { data?: unknown[] };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const r of (body2.data ?? []) as any[]) {
      rows.push({
        organization_id: orgId,
        client_id:       clientId,
        period_date:     r.date_start ?? dateFrom,
        platform:        "meta",
        campaign_id:     r.campaign_id ?? null,
        campaign_name:   r.campaign_name ?? null,
        age_range:       null,
        gender:          "unknown",
        device:          normalizeDevice(r.device_platform ?? ""),
        country:         r.country ?? null,
        state:           r.region  ?? null,
        city:            null,
        hour_of_day:     null,
        day_of_week:     new Date((r.date_start ?? dateFrom) + "T00:00:00").getDay(),
        impressions:     parseInt(r.impressions ?? "0"),
        clicks:          parseInt(r.clicks ?? "0"),
        spend:           parseFloat(r.spend ?? "0"),
        conversions:     0,
      });
    }
  } catch { /* non-fatal — age/gender já coletados */ }

  return { rows };
}

// ── Google Ads demographics ───────────────────────────────────────────────────

async function fetchGoogleDemographics(
  customerId: string,
  clientId: string,
  orgId: string,
  accessToken: string,
  dateFrom: string,
  dateTo: string,
  devToken: string,
): Promise<{ rows: DemoRow[]; error?: string }> {
  const headers = {
    "Authorization":   `Bearer ${accessToken}`,
    "developer-token": devToken,
    "Content-Type":    "application/json",
  };

  const query = `
    SELECT
      campaign.id,
      campaign.name,
      segments.age_range,
      segments.gender,
      segments.device,
      segments.date,
      geographic_view.country_criterion_id,
      metrics.impressions,
      metrics.clicks,
      metrics.cost_micros,
      metrics.conversions
    FROM geographic_view
    WHERE segments.date BETWEEN '${dateFrom}' AND '${dateTo}'
    ORDER BY segments.date ASC
    LIMIT 500
  `;

  try {
    const res  = await fetch(`${GADS_API}/customers/${customerId}/googleAds:search`, {
      method: "POST", headers, body: JSON.stringify({ query }),
    });
    const body = await res.json() as {
      results?: unknown[];
      error?: { message: string; code: number };
    };

    if (body.error) return { rows: [], error: `${body.error.code}: ${body.error.message}` };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: DemoRow[] = ((body.results ?? []) as any[]).map(r => ({
      organization_id: orgId,
      client_id:       clientId,
      period_date:     r.segments?.date ?? dateFrom,
      platform:        "google",
      campaign_id:     String(r.campaign?.id ?? ""),
      campaign_name:   r.campaign?.name ?? null,
      age_range:       r.segments?.ageRange?.replace("AGE_RANGE_", "").replace("_", "-") ?? null,
      gender:          normalizeGender(r.segments?.gender ?? ""),
      device:          normalizeDevice(r.segments?.device ?? ""),
      country:         r.geographicView?.countrycriterionId ? String(r.geographicView.countrycriterionId) : null,
      state:           null,
      city:            null,
      impressions:     parseInt(r.metrics?.impressions ?? "0"),
      clicks:          parseInt(r.metrics?.clicks ?? "0"),
      spend:           (r.metrics?.costMicros ?? 0) / 1_000_000,
      conversions:     parseFloat(r.metrics?.conversions ?? "0"),
    }));

    return { rows };
  } catch (e) {
    return { rows: [], error: e instanceof Error ? e.message : "google_demo_error" };
  }
}

// ── Handler ───────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST")   return json({ error: "Method not allowed" }, 405);

  const supabaseUrl    = Deno.env.get("SUPABASE_URL")!;
  const serviceKey     = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const internalSecret = Deno.env.get("INTERNAL_SECRET") ?? "";
  const devToken       = Deno.env.get("GOOGLE_ADS_DEVELOPER_TOKEN") ?? "";

  let body: {
    organization_id?:  string;
    client_id?:        string;
    integration_id?:   string;
    date_from?:        string;
    date_to?:          string;
    date_preset?:      string;
    persist?:          boolean;
    mode?:             "sync" | "backfill";
    campaign_ids?:     string[];
  };
  try { body = await req.json(); }
  catch { return json({ error: "Body inválido" }, 400); }

  const { organization_id, client_id, integration_id, persist = false, campaign_ids } = body;
  let { date_from, date_to, date_preset } = body;

  if (!organization_id) return json({ error: "organization_id é obrigatório" }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Período
  if (!date_from && !date_to && !date_preset) date_preset = "last_30d";
  if (!date_from || !date_to) {
    const resolved = presetToDates(date_preset ?? "last_30d");
    date_from = resolved.from;
    date_to   = resolved.to;
  }

  const results: Array<{ source: string; client_id: string | null; platform: string; error?: string; persisted?: unknown }> = [];

  // ── Meta Ads demographics ─────────────────────────────────────────────────
  {
    let metaQuery = admin
      .from("meta_connections")
      .select("id, organization_id, client_id, ad_account_id, status")
      .eq("organization_id", organization_id)
      .not("ad_account_id", "is", null)
      .in("status", ["active", "needs_reauthentication"]);
    if (client_id) metaQuery = metaQuery.eq("client_id", client_id);

    const { data: metaConns } = await metaQuery;

    for (const conn of (metaConns ?? [])) {
      const token = await resolveMetaToken(conn.id, conn.organization_id, supabaseUrl, serviceKey, internalSecret);
      if (!token) {
        results.push({ source: conn.id, client_id: conn.client_id, platform: "meta", error: "token_resolution_failed" });
        continue;
      }

      const { rows, error } = await fetchMetaDemographics(
        conn.id, conn.ad_account_id, conn.client_id, conn.organization_id,
        token, date_from, date_to, campaign_ids,
      );

      if (error) {
        results.push({ source: conn.id, client_id: conn.client_id, platform: "meta", error });
        continue;
      }

      if (persist && rows.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: upsertRes, error: upsertErr } = await (admin.rpc as any)(
          "upsert_campaign_demographics_batch", { p_records: rows }
        );
        results.push({
          source: conn.id, client_id: conn.client_id, platform: "meta",
          persisted: upsertErr ? { error: upsertErr.message } : upsertRes,
        });
      } else {
        results.push({ source: conn.id, client_id: conn.client_id, platform: "meta", persisted: { total: rows.length, dry_run: true } });
      }
    }
  }

  // ── Google Ads demographics ───────────────────────────────────────────────
  {
    let gQuery = admin
      .from("client_integrations")
      .select("id, client_id, organization_id, account_id, access_token, refresh_token, token_expires_at")
      .eq("organization_id", organization_id)
      .in("platform", ["google", "google_ads"])
      .not("account_id", "is", null);
    if (client_id)      gQuery = gQuery.eq("client_id", client_id);
    if (integration_id) gQuery = gQuery.eq("id", integration_id);

    const { data: gIntegrations } = await gQuery;

    for (const intg of (gIntegrations ?? [])) {
      let accessToken = intg.access_token ?? "";
      if (intg.refresh_token && (!accessToken || (intg.token_expires_at && new Date(intg.token_expires_at) < new Date()))) {
        try {
          accessToken = await refreshGoogleToken(intg.refresh_token);
          await admin.from("client_integrations").update({
            access_token: accessToken,
            token_expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
          }).eq("id", intg.id);
        } catch (e) {
          results.push({ source: intg.id, client_id: intg.client_id, platform: "google", error: `token_refresh_failed: ${e instanceof Error ? e.message : "unknown"}` });
          continue;
        }
      }

      if (!accessToken) {
        results.push({ source: intg.id, client_id: intg.client_id, platform: "google", error: "no_token" });
        continue;
      }

      const customerId = intg.account_id.replace(/-/g, "");
      const { rows, error } = await fetchGoogleDemographics(
        customerId, intg.client_id, intg.organization_id,
        accessToken, date_from, date_to, devToken,
      );

      if (error) {
        results.push({ source: intg.id, client_id: intg.client_id, platform: "google", error });
        continue;
      }

      if (persist && rows.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: upsertRes, error: upsertErr } = await (admin.rpc as any)(
          "upsert_campaign_demographics_batch", { p_records: rows }
        );
        results.push({
          source: intg.id, client_id: intg.client_id, platform: "google",
          persisted: upsertErr ? { error: upsertErr.message } : upsertRes,
        });
      } else {
        results.push({ source: intg.id, client_id: intg.client_id, platform: "google", persisted: { total: rows.length, dry_run: true } });
      }
    }
  }

  // Atualiza sync_status da integração se fornecido
  if (persist && integration_id) {
    const anyError   = results.some(r => r.error);
    const totalRecs  = results.reduce((s, r) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const p = r.persisted as any;
      return s + (p?.total ?? 0);
    }, 0);
    await admin.from("client_integrations").update({
      sync_status:       anyError ? "error" : "success",
      sync_error:        anyError ? (results.find(r => r.error)?.error ?? null) : null,
      last_sync_at:      new Date().toISOString(),
      last_sync_records: totalRecs,
    }).eq("id", integration_id);
  }

  return json({ results, total: results.length });
});
