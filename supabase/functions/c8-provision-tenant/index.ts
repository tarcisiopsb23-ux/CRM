/**
 * Edge Function: c8-provision-tenant
 * Projeto: Maestr.ia
 *
 * Cria ou atualiza o usuário principal de um tenant no Banco A.
 * Opera exclusivamente no Banco A — sem referências a client_supabase_url.
 *
 * Cria usuário em auth.users com e-mail interno <email>::<slug>@c8.internal,
 * chama RPC create_dashboard_user, envia e-mail de boas-vindas via Resend,
 * e seta invite_pending = true em dashboard_users.
 *
 * Secrets (injetados automaticamente):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   RESEND_API_KEY, C8_FROM_EMAIL (opcional)
 *   C8_CONTROL_URL / APP_URL
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function generateTempPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const groups = 3;
  const groupLen = 4;
  let pwd = "";
  const bytes = new Uint8Array(groups * groupLen);
  crypto.getRandomValues(bytes);
  for (let g = 0; g < groups; g++) {
    if (g > 0) pwd += "-";
    for (let i = 0; i < groupLen; i++) pwd += chars[bytes[g * groupLen + i] % chars.length];
  }
  return pwd;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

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

    const { data: profile } = await adminClient
      .from("profiles")
      .select("role, organization_id")
      .eq("id", caller.id)
      .single();
    if (!["owner", "admin"].includes(profile?.role ?? ""))
      return json({ error: "Apenas owner/admin" }, 403);

    const body = await req.json() as {
      client_id: string;
      admin_email: string;
      admin_password?: string;
      tenant_name?: string;
      plan_name?: string;
      max_users?: number;
      send_welcome_email?: boolean;
    };

    const { client_id, admin_email } = body;
    if (!client_id) return json({ error: "client_id é obrigatório" }, 400);
    if (!admin_email?.includes("@")) return json({ error: "admin_email inválido" }, 400);

    // Fetch client info
    const { data: clientRow, error: clientErr } = await adminClient
      .from("clients")
      .select("name, company, dashboard_slug")
      .eq("id", client_id)
      .maybeSingle();

    if (clientErr || !clientRow) return json({ error: "Cliente não encontrado" }, 404);

    const displayName = body.tenant_name ?? clientRow.company ?? clientRow.name ?? admin_email.split("@")[0];
    const slug = (clientRow as Record<string, unknown>).dashboard_slug as string | null;
    const normalizedEmail = admin_email.trim().toLowerCase();

    // Internal email: <email>::<slug>@c8.internal
    const internalEmail = `${normalizedEmail}::${slug ?? client_id}@c8.internal`;

    const tempPassword = body.admin_password ?? generateTempPassword();

    // Check if dashboard user already exists (by real_email + client_id)
    const { data: existingDu } = await adminClient
      .from("dashboard_users")
      .select("id, auth_user_id")
      .eq("client_id", client_id)
      .ilike("real_email", normalizedEmail)
      .maybeSingle();

    let userId: string;
    let isNewUser: boolean;

    if (existingDu?.auth_user_id) {
      // Update existing auth user password
      const { error: updateErr } = await adminClient.auth.admin.updateUserById(existingDu.auth_user_id, {
        password: tempPassword,
        user_metadata: {
          full_name: displayName,
          client_id,
          role: "owner",
          force_password_change: true,
          temp_password_expires_at: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
        },
      });
      if (updateErr) return json({ error: `Erro ao atualizar senha: ${updateErr.message}` }, 500);
      userId = existingDu.auth_user_id;
      isNewUser = false;
    } else {
      // Create new auth user with internal email
      const { data: newUser, error: createErr } = await adminClient.auth.admin.createUser({
        email: internalEmail,
        password: tempPassword,
        email_confirm: true,
        user_metadata: {
          full_name: displayName,
          client_id,
          role: "owner",
          force_password_change: true,
          temp_password_expires_at: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
        },
      });
      if (createErr || !newUser?.user)
        return json({ error: `Erro ao criar usuário: ${createErr?.message}` }, 500);
      userId = newUser.user.id;
      isNewUser = true;
    }

    // Call RPC create_dashboard_user (creates row with login_key)
    const { data: rpcResult, error: rpcErr } = await adminClient.rpc("create_dashboard_user", {
      p_client_id: client_id,
      p_real_email: normalizedEmail,
      p_full_name: displayName,
      p_role: "owner",
    });

    const loginKey = rpcResult?.login_key ?? `${normalizedEmail}::${slug ?? client_id}`;

    if (rpcErr) {
      console.warn("[c8-provision-tenant] create_dashboard_user RPC error:", rpcErr.message);
    }

    // Link auth_user_id
    await adminClient.rpc("update_dashboard_user_auth_id", {
      p_login_key: loginKey,
      p_auth_user_id: userId,
    }).catch((e: unknown) => console.warn("[c8-provision-tenant] update_dashboard_user_auth_id:", e));

    // Set invite_pending = true
    await adminClient
      .from("dashboard_users")
      .update({ invite_pending: true })
      .eq("auth_user_id", userId);

    // Update provisioning status in Banco A
    await adminClient
      .from("crm_client_plans")
      .update({
        provisioned_at: new Date().toISOString(),
        provisioning_status: "confirmed",
      })
      .eq("client_id", client_id);

    await adminClient
      .from("clients")
      .update({ c8_control_enabled: true })
      .eq("id", client_id);

    // Send welcome email via Resend
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const fromEmail = Deno.env.get("C8_FROM_EMAIL") ?? "noreply@c8control.com.br";
    const c8Base = (Deno.env.get("C8_CONTROL_URL") ?? Deno.env.get("APP_URL") ?? "https://app.c8control.com.br").replace(/\/$/, "");
    const loginUrl = slug ? `${c8Base}/${slug}` : c8Base;

    if (resendKey && body.send_welcome_email !== false) {
      const { data: callerProfile } = await adminClient
        .from("profiles")
        .select("organization_id")
        .eq("id", caller.id)
        .single();
      const orgId = callerProfile?.organization_id;

      const { getEmailTemplate } = await import("../_shared/emailTemplate.ts");
      const tplSlug = isNewUser ? "tenant_welcome" : "password_reset";
      const tpl = orgId
        ? await getEmailTemplate(adminClient, orgId, tplSlug, {
            client_name: displayName,
            admin_email: normalizedEmail,
            temp_password: tempPassword,
            dashboard_url: loginUrl,
            plan_name: body.plan_name ?? "Starter",
            max_users: body.max_users ?? 1,
          })
        : null;

      const emailHtml = tpl?.html ?? `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
          <h2 style="color:#7c3aed">${isNewUser ? "Bem-vindo ao C8 Control!" : "Nova senha temporária"}</h2>
          <p>Olá, <strong>${displayName}</strong>!</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:20px 0">
            <p style="margin:6px 0"><strong>URL:</strong> <a href="${loginUrl}" style="color:#7c3aed">${loginUrl}</a></p>
            <p style="margin:6px 0"><strong>E-mail:</strong> ${normalizedEmail}</p>
            <p style="margin:12px 0 6px 0"><strong>Senha temporária (válida 72h):</strong></p>
            <div style="background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center">
              <span style="font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px">${tempPassword}</span>
            </div>
            ${isNewUser && body.plan_name ? `<p style="margin:8px 0 0;font-size:12px;color:#64748b">Plano: ${body.plan_name} · ${body.max_users ?? 1} usuário(s)</p>` : ""}
          </div>
          <p style="color:#dc2626;font-size:13px;font-weight:500">⚠️ Ao fazer login, você será solicitado a criar uma senha permanente.</p>
          <div style="margin:24px 0;text-align:center">
            <a href="${loginUrl}" style="background:#7c3aed;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Acessar o Dashboard</a>
          </div>
        </div>`;

      const emailSubject = tpl?.subject ?? (isNewUser
        ? "Seu acesso ao C8 Control está pronto!"
        : "Nova senha temporária — C8 Control");

      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: fromEmail, to: [normalizedEmail], subject: emailSubject, html: emailHtml }),
      }).catch((e: unknown) => console.warn("[c8-provision-tenant] email error:", e));
    }

    return json(
      { success: true, user_id: userId, email: normalizedEmail, is_new_user: isNewUser, temp_password: tempPassword },
      201
    );

  } catch (err) {
    console.error("[c8-provision-tenant]", err);
    return json({ error: `Erro interno: ${String(err)}` }, 500);
  }
});
