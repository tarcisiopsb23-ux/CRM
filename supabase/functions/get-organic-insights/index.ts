/**
 * get-organic-insights — v1
 *
 * Busca métricas orgânicas de Facebook Pages e Instagram Business Accounts
 * via Meta Graph API e persiste em organic_insights via RPC upsert_organic_insights_batch.
 *
 * Métricas Facebook Page (por dia):
 *   page_impressions, page_impressions_organic, page_reach, page_engaged_users,
 *   page_post_engagements, page_fans, page_fan_adds, page_fan_removes,
 *   page_views_total, page_video_views
 *
 * Métricas Instagram Business (por dia):
 *   impressions, reach, profile_views, follower_count,
 *   email_contacts, phone_call_clicks, text_message_clicks,
 *   website_clicks, accounts_engaged
 *
 * Token resolvido via meta-credential-provider usando facebook_page_id e
 * instagram_account_id de meta_connections (que já existem).
 *
 * POST /get-organic-insights
 * Headers: Authorization: Bearer <service_role_key>
 * Body: {
 *   organization_id: string,
 *   client_id?:      string,
 *   date_from?:      string,   // YYYY-MM-DD
 *   date_to?:        string,
 *   date_preset?:    string,   // ex: "last_30d"
 *   persist?:        boolean,
 * }
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GRAPH = "https://graph.facebook.com/v19.0";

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
    today:      { from: fmt(today),   to: fmt(today) },
    yesterday:  { from: fmt(ago(1)),  to: fmt(ago(1)) },
    last_3d:    { from: fmt(ago(3)),  to: fmt(today) },
    last_7d:    { from: fmt(ago(7)),  to: fmt(today) },
    last_30d:   { from: fmt(ago(30)), to: fmt(today) },
    last_90d:   { from: fmt(ago(90)), to: fmt(today) },
    this_month: {
      from: fmt(new Date(today.getFullYear(), today.getMonth(), 1)),
      to:   fmt(today),
    },
    last_month: {
      from: fmt(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      to:   fmt(new Date(today.getFullYear(), today.getMonth(), 0)),
    },
  };
  return map[preset] ?? { from: fmt(ago(30)), to: fmt(today) };
}

// ── Resolve token via meta-credential-provider ────────────────────────────────

async function resolveToken(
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

// ── Exchange System User Token → Page Access Token ────────────────────────────

async function resolvePageToken(
  pageId: string,
  systemToken: string,
): Promise<string | null> {
  try {
    const url = `${GRAPH}/${pageId}?fields=access_token&access_token=${encodeURIComponent(systemToken)}`;
    const res  = await fetch(url);
    const body = await res.json() as { access_token?: string };
    return body.access_token ?? null;
  } catch { return null; }
}

// ── Tipos ─────────────────────────────────────────────────────────────────────

interface OrganicRow {
  organization_id: string;
  client_id:       string;
  platform:        "facebook" | "instagram";
  asset_id:        string;
  period_date:     string;
  period_type:     string;
  metric_name:     string;
  metric_value:    number;
}

interface ConnectionRow {
  id:                    string;
  organization_id:       string;
  client_id:             string | null;
  facebook_page_id:      string | null;
  instagram_account_id:  string | null;
}

// ── Fetch Facebook Page Insights ──────────────────────────────────────────────

async function fetchFacebookInsights(
  conn: ConnectionRow,
  pageToken: string,
  dateFrom: string,
  dateTo: string,
): Promise<OrganicRow[]> {
  const metrics = [
    "page_impressions",
    "page_impressions_organic",
    "page_reach",
    "page_engaged_users",
    "page_post_engagements",
    "page_fans",
    "page_fan_adds",
    "page_fan_removes",
    "page_views_total",
    "page_video_views",
  ];

  const url =
    `${GRAPH}/${conn.facebook_page_id}/insights` +
    `?metric=${metrics.join(",")}` +
    `&period=day` +
    `&since=${dateFrom}` +
    `&until=${dateTo}` +
    `&access_token=${encodeURIComponent(pageToken)}`;

  try {
    const res  = await fetch(url);
    const body = await res.json() as {
      data?: Array<{
        name: string;
        values: Array<{ value: number; end_time: string }>;
      }>;
      error?: { message: string };
    };

    if (body.error) {
      console.error("[get-organic-insights] FB error:", body.error.message);
      return [];
    }

    const rows: OrganicRow[] = [];
    for (const metric of (body.data ?? [])) {
      for (const point of (metric.values ?? [])) {
        // end_time é o fim do dia — usar o dia anterior como period_date
        const date = point.end_time
          ? new Date(new Date(point.end_time).getTime() - 86400000).toISOString().slice(0, 10)
          : dateFrom;

        if (date < dateFrom || date > dateTo) continue;

        rows.push({
          organization_id: conn.organization_id,
          client_id:       conn.client_id ?? "",
          platform:        "facebook",
          asset_id:        conn.facebook_page_id!,
          period_date:     date,
          period_type:     "day",
          metric_name:     metric.name,
          metric_value:    typeof point.value === "number" ? point.value : 0,
        });
      }
    }
    return rows;
  } catch { return []; }
}

// ── Fetch Instagram Business Insights ────────────────────────────────────────

async function fetchInstagramInsights(
  conn: ConnectionRow,
  pageToken: string,
  dateFrom: string,
  dateTo: string,
): Promise<OrganicRow[]> {
  // Instagram insights usa ig_account_id com page token
  const metrics = [
    "impressions",
    "reach",
    "profile_views",
    "accounts_engaged",
    "website_clicks",
    "email_contacts",
    "phone_call_clicks",
    "text_message_clicks",
  ];

  const url =
    `${GRAPH}/${conn.instagram_account_id}/insights` +
    `?metric=${metrics.join(",")}` +
    `&period=day` +
    `&since=${dateFrom}` +
    `&until=${dateTo}` +
    `&access_token=${encodeURIComponent(pageToken)}`;

  try {
    const res  = await fetch(url);
    const body = await res.json() as {
      data?: Array<{
        name: string;
        values: Array<{ value: number; end_time: string }>;
      }>;
      error?: { message: string };
    };

    if (body.error) {
      console.error("[get-organic-insights] IG error:", body.error.message);
      // Tenta follower_count separado (não aceita period=day)
    }

    const rows: OrganicRow[] = [];
    for (const metric of (body.data ?? [])) {
      for (const point of (metric.values ?? [])) {
        const date = point.end_time
          ? new Date(new Date(point.end_time).getTime() - 86400000).toISOString().slice(0, 10)
          : dateFrom;
        if (date < dateFrom || date > dateTo) continue;
        rows.push({
          organization_id: conn.organization_id,
          client_id:       conn.client_id ?? "",
          platform:        "instagram",
          asset_id:        conn.instagram_account_id!,
          period_date:     date,
          period_type:     "day",
          metric_name:     metric.name,
          metric_value:    typeof point.value === "number" ? point.value : 0,
        });
      }
    }

    // follower_count — lifetime (snapshot atual)
    try {
      const fcUrl =
        `${GRAPH}/${conn.instagram_account_id}` +
        `?fields=followers_count` +
        `&access_token=${encodeURIComponent(pageToken)}`;
      const fcRes  = await fetch(fcUrl);
      const fcBody = await fcRes.json() as { followers_count?: number };
      if (fcBody.followers_count !== undefined) {
        rows.push({
          organization_id: conn.organization_id,
          client_id:       conn.client_id ?? "",
          platform:        "instagram",
          asset_id:        conn.instagram_account_id!,
          period_date:     todayStr(),
          period_type:     "day",
          metric_name:     "follower_count",
          metric_value:    fcBody.followers_count,
        });
      }
    } catch { /* non-fatal */ }

    return rows;
  } catch { return []; }
}

