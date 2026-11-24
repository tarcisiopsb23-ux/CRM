/**
 * c8-forgot-password
 *
 * Endpoint público para recuperação de senha do C8 Control.
 * Suporta dois perfis de usuário:
 *   - Profile 2: usuário direto do CRM (auth.users do Banco A, sem dashboard_users)
 *   - Profile 1: usuário do dashboard C8 Control (via dashboard_users)
 *
 * Em modo anônimo, sempre retorna 200 com mensagem genérica.
 * Em modo admin (com token válido de owner/admin), retorna contagem de envios.
 *
 * Rate limiting:
 *   - Por IP: 10 tentativas / 60s
 *   - Por e-mail: 5 tentativas / 60s
 *
 * NOTAS DE DEPLOY:
 *   - Adicionar secret C8_CRM_URL ao Supabase (ex: https://crm.agenciac8.com.br)
 *   - Adicionar C8_CONTROL_URL/redefine-password* à allow-list de Redirect URLs no Supabase Auth
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getEmailTemplate } from "../_shared/emailTemplate.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const RESEND_API_KEY  = Deno.env.get("RESEND_API_KEY");
const C8_FROM_EMAIL   = Deno.env.get("C8_FROM_EMAIL") ?? "noreply@c8control.com.br";
const C8_CONTROL_URL  = (Deno.env.get("C8_CONTROL_URL") ?? "https://app.c8control.com.br").replace(/\/$/, "");
const C8_CRM_URL      = (Deno.env.get("C8_CRM_URL") ?? "").replace(/\/$/, "");

const RATE_LIMIT_WINDOW = 60; // segundos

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

async function checkRateLimit(
  admin: ReturnType<typeof createClient>,
  key: string,
  max: number
): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);

  const { data: rateRow } = await admin
    .from("dashboard_login_attempts")
    .select("attempts, window_start, blocked_until")
    .eq("rate_key", key)
    .maybeSingle();

  if (rateRow?.blocked_until && now < rateRow.blocked_until) return false;

  const windowStart = rateRow?.window_start ?? now;
  const inWindow    = (now - windowStart) < RATE_LIMIT_WINDOW;
  const attempts    = inWindow ? (rateRow?.attempts ?? 0) : 0;

  if (attempts >= max) {
    await admin.from("dashboard_login_attempts").upsert({
      rate_key:      key,
      attempts:      attempts,
      window_start:  windowStart,
      blocked_until: windowStart + RATE_LIMIT_WINDOW,
      updated_at:    new Date().toISOString(),
    }, { onConflict: "rate_key" });
    return false;
  }

  // Incrementa fire-and-forget
  admin.from("dashboard_login_attempts").upsert({
    rate_key:      key,
    attempts:      attempts + 1,
    window_start:  inWindow ? windowStart : now,
    blocked_until: null,
    updated_at:    new Date().toISOString(),
  }, { onConflict: "rate_key" }).then(() => {}).catch(() => {});

  return true;
}

function buildProfile2RedirectTo(slug?: string): string {
  if (C8_CRM_URL && slug) {
    const returnTo = encodeURIComponent(`${C8_CRM_URL}/public/dashboard/${slug}/crm/login`);
    return `${C8_CONTROL_URL}/redefine-password?profile=crm&return_to=${returnTo}`;
  }
  return `${C8_CONTROL_URL}/redefine-password?profile=crm`;
}

interface Target {
  realEmail: string;
  link: string;
  clientName: string;
  dashboardUrl: string;
  orgId: string | null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST")   return json({ error: "Método não permitido" }, 405);

  try {
    let body: { email?: string; slug?: string };
    try { body = await req.json(); }
    catch { return json({ error: "Corpo da requisição inválido" }, 400); }

    // ── Validate email ───────────────────────────────────────────────────────
    const emailRaw = body.email?.trim().toLowerCase() ?? "";
    if (
      !emailRaw ||
      emailRaw.length > 254 ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailRaw)
    ) {
      return json({ error: "E-mail inválido" }, 400);
    }
    const emailNorm = emailRaw;
    const slugParam = body.slug?.trim() ?? undefined;

    const supabaseUrl    = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // ── Rate limiting ────────────────────────────────────────────────────────
    const clientIp = getClientIp(req);
    const allowedByIp    = await checkRateLimit(admin, `forgot:${clientIp}`, 10);
    const allowedByEmail = await checkRateLimit(admin, `forgot_email:${emailNorm}`, 5);

    const GENERIC_SUCCESS = { success: true, message: "Se o e-mail estiver cadastrado, você receberá o link de redefinição." };

    if (!allowedByIp || !allowedByEmail) {
      return json(GENERIC_SUCCESS);
    }

    // ── Detect admin mode ────────────────────────────────────────────────────
    let isAdmin = false;
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";

    if (token) {
      try {
        const { data: { user: adminUser }, error: getUserErr } = await admin.auth.getUser(token);
        if (!getUserErr && adminUser) {
          const { data: profile } = await admin
            .from("profiles")
            .select("role")
            .eq("id", adminUser.id)
            .maybeSingle();
          if (profile?.role === "owner" || profile?.role === "admin") {
            isAdmin = true;
          }
        }
      } catch {
        // not admin — continue
      }
    }

    // ── Collect targets ──────────────────────────────────────────────────────
    const targets: Target[] = [];

    // Profile 2 — CRM direct user (auth.users, no dashboard_users entry)
    try {
      const redirectTo2 = buildProfile2RedirectTo(slugParam);
      const { data: p2Data, error: p2Err } = await admin.auth.admin.generateLink({
        type: "recovery",
        email: emailNorm,
        options: { redirectTo: redirectTo2 },
      });

      if (!p2Err && p2Data?.properties?.action_link) {
        // Resolve orgId
        let orgId: string | null = null;
        if (p2Data.user?.id) {
          const { data: profileRow } = await admin
            .from("profiles")
            .select("organization_id")
            .eq("id", p2Data.user.id)
            .maybeSingle();
          orgId = profileRow?.organization_id ?? null;

          if (!orgId) {
            const { data: duRow } = await admin
              .from("dashboard_users")
              .select("organization_id")
              .eq("real_email", emailNorm)
              .limit(1)
              .maybeSingle();
            orgId = duRow?.organization_id ?? null;
          }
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
      } else if (p2Err) {
        const errMsg = p2Err.message ?? "";
        if (!errMsg.toLowerCase().includes("not found") && !errMsg.toLowerCase().includes("user not found")) {
          console.error("[c8-forgot-password] generateLink profile2:", p2Err.message);
        }
        // Otherwise: expected — user doesn't exist in auth.users, fall through to Profile 1
      }
    } catch (p2Ex: any) {
      console.error("[c8-forgot-password] generateLink profile2 exception:", p2Ex?.message);
    }

    // Profile 1 — dashboard_users
    try {
      let q = admin
        .from("dashboard_users")
        .select("auth_user_id, client_slug, organization_id, full_name, clients!inner(name, company, c8_control_enabled)")
        .eq("real_email", emailNorm)
        .eq("active", true)
        .order("client_slug", { ascending: true });

      if (slugParam) {
        q = (q as any).eq("client_slug", slugParam);
      }

      const { data: rows, error: rowsErr } = await q;

      if (rowsErr) {
        console.error("[c8-forgot-password] dashboard_users query:", rowsErr.message);
      } else if (rows && rows.length > 0) {
        const filtered = rows.filter((r: any) => r.clients?.c8_control_enabled !== false);

        if (filtered.length > 5) {
          console.warn(`[c8-forgot-password] e-mail ${emailNorm} tem ${filtered.length} entradas; limitando a 5`);
        }

        const limited = filtered.slice(0, 5);

        for (const row of limited) {
          if (!row.auth_user_id) {
            console.warn("[c8-forgot-password] dashboard_users row sem auth_user_id, slug:", row.client_slug);
            continue;
          }

          const { data: authUserData, error: authUserErr } = await admin.auth.admin.getUserById(row.auth_user_id);
          if (authUserErr || !authUserData?.user) {
            console.error("[c8-forgot-password] getUserById error:", authUserErr?.message, "auth_user_id:", row.auth_user_id);
            continue;
          }

          const redirectTo1 = `${C8_CONTROL_URL}/redefine-password?slug=${row.client_slug}`;

          const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
            type: "recovery",
            email: authUserData.user.email!,
            options: { redirectTo: redirectTo1 },
          });

          if (linkErr || !linkData?.properties?.action_link) {
            console.error("[c8-forgot-password] generateLink profile1:", linkErr?.message, "slug:", row.client_slug);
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
    } catch (p1Ex: any) {
      console.error("[c8-forgot-password] profile1 exception:", p1Ex?.message);
    }

    // ── No targets ───────────────────────────────────────────────────────────
    if (targets.length === 0) {
      return json(isAdmin
        ? { success: true, message: GENERIC_SUCCESS.message, sent: 0 }
        : GENERIC_SUCCESS
      );
    }

    // ── Send emails ──────────────────────────────────────────────────────────
    let sent = 0;
    let warning: string | undefined;

    for (const target of targets) {
      const fallbackHtml = `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
  <h2 style="color:#2D8CC7">Redefinição de senha — C8 Control</h2>
  <p>Olá, <strong>${target.clientName}</strong>!</p>
  <p>Clique no botão abaixo para redefinir sua senha (válido por 1 hora):</p>
  <div style="margin:24px 0;text-align:center">
    <a href="${target.link}" style="background:#2D8CC7;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Redefinir minha senha</a>
  </div>
  <p style="color:#64748b;font-size:13px">Se você não solicitou a redefinição, ignore este e-mail.</p>
</div>`;

      let emailHtml = fallbackHtml;
      let emailSubject = "Redefinição de senha — C8 Control";

      if (target.orgId) {
        try {
          const tmpl = await getEmailTemplate(admin, target.orgId, "password_recovery", {
            client_name:    target.clientName,
            user_email:     target.realEmail,
            recovery_link:  target.link,
            dashboard_url:  target.dashboardUrl,
          });
          if (tmpl) {
            emailHtml    = tmpl.html;
            emailSubject = tmpl.subject;
          }
        } catch (tmplErr: any) {
          console.warn("[c8-forgot-password] getEmailTemplate error:", tmplErr?.message);
        }
      }

      if (!RESEND_API_KEY) {
        console.warn("[c8-forgot-password] LINK MANUAL para", target.realEmail, ":", target.link);
        warning = "RESEND_API_KEY não configurado. Verifique os logs para o link de redefinição.";
        sent++;
        continue;
      }

      try {
        const resendResp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from:    C8_FROM_EMAIL,
            to:      [target.realEmail],
            subject: emailSubject,
            html:    emailHtml,
          }),
        });

        if (!resendResp.ok) {
          const errBody = await resendResp.text().catch(() => "");
          console.warn("[c8-forgot-password] Resend non-2xx:", resendResp.status, errBody);
          console.warn("[c8-forgot-password] LINK MANUAL para", target.realEmail, ":", target.link);
          warning = `Falha ao enviar e-mail via Resend (status ${resendResp.status}). Verifique os logs.`;
        } else {
          sent++;
        }
      } catch (sendErr: any) {
        console.warn("[c8-forgot-password] LINK MANUAL para", target.realEmail, ":", target.link);
        console.error("[c8-forgot-password] Resend fetch error:", sendErr?.message);
        warning = "Erro ao conectar ao serviço de e-mail. Verifique os logs.";
      }
    }

    // ── Response ─────────────────────────────────────────────────────────────
    if (isAdmin) {
      return json({
        success: true,
        message: GENERIC_SUCCESS.message,
        sent,
        ...(warning ? { warning } : {}),
      });
    }

    return json({
      ...GENERIC_SUCCESS,
      ...(warning ? { warning } : {}),
    });

  } catch (err: any) {
    console.error("[c8-forgot-password] UNCAUGHT:", err);
    return json({ error: "Erro interno" }, 500);
  }
});
