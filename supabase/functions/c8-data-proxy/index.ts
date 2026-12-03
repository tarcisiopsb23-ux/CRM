/**
 * Edge Function: c8-data-proxy
 * Projeto: Maestr.ia
 *
 * Consulta dados diretamente no Banco A (dashboard_users), sem Banco B.
 *
 * Actions suportadas:
 *   users              — lista usuários ativos (dashboard_users, excluindo is_support)
 *   all_tenants_summary — resumo de todos os tenants da organização
 *
 * Body: { action: string, tenant_id?: string }
 *
 * Secrets (injetados automaticamente):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Não autorizado" }, 401);

    const jwt = authHeader.replace("Bearer ", "").trim();
    let userId: string | null = null;
    try {
      const payload = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      userId = payload.sub ?? null;
    } catch {
      return json({ error: "Token inválido" }, 401);
    }
    if (!userId) return json({ error: "Token sem sub" }, 401);

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } }
    );

    const { data: profile } = await adminClient
      .from("profiles")
      .select("role, organization_id")
      .eq("id", userId)
      .single();
    if (!["owner", "admin"].includes(profile?.role ?? ""))
      return json({ error: "Apenas owner/admin" }, 403);

    const orgId = profile.organization_id as string;

    let action: string | null = null;
    let tenantId: string | null = null;
    try {
      const b = await req.json();
      action = b?.action ?? null;
      tenantId = b?.tenant_id ?? null;
    } catch {
      return json({ error: "Body JSON inválido" }, 400);
    }

    if (!action) return json({ error: "Parâmetro 'action' é obrigatório" }, 400);

    // ── action: users — Banco A (dashboard_users) ─────────────────────────────
    if (action === "users") {
      if (!tenantId) return json({ error: "tenant_id é obrigatório para action=users" }, 400);

      const { data: users, error: usersErr } = await adminClient
        .from("dashboard_users")
        .select("id, auth_user_id, real_email, full_name, role, active, is_support, last_seen_at, invite_pending, created_at")
        .eq("client_id", tenantId)
        .eq("active", true)
        .neq("is_support", true)
        .order("created_at", { ascending: true });

      if (usersErr) {
        console.error("[c8-data-proxy] dashboard_users query error:", usersErr);
        return json({ users: [], count: 0, tenant_id: tenantId });
      }

      const mapped = (users ?? []).map((u: Record<string, unknown>) => ({
        id: u.id,
        user_id: u.auth_user_id ?? u.id,
        auth_user_id: u.auth_user_id ?? null,
        email: u.real_email,
        name: u.full_name ?? null,
        role: u.role,
        active: u.active,
        is_support: u.is_support ?? false,
        last_access_at: u.last_seen_at ?? null,
        invite_pending: u.invite_pending ?? false,
        created_at: u.created_at,
      }));

      return json({ users: mapped, count: mapped.length, tenant_id: tenantId });
    }

    // ── action: all_tenants_summary — Banco A ────────────────────────────────
    if (action === "all_tenants_summary") {
      const { data: plans } = await adminClient
        .from("crm_client_plans")
        .select("client_id")
        .eq("organization_id", orgId)
        .neq("subscription_status", "cancelado");

      const clientIds = (plans ?? []).map((p: { client_id: string }) => p.client_id);
      if (!clientIds.length) return json({ tenants: [] });

      // Fetch all active dashboard users for these clients in a single query
      const { data: allUsers, error: usersErr } = await adminClient
        .from("dashboard_users")
        .select("client_id, active, is_support")
        .in("client_id", clientIds)
        .eq("active", true);

      if (usersErr) {
        console.error("[c8-data-proxy] dashboard_users summary error:", usersErr);
        return json({ tenants: [] });
      }

      const countsByClient = new Map<string, number>();
      for (const u of (allUsers ?? []) as Array<{ client_id: string; is_support: boolean | null }>) {
        if (u.is_support) continue;
        countsByClient.set(u.client_id, (countsByClient.get(u.client_id) ?? 0) + 1);
      }

      const results = clientIds.map((cid) => {
        const total = countsByClient.get(cid) ?? 0;
        return { tenant_id: cid, active_users: total, total_users: total };
      });

      return json({ tenants: results });
    }

    return json({ error: `action "${action}" não suportada` }, 400);

  } catch (err) {
    console.error("[c8-data-proxy]", err);
    return json({ error: `Erro interno: ${String(err)}` }, 500);
  }
});
