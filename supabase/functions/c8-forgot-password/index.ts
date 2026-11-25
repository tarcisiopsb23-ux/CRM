/**
 * c8-forgot-password
 *
 * Endpoint pÃºblico para recuperaÃ§Ã£o de senha do C8 Control.
 *
 * Fluxo:
 * 1. Valida e-mail
 * 2. Rate limiting por IP e por e-mail
 * 3. Detecta modo admin (Authorization header com role owner/admin)
 * 4. Gera link de recuperaÃ§Ã£o para usuÃ¡rio CRM (Profile 2) e/ou dashboard_users (Profile 1)
 * 5. Envia e-mail via Resend com template personalizado ou HTML inline
 *
 * SeguranÃ§a:
 * - Resposta anÃ´nima sempre genÃ©rica (nÃ£o revela existÃªncia do e-mail)
 * - Nunca loga o recovery link no console (exceto warn quando Resend falha)
 * - Rate limiting dual: por IP e por e-mail
 *
 * NOTE FOR DEPLOY:
 * - Add C8_CRM_URL secret to Supabase (URL pÃºblica do CRM/Maestria, ex: https://crm.agenciac8.com.br)
 * - Add C8_CONTROL_URL/redefine-senha* to Supabase Auth Redirect URL allow-list
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getEmailTemplate } from "../_shared/emailTemplate.ts";

// â”€â”€ CORS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// â”€â”€ Env â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const C8_FROM_EMAIL  = Deno.env.get("C8_FROM_EMAIL") ?? "noreply@c8control.com.br";
const C8_CONTROL_URL = (Deno.env.get("C8_CONTROL_URL") ?? "https://app.c8control.com.br").replace(/\/$/, "");
const C8_CRM_URL     = (Deno.env.get("C8_CRM_URL") ?? "").replace(/\/$/, "");

// â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function getClientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    req.headers.get("x-real-ip") ??
    "unknown"
  );
}

function buildProfile2RedirectTo(slug?: string | null): string {
  if (C8_CRM_URL && slug) {
    return `${C8_CONTROL_URL}/redefine-senha?profile=crm&return_to=${encodeURIComponent(C8_CRM_URL + "/public/dashboard/" + slug + "/crm/login")}`;
  }
  return `${C8_CONTROL_URL}/redefine-senha?profile=crm`;
}

const GENERIC_SUCCESS = {
  success: true,
  message: "Se o e-mail estiver cadastrado, vocÃª receberÃ¡ o link de redefiniÃ§Ã£o.",
};

const RATE_LIMIT_WINDOW = 60; // segundos

serve(async (req) => {
  // 1. OPTIONS
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "MÃ©todo nÃ£o permitido" }, 405);

  try {
    // 2. Parse body
    let body: { email?: string; slug?: string };
    try { body = await req.json(); }
    catch { return json({ error: "Corpo da requisiÃ§Ã£o invÃ¡lido" }, 400); }

    const emailRaw = (body.email ?? "").trim().toLowerCase();
    const slugParam = (body.slug ?? "").trim() || undefined;

    // Validate email
    if (!emailRaw || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailRaw) || emailRaw.length > 254) {
      return json({ error: "E-mail invÃ¡lido" }, 400);
    }
    const emailNorm = emailRaw;

    // 3. Admin client
    const supabaseUrl    = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 4. Rate limiting â€” dual key
    const clientIp = getClientIp(req);
    const now      = Math.floor(Date.now() / 1000);

    async function checkRateLimit(rateKey: string, maxAttempts: number): Promise<boolean> {
      const { data: row } = await admin
        .from("dashboard_login_attempts")
        .select("attempts, window_start, blocked_until")
        .eq("rate_key", rateKey)
        .maybeSingle();

      if (row?.blocked_until && now < row.blocked_until) return false;

      const windowStart = row?.window_start ?? now;
      const inWindow    = (now - windowStart) < RATE_LIMIT_WINDOW;
      const attempts    = inWindow ? (row?.attempts ?? 0) : 0;

      if (attempts >= maxAttempts) {
        await admin.from("dashboard_login_attempts").upsert({
          rate_key: rateKey, attempts, window_start: windowStart,
          blocked_until: windowStart + RATE_LIMIT_WINDOW, updated_at: new Date().toISOString(),
        }, { onConflict: "rate_key" });
        return false;
      }

      // Increment (fire-and-forget)
      admin.from("dashboard_login_attempts").upsert({
        rate_key: rateKey, attempts: attempts + 1,
        window_start: inWindow ? windowStart : now,
        blocked_until: null, updated_at: new Date().toISOString(),
      }, { onConflict: "rate_key" }).then(() => {}).catch(() => {});

      return true;
    }

    const ipOk    = await checkRateLimit(`forgot:${clientIp}`, 10);
    const emailOk = await checkRateLimit(`forgot_email:${emailNorm}`, 5);

    if (!ipOk || !emailOk) {
      return json(GENERIC_SUCCESS); // Silent â€” do not reveal blocking
    }

    // 5. Detect admin mode
    let isAdmin = false;
    const authHeader = req.headers.get("authorization") ?? req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token) {
      try {
        const { data: authUser } = await admin.auth.getUser(token);
        if (authUser?.user?.id) {
          const { data: profile } = await admin
            .from("profiles")
            .select("role")
            .eq("id", authUser.user.id)
            .maybeSingle();
          if (profile?.role === "owner" || profile?.role === "admin") {
            isAdmin = true;
          }
        }
      } catch { /* not an admin */ }
    }

    // 6. Collect targets
    type Target = {
      realEmail: string;
      link: string;
      clientName: string;
      dashboardUrl: string;
      orgId: string | null;
    };
    const targets: Target[] = [];

    // â”€â”€ Profile 2: CRM direct user â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    try {
      const redirectTo2 = buildProfile2RedirectTo(slugParam);
      const { data: p2Data, error: p2Err } = await admin.auth.admin.generateLink({
        type: "recovery",
        email: emailNorm,
        options: { redirectTo: redirectTo2 },
      });

      if (p2Err) {
        const msg = (p2Err.message ?? "").toLowerCase();
        if (!msg.includes("not found") && !msg.includes("user not found")) {
          console.error("[c8-forgot-password] generateLink profile2:", p2Err.message);
        }
        // On "not found" or other error â€” continue to Profile 1
      } else if (p2Data?.properties?.action_link) {
        // Resolve orgId
        let orgId: string | null = null;
        if (p2Data.user?.id) {
          const { data: prof } = await admin
            .from("profiles")
            .select("organization_id")
            .eq("id", p2Data.user.id)
            .maybeSingle();
          orgId = prof?.organization_id ?? null;
        }
        if (!orgId) {
          const { data: du } = await admin
            .from("dashboard_users")
            .select("organization_id")
            .eq("real_email", emailNorm)
            .limit(1)
            .maybeSingle();
          orgId = du?.organization_id ?? null;
        }

        const dashUrl = slugParam && C8_CRM_URL
          ? `${C8_CRM_URL}/public/dashboard/${slugParam}/crm/login`
          : C8_CRM_URL;

        targets.push({
          realEmail:   emailNorm,
          link:        p2Data.properties.action_link,
          clientName:  "C8 Control",
          dashboardUrl: dashUrl,
          orgId,
        });
      }
    } catch (err: any) {
      console.error("[c8-forgot-password] profile2 unexpected:", err?.message);
    }

    // â”€â”€ Profile 1: dashboard_users â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    try {
      let query = admin
        .from("dashboard_users")
        .select("auth_user_id, client_slug, organization_id, full_name, clients!inner(name, company, c8_control_enabled)")
        .eq("real_email", emailNorm)
        .eq("active", true)
        .order("client_slug", { ascending: true });

      if (slugParam) {
        query = query.eq("client_slug", slugParam) as typeof query;
      }

      const { data: rows, error: rowErr } = await query;

      if (rowErr) {
        console.error("[c8-forgot-password] dashboard_users query:", rowErr.message);
      } else if (rows && rows.length > 0) {
        const filtered = (rows as any[]).filter(r => r.clients?.c8_control_enabled !== false);
        const capped   = filtered.slice(0, 5);
        if (filtered.length > 5) {
          console.warn("[c8-forgot-password] e-mail", emailNorm, "has", filtered.length, "accounts â€” capping at 5");
        }

        for (const row of capped) {
          if (!row.auth_user_id) {
            console.warn("[c8-forgot-password] dashboard_user missing auth_user_id, client_slug:", row.client_slug);
            continue;
          }

          const { data: authUserData, error: authErr } = await admin.auth.admin.getUserById(row.auth_user_id);
          if (authErr || !authUserData?.user?.email) {
            console.error("[c8-forgot-password] getUserById error for", row.auth_user_id, ":", authErr?.message);
            continue;
          }

          const redirectTo = `${C8_CONTROL_URL}/redefine-senha?slug=${row.client_slug}`;
          const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
            type: "recovery",
            email: authUserData.user.email,
            options: { redirectTo },
          });

          if (linkErr || !linkData?.properties?.action_link) {
            console.error("[c8-forgot-password] generateLink profile1 for", row.client_slug, ":", linkErr?.message);
            continue;
          }

          targets.push({
            realEmail:   emailNorm,
            link:        linkData.properties.action_link,
            clientName:  (row.clients as any)?.company || (row.clients as any)?.name || row.full_name || row.client_slug,
            dashboardUrl: `${C8_CONTROL_URL}/${row.client_slug}`,
            orgId:       row.organization_id ?? null,
          });
        }
      }
    } catch (err: any) {
      console.error("[c8-forgot-password] profile1 unexpected:", err?.message);
    }

    // 7. No targets
    if (targets.length === 0) {
      return json(isAdmin
        ? { success: true, message: GENERIC_SUCCESS.message, sent: 0 }
        : GENERIC_SUCCESS
      );
    }

    // 8. Send emails
    let sent = 0;
    let warning: string | undefined;

    for (const target of targets) {
      // Build HTML
      let html = "";
      let subject = "RedefiniÃ§Ã£o de senha â€” C8 Control";

      const tmpl = target.orgId
        ? await getEmailTemplate(admin, target.orgId, "password_reset", {
            client_name:   target.clientName,
            user_email:    target.realEmail,
            recovery_link: target.link,
            dashboard_url: target.dashboardUrl,
          })
        : null;

      if (tmpl) {
        html    = tmpl.html;
        subject = tmpl.subject;
      } else {
        html = `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
  <h2 style="color:#2D8CC7">RedefiniÃ§Ã£o de senha â€” C8 Control</h2>
  <p>OlÃ¡, <strong>${target.clientName}</strong>!</p>
  <p>Clique no botÃ£o abaixo para redefinir sua senha (vÃ¡lido por 1 hora):</p>
  <div style="margin:24px 0;text-align:center">
    <a href="${target.link}" style="background:#2D8CC7;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Redefinir minha senha</a>
  </div>
  <p style="color:#64748b;font-size:13px">Se vocÃª nÃ£o solicitou a redefiniÃ§Ã£o, ignore este e-mail.</p>
</div>`;
      }

      if (!RESEND_API_KEY) {
        console.warn("[c8-forgot-password] LINK MANUAL para", target.realEmail, ":", target.link);
        warning = "RESEND_API_KEY nÃ£o configurada. E-mail nÃ£o enviado.";
        continue;
      }

      try {
        const resendRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from:    C8_FROM_EMAIL,
            to:      [target.realEmail],
            subject,
            html,
          }),
        });

        if (!resendRes.ok) {
          const resendBody = await resendRes.text().catch(() => "");
          console.warn("[c8-forgot-password] LINK MANUAL para", target.realEmail, ":", target.link);
          console.error("[c8-forgot-password] Resend error:", resendRes.status, resendBody);
          warning = "Falha ao enviar e-mail. Tente novamente em instantes.";
        } else {
          sent++;
        }
      } catch (sendErr: any) {
        console.warn("[c8-forgot-password] LINK MANUAL para", target.realEmail, ":", target.link);
        console.error("[c8-forgot-password] Resend exception:", sendErr?.message);
        warning = "Falha ao enviar e-mail. Tente novamente em instantes.";
      }
    }

    // 9. Response
    if (isAdmin) {
      return json({ success: true, message: GENERIC_SUCCESS.message, sent, ...(warning ? { warning } : {}) });
    }
    return json({ ...GENERIC_SUCCESS, ...(warning ? { warning } : {}) });

  } catch (err: any) {
    console.error("[c8-forgot-password] UNCAUGHT:", err);
    return json({ error: "Erro interno" }, 500);
  }
});

