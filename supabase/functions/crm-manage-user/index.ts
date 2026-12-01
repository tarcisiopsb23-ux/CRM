/**
 * Edge Function: crm-manage-user
 * Projeto: Maestr.ia
 *
 * Gerencia usuários do dashboard de um tenant, operando 100% no Banco A.
 * Cria/remove usuários em auth.users do Banco A e em dashboard_users.
 *
 * Actions: invite, remove
 *
 * Secrets (injetados automaticamente):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   RESEND_API_KEY, RESEND_FROM_EMAIL (opcional)
 *   C8_CONTROL_URL / APP_URL
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  };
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

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    // ── 1. Authenticate caller ────────────────────────────────────────────────
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return respond({ error: "Cabeçalho de autorização ausente" }, 401);

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return respond({ error: "Corpo da requisição inválido (JSON esperado)" }, 400);
    }

    const { action } = body;
    if (!action) return respond({ error: "Campo 'action' é obrigatório" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userError } = await authClient.auth.getUser();
    if (userError || !user) return respond({ error: "Não autorizado" }, 401);

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("organization_id, role")
      .eq("id", user.id)
      .single();

    if (profileError || !profile?.organization_id) {
      return respond({ error: "Organização não encontrada" }, 400);
    }

    const organization_id = profile.organization_id;

    // ─── action: invite ───────────────────────────────────────────────────────
    if (action === "invite") {
      const { client_id, email, name } = body as {
        action: string;
        client_id: string;
        email: string;
        name?: string;
      };

      if (!client_id || !email) return respond({ error: "client_id e email são obrigatórios" }, 400);

      // Verify user limit
      const { data: plan } = await adminClient
        .from("crm_client_plans")
        .select("max_users")
        .eq("client_id", client_id)
        .single();

      if (!plan) return respond({ error: "Plano não encontrado para este cliente" }, 404);

      // Fetch client info
      const { data: clientRow } = await adminClient
        .from("clients")
        .select("name, company, dashboard_slug")
        .eq("id", client_id)
        .single();

      const dashboardSlug = (clientRow as Record<string, unknown> | null)?.dashboard_slug as string | null;
      const clientName =
        (clientRow as Record<string, unknown> | null)?.company as string ??
        (clientRow as Record<string, unknown> | null)?.name as string ??
        client_id;

      // Count existing active dashboard users (excluding support)
      const { count: activeCount, error: countErr } = await adminClient
        .from("dashboard_users")
        .select("id", { count: "exact", head: true })
        .eq("client_id", client_id)
        .eq("active", true)
        .eq("is_support", false);

      if (countErr) {
        console.error("[crm-manage-user] Erro ao contar usuários:", countErr);
        return respond({ error: "Erro ao verificar limite de usuários" }, 500);
      }

      if ((activeCount ?? 0) >= plan.max_users) {
        return respond({ error: "user_limit_reached", limit: plan.max_users }, 400);
      }

      const normalizedEmail = email.trim().toLowerCase();

      // Check for duplicate in dashboard_users
      const { data: existing } = await adminClient
        .from("dashboard_users")
        .select("id, active, auth_user_id")
        .eq("client_id", client_id)
        .ilike("real_email", normalizedEmail)
        .maybeSingle();

      if (existing?.active) {
        return respond({ error: "Usuário já cadastrado para este cliente" }, 400);
      }

      const isPrimary = (activeCount ?? 0) === 0;
      const userRole = isPrimary ? "owner" : "member";
      const tempPassword = generateTempPassword();
      const userName = name ?? normalizedEmail.split("@")[0];

      // Internal email format: email::slug@c8.internal
      const internalEmail = `${normalizedEmail}::${dashboardSlug ?? client_id}@c8.internal`;

      // Step 1: Create dashboard_users row via RPC (gets login_key built from real_email + dashboard_slug)
      const { data: rpcResult, error: rpcErr } = await adminClient.rpc("create_dashboard_user", {
        p_client_id: client_id,
        p_real_email: normalizedEmail,
        p_full_name: userName,
        p_role: userRole,
      });

      const loginKey = rpcResult?.login_key ?? `${normalizedEmail}::${dashboardSlug ?? client_id}`;

      if (rpcErr) {
        console.warn("[crm-manage-user] create_dashboard_user RPC error:", rpcErr.message);
      }

      // Step 2: Create user in auth.users (Banco A) with internal email
      const { data: newUser, error: createError } = await adminClient.auth.admin.createUser({
        email: internalEmail,
        password: tempPassword,
        email_confirm: true,
        user_metadata: {
          full_name: userName,
          client_id,
          role: userRole,
          force_password_change: true,
          temp_password_expires_at: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
        },
      });

      if (createError || !newUser?.user) {
        console.error("[crm-manage-user] Erro ao criar usuário no Banco A:", createError);
        return respond({
          error: createError?.message ?? "Erro ao criar usuário",
        }, 500);
      }

      const authUserId = newUser.user.id;

      // Step 3: Link auth_user_id in dashboard_users
      await adminClient.rpc("update_dashboard_user_auth_id", {
        p_login_key: loginKey,
        p_auth_user_id: authUserId,
      }).catch((e: unknown) => console.warn("[crm-manage-user] update_dashboard_user_auth_id error:", e));

      // Set invite_pending = true
      await adminClient
        .from("dashboard_users")
        .update({ invite_pending: true })
        .eq("auth_user_id", authUserId);

      // Also track in crm_client_users (local fallback)
      if (existing) {
        await adminClient
          .from("crm_client_users")
          .update({ active: true, name: name ?? null, user_id: authUserId, is_primary: isPrimary })
          .eq("id", existing.id);
      } else {
        await adminClient
          .from("crm_client_users")
          .insert({
            organization_id,
            client_id,
            user_id: authUserId,
            email: normalizedEmail,
            name: name ?? null,
            is_primary: isPrimary,
            is_support: false,
          })
          .catch((e: unknown) => console.warn("[crm-manage-user] crm_client_users insert:", e));
      }

      // Send email via Resend
      const resendKey = Deno.env.get("RESEND_API_KEY");
      const fromEmail = Deno.env.get("RESEND_FROM_EMAIL") ?? "noreply@c8control.com.br";
      const c8Base = (Deno.env.get("C8_CONTROL_URL") ?? Deno.env.get("APP_URL") ?? "https://app.c8control.com.br").replace(/\/$/, "");
      const loginUrl = dashboardSlug ? `${c8Base}/${dashboardSlug}` : c8Base;

      let emailSent = false;
      let emailWarning: string | undefined;

      if (resendKey) {
        const { getEmailTemplate } = await import("../_shared/emailTemplate.ts");
        const tpl = await getEmailTemplate(adminClient, organization_id, "user_invite", {
          client_name: clientName,
          user_name: userName,
          user_email: normalizedEmail,
          temp_password: tempPassword,
          dashboard_url: loginUrl,
        });

        const emailHtml = tpl?.html ?? `
          <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
            <h2 style="color:#7c3aed">Seu acesso ao ${clientName} está pronto!</h2>
            <p>Olá, <strong>${userName}</strong>!</p>
            <p>Você foi convidado para acessar o dashboard de <strong>${clientName}</strong>.</p>
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:20px 0">
              <p style="margin:6px 0"><strong>URL:</strong> <a href="${loginUrl}" style="color:#7c3aed">${loginUrl}</a></p>
              <p style="margin:6px 0"><strong>E-mail:</strong> ${normalizedEmail}</p>
              <p style="margin:12px 0 6px 0"><strong>Senha temporária (válida 72h):</strong></p>
              <div style="background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center">
                <span style="font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px">${tempPassword}</span>
              </div>
            </div>
            <p style="color:#dc2626;font-size:13px;font-weight:500">⚠️ Por segurança, altere sua senha no primeiro acesso.</p>
            <div style="margin:24px 0;text-align:center">
              <a href="${loginUrl}" style="background:#7c3aed;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Acessar o Dashboard</a>
            </div>
          </div>`;

        const emailSubject = tpl?.subject ?? `Seu acesso ao ${clientName} foi criado`;

        const emailRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [normalizedEmail],
            subject: emailSubject,
            html: emailHtml,
          }),
        });

        if (emailRes.ok) {
          emailSent = true;
        } else {
          const errBody = await emailRes.text();
          console.warn("[crm-manage-user] Resend error:", errBody);
          emailWarning = `Usuário criado mas e-mail não enviado (Resend: ${errBody})`;
        }
      } else {
        emailWarning = "RESEND_API_KEY não configurado — e-mail não enviado.";
      }

      return respond({
        success: true,
        temp_password: tempPassword,
        email_sent: emailSent,
        ...(emailWarning ? { warning: emailWarning } : {}),
      });
    }

    // ─── action: remove ───────────────────────────────────────────────────────
    if (action === "remove") {
      const { client_id, email, c8_user_id } = body as {
        action: string;
        client_id: string;
        email?: string;
        c8_user_id?: string;
      };

      if (!client_id) return respond({ error: "client_id é obrigatório" }, 400);
      if (!email && !c8_user_id) return respond({ error: "email ou c8_user_id é obrigatório" }, 400);

      // Find user in dashboard_users
      let duQuery = adminClient
        .from("dashboard_users")
        .select("id, auth_user_id")
        .eq("client_id", client_id);

      if (c8_user_id) {
        duQuery = duQuery.eq("auth_user_id", c8_user_id);
      } else if (email) {
        duQuery = duQuery.ilike("real_email", email);
      }

      const { data: dashUser } = await duQuery.maybeSingle();

      if (dashUser) {
        // Delete from dashboard_users
        await adminClient
          .from("dashboard_users")
          .delete()
          .eq("id", dashUser.id);

        // Delete from auth.users (Banco A)
        const targetAuthId = dashUser.auth_user_id ?? c8_user_id;
        if (targetAuthId) {
          const { error: deleteAuthErr } = await adminClient.auth.admin.deleteUser(targetAuthId);
          if (deleteAuthErr) {
            console.warn("[crm-manage-user] deleteUser error:", deleteAuthErr.message);
          }
        }
      }

      // Also clean up crm_client_users (local tracking)
      const { data: localRecord } = await adminClient
        .from("crm_client_users")
        .select("id, user_id")
        .eq("client_id", client_id)
        .ilike("email", email ?? "")
        .maybeSingle();

      const { data: localById } = !localRecord && c8_user_id
        ? await adminClient
            .from("crm_client_users")
            .select("id, user_id")
            .eq("client_id", client_id)
            .eq("user_id", c8_user_id)
            .maybeSingle()
        : { data: null };

      const record = localRecord ?? localById;
      if (record) {
        await adminClient
          .from("crm_client_users")
          .update({ active: false })
          .eq("id", record.id)
          .eq("client_id", client_id);
      }

      return respond({ success: true });
    }

    return respond({ error: `Action desconhecida: ${action}` }, 400);

  } catch (err) {
    console.error("[crm-manage-user] Erro interno:", err);
    return respond({ error: `Erro interno: ${String(err)}` }, 500);
  }
});