// ── Handler ───────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST")   return json({ error: "Method not allowed" }, 405);

  const supabaseUrl    = Deno.env.get("SUPABASE_URL")!;
  const serviceKey     = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const internalSecret = Deno.env.get("INTERNAL_SECRET") ?? "";

  let body: {
    organization_id?:  string;
    client_id?:        string;
    date_from?:        string;
    date_to?:          string;
    date_preset?:      string;
    persist?:          boolean;
  };
  try { body = await req.json(); }
  catch { return json({ error: "Body inválido" }, 400); }

  const { organization_id, client_id, persist = false } = body;
  let { date_from, date_to, date_preset } = body;

  if (!organization_id) return json({ error: "organization_id é obrigatório" }, 400);

  if (!date_from && !date_to && !date_preset) date_preset = "last_30d";
  if (!date_from || !date_to) {
    const resolved = presetToDates(date_preset ?? "last_30d");
    date_from = resolved.from;
    date_to   = resolved.to;
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Busca conexões com page_id ou instagram_account_id
  let query = admin
    .from("meta_connections")
    .select("id, organization_id, client_id, facebook_page_id, instagram_account_id, status")
    .eq("organization_id", organization_id)
    .in("status", ["active", "needs_reauthentication"])
    .or("facebook_page_id.not.is.null,instagram_account_id.not.is.null");

  if (client_id) query = query.eq("client_id", client_id);

  const { data: connections, error: connErr } = await query;
  if (connErr) return json({ error: connErr.message }, 500);
  if (!connections || connections.length === 0) {
    return json({ results: [], message: "Nenhuma conexão com Page ou Instagram encontrada" });
  }

  const results: Array<{
    connection_id: string;
    client_id:     string | null;
    facebook?:     unknown;
    instagram?:    unknown;
    error?:        string;
  }> = [];

  for (const conn of connections as ConnectionRow[]) {
    const result: (typeof results)[0] = {
      connection_id: conn.id,
      client_id:     conn.client_id,
    };

    // Resolve System User Token → Page Token
    const systemToken = await resolveToken(conn.id, conn.organization_id, supabaseUrl, serviceKey, internalSecret);
    if (!systemToken) {
      result.error = "token_resolution_failed";
      results.push(result);
      continue;
    }

    const pageToken = conn.facebook_page_id
      ? (await resolvePageToken(conn.facebook_page_id, systemToken)) ?? systemToken
      : systemToken;

    // Facebook Page Insights
    if (conn.facebook_page_id) {
      const fbRows = await fetchFacebookInsights(conn, pageToken, date_from, date_to);

      if (persist && fbRows.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: upsertRes, error: upsertErr } = await (admin.rpc as any)(
          "upsert_organic_insights_batch", { p_records: fbRows }
        );
        result.facebook = upsertErr ? { error: upsertErr.message } : upsertRes;
      } else {
        result.facebook = { total: fbRows.length, dry_run: !persist };
      }
    }

    // Instagram Business Insights
    if (conn.instagram_account_id) {
      const igRows = await fetchInstagramInsights(conn, pageToken, date_from, date_to);

      if (persist && igRows.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: upsertRes, error: upsertErr } = await (admin.rpc as any)(
          "upsert_organic_insights_batch", { p_records: igRows }
        );
        result.instagram = upsertErr ? { error: upsertErr.message } : upsertRes;
      } else {
        result.instagram = { total: igRows.length, dry_run: !persist };
      }
    }

    results.push(result);
  }

  return json({ results, total_connections: connections.length });
});
