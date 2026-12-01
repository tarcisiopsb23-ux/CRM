/**
 * Edge Function: c8-delete-user
 * Projeto: Maestr.ia
 *
 * Remove o usuário do Banco A (dashboard_users + auth.users).
 * Opera exclusivamente no Banco A — sem referências a client_supabase_url.
 *
 * Secrets (injetados automaticamente):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Não autorizado" }, 401);

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } }
    );

    const jwt = authHeader.replace("Bearer ", "").trim();
    const { data: { user: caller }, error: jwtErr } = await adminClient.auth.getUser(jwt);
    if (jwtErr || !caller) return json({ error: "Sessão inválida" }, 401);

    const { data: callerProfile } = await adminClient
      .from("profiles")
      .select("role")
      .eq("id", caller.id)
      .single();
    if (!["owner", "admin"].includes(callerProfile?.role ?? ""))
      return json({ error: "Apenas owner/admin podem excluir usuários" }, 403);

    const body = await req.json() as { client_id: string; email: string };
    const { client_id, email } = body;

    if (!client_id) return json({ error: "client_id é obrigatório" }, 400);
    if (!email?.includes("@")) return json({ error: "E-mail inválido" }, 400);

    // Find user in dashboard_users (Banco A)
    const { data: dashUser, error: duErr } = await adminClient
      .from("dashboard_users")
      .select("id, auth_user_id")
      .eq("client_id", client_id)
      .ilike("real_email", email)
      .maybeSingle();

    if (duErr) {
      console.error("[c8-delete-user] dashboard_users query error:", duErr);
      return json({ error: `Erro ao buscar usuário: ${duErr.message}` }, 500);
    }

    if (!dashUser) {
      console.log("[c8-delete-user] usuário não encontrado em dashboard_users:", email, client_id);
      return json({ success: true, message: "Usuário não encontrado (já removido ou nunca criado)." });
    }

    // Delete from dashboard_users
    const { error: deleteDuErr } = await adminClient
      .from("dashboard_users")
      .delete()
      .eq("id", dashUser.id);

    if (deleteDuErr) {
      console.error("[c8-delete-user] delete dashboard_users error:", deleteDuErr);
      return json({ error: `Erro ao excluir registro: ${deleteDuErr.message}` }, 500);
    }

    // Delete from auth.users (Banco A)
    if (dashUser.auth_user_id) {
      const { error: deleteAuthErr } = await adminClient.auth.admin.deleteUser(dashUser.auth_user_id);
      if (deleteAuthErr) {
        console.error("[c8-delete-user] deleteUser auth error:", deleteAuthErr);
        return json({ error: `Erro ao excluir auth user: ${deleteAuthErr.message}` }, 500);
      }
    }

    console.log("[c8-delete-user] usuário removido:", email, "auth_user_id:", dashUser.auth_user_id, "client:", client_id);
    return json({ success: true, message: `Usuário ${email} removido do Banco A.` });

  } catch (err) {
    console.error("[c8-delete-user]", err);
    return json({ error: `Erro interno: ${String(err)}` }, 500);
  }
});
