/**
 * Edge Function: crm-manage-user  (Banco A — multi-tenant v5)
 *
 * Um registro em auth.users por par (email × cliente) — isolamento total.
 * E-mail interno: <slug>.<fnv8>@c8.internal  (FNV-1a 32-bit, síncrono)
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function cors(req: Request) {
  const origin = req.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin":  origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  };
}

function generatePassword(): string {
  const lower   = "abcdefghjkmnpqrstuvwxyz";
  const upper   = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const digits  = "23456789";
  const special = "!@#$%&*";
  const all     = lower + upper + digits + special;

  const rand = (s: string) => {
    const b = new Uint8Array(1);
    crypto.getRandomValues(b);
    return s[b[0] % s.length];
  };

  const chars = [rand(lower), rand(upper), rand(digits), rand(special),
    ...Array.from({ length: 8 }, () => rand(all))];

  for (let i = chars.length - 1; i > 0; i--) {
    const b = new Uint8Array(1);
    crypto.getRandomValues(b);
    const j = b[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function internalEmail(email: string, slug: string): string {
  const raw = `${email}::${slug}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h  = (h * 16777619) >>> 0;
  }
  const slugSafe = slug.replace(/[^a-z0-9-]/g, "-").slice(0, 40);
  return `${slugSafe}.${h.toString(16).padStart(8, "0")}@c8.internal`;
}

serve(async (req) => {
  const headers = cors(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...headers, "Content-Type": "application/json" },
    });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Sem autorização" }, 401);

    let body: Record<string, unknown>;
    try { body = await req.json(); }
    catch { return json({ error: "JSON inválido" }, 400); }

    const { action } = body;
    if (!action) return json({ error: "action obrigatório" }, 400);

    const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
    const SVC_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const caller = createClient(SUPA_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: ue } = await caller.auth.getUser();
    if (ue || !user) return json({ error: "Não autorizado" }, 401);

    const admin = createClient(SUPA_URL, SVC_KEY);

    const { data: prof } = await admin
      .from("profiles").select("organization_id").eq("id", user.id).maybeSingle();
    if (!prof?.organization_id) return json({ error: "Organização não encontrada" }, 400);

    const org_id = prof.organization_id as string;

    // ── invite ────────────────────────────────────────────────────────────────
    if (action === "invite") {
      const { client_id, email, name } = body as {
        action: string; client_id: string; email: string; name?: string;
      };
      if (!client_id || !email) return json({ error: "client_id e email obrigatórios" }, 400);

      // Limite de usuários
      const { data: plan } = await admin
        .from("crm_client_plans").select("max_users").eq("client_id", client_id).maybeSingle();
      const maxUsers = (plan as { max_users?: number } | null)?.max_users ?? 999;

      const { count: active } = await admin
        .from("dashboard_users")
        .select("id", { count: "exact", head: true })
        .eq("client_id", client_id).eq("active", true).neq("is_support", true);

      if ((active ?? 0) >= maxUsers) return json({ error: "user_limit_reached", limit: maxUsers }, 400);

      // Dados do cliente
      const { data: cl } = await admin
        .from("clients").select("name, company, dashboard_slug").eq("id", client_id).maybeSingle();
      const slug      = (cl as Record<string,string>|null)?.dashboard_slug;
      const clientName = (cl as Record<string,string>|null)?.company
                      ?? (cl as Record<string,string>|null)?.name ?? client_id;

      if (!slug) return json({ error: "Cliente sem dashboard_slug configurado" }, 400);

      const emailNorm  = email.trim().toLowerCase();
      const loginKey   = `${emailNorm}::${slug}`;
      const userName   = (name ?? emailNorm.split("@")[0]).trim();
      const intEmail   = internalEmail(emailNorm, slug);
      const userRole   = (active ?? 0) === 0 ? "owner" : "member";
      const tmpPwd     = generatePassword();

      // Duplicata neste cliente
      const { data: existing } = await admin
        .from("dashboard_users").select("id, active, auth_user_id")
        .eq("login_key", loginKey).maybeSingle();
      if ((existing as { active?: boolean }|null)?.active) {
        return json({ error: "Usuário já cadastrado para este cliente" }, 400);
      }

      // Criar em auth.users via Admin REST (fetch direto = erro detalhado)
      console.log("[crm-manage-user] criando:", intEmail, "org:", org_id);
      const r = await fetch(`${SUPA_URL}/auth/v1/admin/users`, {
        method: "POST",
        headers: {
          "Content-Type":  "application/json",
          "apikey":        SVC_KEY,
          "Authorization": `Bearer ${SVC_KEY}`,
        },
        body: JSON.stringify({
          email:         intEmail,
          password:      tmpPwd,
          email_confirm: true,
          user_metadata: {
            login_key: loginKey, real_email: emailNorm,
            client_id, client_slug: slug, full_name: userName, role: userRole,
            // organization_id passado nos metadados para que handle_new_user
            // vincule o usuário à organização da agência (não cria nova organização)
            organization_id: org_id,
            force_password_change: true,
            temp_password_expires_at: new Date(Date.now() + 72*60*60*1000).toISOString(),
          },
          app_metadata: { provider: "email", providers: ["email"] },
        }),
      });

      const rb = await r.json() as Record<string, unknown>;
      if (!r.ok) {
        console.error("[crm-manage-user] GoTrue error:", r.status, JSON.stringify(rb));
        return json({ error: String(rb.msg ?? rb.message ?? rb.error ?? "Erro ao criar usuário"), detail: rb }, 500);
      }

      const authUserId = (rb as { id: string }).id;

      // dashboard_users
      if (existing) {
        await admin.from("dashboard_users").update({
          active: true, auth_user_id: authUserId, full_name: userName,
          role: userRole, updated_at: new Date().toISOString(),
        }).eq("id", (existing as { id: string }).id);
      } else {
        await admin.from("dashboard_users").insert({
          client_id, organization_id: org_id, login_key: loginKey,
          real_email: emailNorm, client_slug: slug, auth_user_id: authUserId,
          full_name: userName, role: userRole, active: true, is_support: false,
        });
      }

      // crm_client_users
      const { data: ccu } = await admin
        .from("crm_client_users").select("id")
        .eq("client_id", client_id).ilike("email", emailNorm).maybeSingle();
      if (ccu) {
        await admin.from("crm_client_users")
          .update({ active: true, name: userName, user_id: authUserId })
          .eq("id", (ccu as { id: string }).id);
      } else {
        await admin.from("crm_client_users").insert({
          organization_id: org_id, client_id, user_id: authUserId,
          email: emailNorm, name: userName,
          is_primary: (active ?? 0) === 0, is_support: false, active: true,
        });
      }

      // E-mail via Resend
      const resendKey = Deno.env.get("RESEND_API_KEY");
      const fromEmail = Deno.env.get("RESEND_FROM_EMAIL") ?? "suporte@agenciac8.com.br";
      const base      = (Deno.env.get("C8_CONTROL_URL") ?? "https://app.c8control.com.br").replace(/\/$/, "");
      const loginUrl  = `${base}/${slug}`;

      let emailSent = false;
      let warning: string | undefined;

      if (resendKey) {
        try {
          const { getEmailTemplate } = await import("../_shared/emailTemplate.ts");
          const tpl = await getEmailTemplate(admin, org_id, "user_invite", {
            client_name: clientName, user_name: userName,
            user_email: emailNorm, temp_password: tmpPwd, dashboard_url: loginUrl,
          });
          const html = tpl?.html ?? `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
  <h2 style="color:#7c3aed">Seu acesso ao ${clientName} está pronto!</h2>
  <p>Olá, <strong>${userName}</strong>!</p>
  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:20px 0">
    <p><strong>URL:</strong> <a href="${loginUrl}">${loginUrl}</a></p>
    <p><strong>E-mail:</strong> ${emailNorm}</p>
    <p><strong>Senha temporária:</strong></p>
    <div style="background:#ede9fe;border-radius:6px;padding:12px;text-align:center">
      <span style="font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6">${tmpPwd}</span>
    </div>
  </div>
  <p style="color:#dc2626">⚠️ Altere sua senha no primeiro acesso.</p>
  <a href="${loginUrl}" style="background:#7c3aed;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;display:inline-block">Acessar o Dashboard</a>
</div>`;
          const er = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({ from: fromEmail, to: [emailNorm],
              subject: tpl?.subject ?? `Seu acesso ao ${clientName} foi criado`, html }),
          });
          if (er.ok) emailSent = true;
          else { const eb = await er.text(); warning = `Usuário criado mas e-mail não enviado: ${eb}`; }
        } catch (e) { warning = `Usuário criado mas erro ao enviar e-mail: ${String(e)}`; }
      } else {
        warning = "RESEND_API_KEY não configurado — e-mail não enviado.";
      }

      return json({ success: true, temp_password: tmpPwd, email_sent: emailSent, ...(warning ? { warning } : {}) });
    }

    // ── remove ────────────────────────────────────────────────────────────────
    if (action === "remove") {
      const { client_id, email, c8_user_id } = body as {
        action: string; client_id: string; email?: string; c8_user_id?: string;
      };
      if (!client_id) return json({ error: "client_id obrigatório" }, 400);
      if (!email && !c8_user_id) return json({ error: "email ou c8_user_id obrigatório" }, 400);

      let q = admin.from("dashboard_users").select("id, auth_user_id").eq("client_id", client_id);
      if (c8_user_id) q = q.eq("auth_user_id", c8_user_id);
      else if (email)  q = q.eq("real_email", email.trim().toLowerCase());

      const { data: du } = await q.maybeSingle();
      const authUserId = (du as Record<string,string>|null)?.auth_user_id ?? null;

      if (du) {
        await admin.from("dashboard_users")
          .update({ active: false, updated_at: new Date().toISOString() })
          .eq("id", (du as { id: string }).id);
      }

      let ccq = admin.from("crm_client_users").update({ active: false }).eq("client_id", client_id);
      if (c8_user_id) ccq = ccq.eq("user_id", c8_user_id);
      else if (email)  ccq = ccq.ilike("email", email.trim().toLowerCase());
      await ccq;

      if (authUserId) {
        await admin.auth.admin.deleteUser(authUserId);
      }

      return json({ success: true });
    }

    return json({ error: `Action desconhecida: ${action}` }, 400);

  } catch (err) {
    console.error("[crm-manage-user] erro:", err);
    return json({ error: String(err) }, 500);
  }
});
