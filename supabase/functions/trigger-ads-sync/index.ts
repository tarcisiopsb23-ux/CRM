/**
 * trigger-ads-sync — v1
 *
 * Wrapper seguro chamado pelo frontend com JWT do usuário.
 * Chama get-ads-metrics internamente com service role + persist=true.
 *
 * POST /trigger-ads-sync
 * Headers: Authorization: Bearer <user JWT>
 * Body: {
 *   integration_id:  string,   // ID em client_integrations
 *   organization_id: string,
 *   client_id?:      string,
 *   campaign_ids?:   string[], // se presente → mode=backfill
 *   date_from?:      string,   // override manual
 *   date_to?:        string,
 *   action?:         "list_campaigns" | "fetch_insights",
 * }
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl    = Deno.env.get("SUPABASE_URL")!;
  const serviceKey     = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const internalSecret = Deno.env.get("INTERNAL_SECRET") ?? "";

  // Autenticar usuário
  const authHeader = req.headers.get("Authorization") ?? "";
  const userToken  = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!userToken) return json({ error: "Não autorizado" }, 401);

  const anonKey   = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceKey;
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${userToken}` } },
  });

  const { data: { user }, error: authErr } = await userClient.auth.getUser();
  if (authErr || !user) return json({ error: "Não autorizado" }, 401);

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Verificar permissão (owner/admin/agency/support)
  const { data: profile } = await adminClient
    .from("profiles")
    .select("role, organization_id")
    .eq("id", user.id)
    .maybeSingle();

  const allowedRoles = ["owner", "admin", "agency", "support", "manager"];
  if (!allowedRoles.includes(profile?.role ?? "")) {
    return json({ error: "Acesso negado" }, 403);
  }

  let body: {
    integration_id?:  string;
    organization_id?: string;
    client_id?:       string;
    campaign_ids?:    string[];
    date_from?:       string;
    date_to?:         string;
    action?:          string;
  };
  try { body = await req.json(); }
  catch { return json({ error: "Body inválido" }, 400); }

  const { integration_id, organization_id, client_id, campaign_ids, date_from, date_to, action } = body;

  if (!organization_id) return json({ error: "organization_id é obrigatório" }, 400);

  // Validar que a integração pertence à organização (se fornecida)
  if (integration_id) {
    const { data: intRow } = await adminClient
      .from("client_integrations")
      .select("id, organization_id")
      .eq("id", integration_id)
      .eq("organization_id", organization_id)
      .maybeSingle();

    if (!intRow) return json({ error: "Integração não encontrada" }, 404);
  }

  // Determinar mode
  const mode = campaign_ids && campaign_ids.length > 0 ? "backfill" : "sync";

  // Chamar get-ads-metrics internamente
  const payload: Record<string, unknown> = {
    organization_id,
    client_id,
    integration_id,
    persist:  action !== "list_campaigns",
    mode,
    campaign_ids,
    date_from,
    date_to,
    action: action ?? "fetch_insights",
  };

  // Remover chaves undefined
  Object.keys(payload).forEach(k => payload[k] === undefined && delete payload[k]);

  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/get-ads-metrics`, {
      method: "POST",
      headers: {
        "Content-Type":      "application/json",
        "Authorization":     `Bearer ${serviceKey}`,
        "X-Internal-Secret": internalSecret,
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    return json(data, res.status);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "internal_error";
    return json({ error: msg }, 500);
  }
});
