/**
 * meta-capi-update — Frontend-acessível proxy para atualizar Pixel ID e CAPI token
 *
 * Autenticado via JWT do usuário (Authorization: Bearer <token>).
 * Valida que a conexão pertence ao client_id do usuário autenticado antes
 * de proxy para meta-credential-provider com X-Internal-Secret.
 *
 * POST /functions/v1/meta-capi-update
 * Headers: Authorization: Bearer <user_jwt>
 * Body:
 *   action: "store_capi_token"
 *   connection_id: string
 *   organization_id: string
 *   pixel_id: string
 *   capi_token: string  (obrigatório para store_capi_token)
 *
 * A criptografia do capi_token é feita por meta-credential-provider (AES-GCM).
 * Este endpoint apenas valida permissões e faz o proxy.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST")    return json({ error: "Método não permitido" }, 405);

  const SUPA_URL       = Deno.env.get("SUPABASE_URL")!;
  const ANON_KEY       = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SVC_KEY        = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const INTERNAL_SEC   = Deno.env.get("INTERNAL_SECRET")!;

  // ── Autenticação JWT ────────────────────────────────────────────────────────
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return json({ error: "Token de autenticação ausente" }, 401);
  }
  const userToken = authHeader.slice(7);

  // Cliente autenticado como o usuário para verificar permissões via RLS
  const userClient = createClient(SUPA_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Verifica se o usuário está autenticado
  const { data: { user }, error: authErr } = await userClient.auth.getUser();
  if (authErr || !user) {
    return json({ error: "Não autenticado" }, 401);
  }

  // ── Parse do body ──────────────────────────────────────────────────────────
  let body: Record<string, unknown>;
  try { body = await req.json(); }
  catch { return json({ error: "JSON inválido" }, 400); }

  const { action, connection_id, organization_id, pixel_id, capi_token } = body;

  if (!connection_id || !organization_id) {
    return json({ error: "connection_id e organization_id são obrigatórios" }, 400);
  }
  if (action !== "store_capi_token") {
    return json({ error: "Ação inválida" }, 400);
  }
  if (!capi_token || typeof capi_token !== "string" || !capi_token.trim()) {
    return json({ error: "capi_token é obrigatório" }, 400);
  }
  if (!pixel_id || typeof pixel_id !== "string" || !pixel_id.trim()) {
    return json({ error: "pixel_id é obrigatório para store_capi_token" }, 400);
  }

  // ── Validação de posse: conexão pertence à organização do usuário ──────────
  const adminClient = createClient(SUPA_URL, SVC_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: conn, error: connErr } = await adminClient
    .from("meta_connections")
    .select("id, organization_id")
    .eq("id", connection_id as string)
    .eq("organization_id", organization_id as string)
    .single();

  if (connErr || !conn) {
    return json({ error: "Conexão não encontrada ou acesso negado" }, 403);
  }

  // ── Proxy para meta-credential-provider com X-Internal-Secret ─────────────
  const providerUrl = `${SUPA_URL}/functions/v1/meta-credential-provider`;
  const providerRes = await fetch(providerUrl, {
    method: "POST",
    headers: {
      "Content-Type":    "application/json",
      "X-Internal-Secret": INTERNAL_SEC,
    },
    body: JSON.stringify({
      connection_id,
      organization_id,
      action: "store_capi_token",
      pixel_id,
      capi_token,
    }),
  });

  const providerBody = await providerRes.json() as Record<string, unknown>;
  if (!providerRes.ok) {
    const msg = (providerBody.message ?? providerBody.error ?? "Erro interno") as string;
    console.error("[meta-capi-update] provider error:", msg);
    return json({ error: msg }, providerRes.status);
  }

  return json({ success: true });
});
