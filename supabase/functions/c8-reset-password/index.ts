/**
 * Edge Function: c8-reset-password
 * Projeto: Maestr.ia
 *
 * Reseta/cria a senha do usuário principal de um tenant no Banco A.
 * Também funciona como "reenvio de convite" quando resend_invite=true.
 *
 * Busca o usuário em dashboard_users filtrando por client_id,
 * atualiza a senha via auth.admin, envia e-mail via Resend e
 * seta invite_pending = true em dashboard_users.
 *
 * Secrets (todos injetados automaticamente no Supabase):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   RESEND_API_KEY, RESEND_FROM_EMAIL (opcional)
 *   C8_CONTROL_URL / APP_URL (URL base do dashboard)
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getEmailTemplate } from "../_shared/emailTemplate.ts";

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
  // Formato: Xxxx-9999-!xxx — garante maiúscula, número e símbolo para políticas de senha forte
  const lower  = "abcdefghjkmnpqrstuvwxyz";
  const upper  = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const digits = "23456789";
  const syms   = "!@#$";

  const rand = (chars: string) => chars[Math.floor(Math.random() * chars.length)];
  const randBytes = (chars: string, n: number) => {
    const bytes = new Uint8Array(n);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(b => chars[b % chars.length]).join("");
  };

  // Garantir pelo menos 1 de cada categoria obrigatória
  const part1 = rand(upper) + randBytes(lower, 3);   // Xxxx
  const part2 = randBytes(digits, 4);                 // 9999
  const part3 = rand(syms) + randBytes(lower, 3);     // !xxx

  return `${part1}-${part2}-${part3}`;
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

    // Validate caller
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
      tenant_id?: string;
      user_id?: string;
      email?: string;
      resend_invite?: boolean;
    };

    const { tenant_id, user_id, resend_invite } = body;
    if (!tenant_id && !user_id) return json({ error: "tenant_id ou user_id é obrigatório" }, 400);

    // ── Busca o usuário alvo ──────────────────────────────────────────────────
    let dashboardUser: { id: string; auth_user_id: string | null; real_email: string | null; login_key: string | null; client_id: string } | null = null;

    if (user_id) {
      // Busca por auth_user_id individual
      const { data, error: duErr } = await adminClient
        .from("dashboard_users")
        .select("id, auth_user_id, real_email, login_key, client_id")
        .eq("auth_user_id", user_id)
        .maybeSingle();
      if (duErr || !data?.auth_user_id) {
        return json({ error: "Usuário não encontrado em dashboard_users." }, 404);
      }
      dashboardUser = data;
    } else {
      // Busca o usuário do tenant.
      // Primeiro tenta usar o primary_user_email de crm_client_plans para garantir
      // que seja o usuário principal correto, não o primeiro por created_at.
      let targetEmail = body.email ?? null;

      if (!targetEmail) {
        const { data: planRow } = await adminClient
          .from("crm_client_plans")
          .select("primary_user_email")
          .eq("client_id", tenant_id!)
          .maybeSingle();
        targetEmail = planRow?.primary_user_email ?? null;
      }

      let tenantQuery = adminClient
        .from("dashboard_users")
        .select("id, auth_user_id, real_email, login_key, client_id")
        .eq("client_id", tenant_id!)
        .eq("is_support", false);

      if (targetEmail) {
        tenantQuery = tenantQuery.eq("real_email", targetEmail);
      } else {
        // Fallback: pega o primeiro por ordem de criação
        tenantQuery = tenantQuery.order("created_at", { ascending: true }).limit(1);
      }

      const { data, error: duErr } = await tenantQuery.maybeSingle();
      if (duErr || !data) {
        return json({ error: "Usuário principal não encontrado em dashboard_users. Provisione o tenant primeiro." }, 404);
      }

      // Se auth_user_id é NULL, tentar localizar ou criar o usuário em auth.users
      if (!data.auth_user_id) {
        // login_key formato: "email::slug" → email interno: "email::slug@c8.internal"
        const loginKey = data.login_key ?? `${data.real_email}::tenant`;
        const internalEmail = loginKey.includes('@c8.internal') ? loginKey : `${loginKey}@c8.internal`;
        console.log("[c8-reset-password] auth_user_id NULL, buscando em auth.users:", internalEmail);

        // Busca via Admin API — tenta páginas para cobrir mais de 1000 usuários
        let existingUserId: string | null = null;
        try {
          let page = 1;
          let found = false;
          while (!found) {
            const { data: { users }, error: listErr } = await adminClient.auth.admin.listUsers({ perPage: 1000, page });
            if (listErr || !users?.length) break;
            const match = users.find(u => u.email === internalEmail || u.email === data.real_email);
            if (match) { existingUserId = match.id; found = true; }
            if (users.length < 1000) break;
            page++;
          }
        } catch (e) {
          console.error("[c8-reset-password] Erro ao buscar auth.users:", e);
        }

        if (existingUserId) {
          console.log("[c8-reset-password] Usuário encontrado em auth.users:", existingUserId);
          await adminClient.from('dashboard_users').update({ auth_user_id: existingUserId }).eq('id', data.id);
          data.auth_user_id = existingUserId;
        } else {
          console.log("[c8-reset-password] Criando novo usuário em auth.users:", internalEmail);
          const { data: newUser, error: createErr } = await adminClient.auth.admin.createUser({
            email: internalEmail,
            password: crypto.randomUUID().replace(/-/g, '').slice(0, 16) + 'Aa1!',
            email_confirm: true,
            user_metadata: { real_email: data.real_email, client_id: data.client_id }
          });
          if (createErr) {
            // Se o email já existe (conflito), tentar buscá-lo novamente
            if (createErr.message?.includes('already registered') || createErr.message?.includes('already exists')) {
              console.warn("[c8-reset-password] Email já existe, tentando buscar novamente:", internalEmail);
              try {
                const { data: { users } } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
                const match = users?.find(u => u.email === internalEmail);
                if (match) {
                  await adminClient.from('dashboard_users').update({ auth_user_id: match.id }).eq('id', data.id);
                  data.auth_user_id = match.id;
                } else {
                  console.error("[c8-reset-password] Falha ao criar auth user:", createErr);
                  return json({ error: `Falha ao criar usuário: ${createErr.message}` }, 500);
                }
              } catch (e2) {
                console.error("[c8-reset-password] Erro no fallback de busca:", e2);
                return json({ error: `Falha ao criar usuário: ${createErr.message}` }, 500);
              }
            } else {
              console.error("[c8-reset-password] Falha ao criar auth user:", createErr);
              return json({ error: `Falha ao criar usuário: ${createErr.message}` }, 500);
            }
          } else if (!newUser?.user) {
            return json({ error: 'Falha ao criar usuário: resposta vazia' }, 500);
          } else {
            await adminClient.from('dashboard_users').update({ auth_user_id: newUser.user.id }).eq('id', data.id);
            data.auth_user_id = newUser.user.id;
            console.log("[c8-reset-password] Novo usuário criado:", newUser.user.id);
          }
        }
      }

      dashboardUser = data;
    }

    const resolvedTenantId = tenant_id ?? dashboardUser!.client_id;

    // Fetch client info
    const { data: clientRow, error: clientErr } = await adminClient
      .from("clients")
      .select("name, company, dashboard_slug")
      .eq("id", resolvedTenantId)
      .maybeSingle();

    if (clientErr || !clientRow) return json({ error: "Cliente não encontrado" }, 404);

    const displayName = clientRow.company ?? clientRow.name ?? resolvedTenantId;
    const slug = clientRow.dashboard_slug as string | null;
    const c8Base = (Deno.env.get("C8_CONTROL_URL") ?? Deno.env.get("APP_URL") ?? "https://app.c8control.com.br").replace(/\/$/, "");
    const loginUrl = slug
      ? `${c8Base}/${slug}/login`
      : c8Base;

    const tempPassword = generateTempPassword();
    const userEmail = dashboardUser!.real_email ?? body.email ?? dashboardUser!.login_key?.split("::")?.[0] ?? "";

    console.log("[c8-reset-password] Atualizando senha para auth_user_id:", dashboardUser!.auth_user_id, "email:", userEmail);

    // Update password via auth.admin — also set temp_password_expires_at
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const { error: updateErr } = await adminClient.auth.admin.updateUserById(dashboardUser!.auth_user_id!, {
      password: tempPassword,
      user_metadata: {
        force_password_change: true,
        temp_password_expires_at: expiresAt,
      },
    });
    if (updateErr) {
      console.error("[c8-reset-password] Erro updateUserById:", updateErr);
      return json({ error: `Erro ao atualizar senha: ${updateErr.message}` }, 500);
    }

    console.log("[c8-reset-password] Senha atualizada. Enviando e-mail para:", userEmail);

    // Set invite_pending = true in dashboard_users
    await adminClient
      .from("dashboard_users")
      .update({ invite_pending: true })
      .eq("id", dashboardUser!.id);

    // Update provisioning_status in crm_client_plans (only when acting on tenant level)
    if (!user_id) {
      await adminClient
        .from("crm_client_plans")
        .update({ provisioning_status: "sent" })
        .eq("client_id", resolvedTenantId);
    }

    // Send email via Resend
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const fromEmail = Deno.env.get("C8_FROM_EMAIL") ?? "noreply@c8control.com.br";

    if (!resendKey) {
      return json({
        success: true,
        temp_password: tempPassword,
        warning: "RESEND_API_KEY não configurado — e-mail não enviado.",
      });
    }

    const orgId = profile?.organization_id;
    const tplSlug = resend_invite ? "tenant_welcome" : "password_reset";
    const tpl = orgId
      ? await getEmailTemplate(adminClient, orgId, tplSlug, {
          client_name: displayName,
          user_email: userEmail,
          temp_password: tempPassword,
          dashboard_url: loginUrl,
        })
      : null;

    const isInvite = !!resend_invite;
    const emailHtml = tpl?.html ?? `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
        <h2 style="color:#7c3aed">${isInvite ? "Bem-vindo ao C8 Control!" : "Nova senha temporária"}</h2>
        <p>Olá! Acesse o dashboard de <strong>${displayName}</strong>.</p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:20px 0">
          <p style="margin:6px 0"><strong>URL:</strong> <a href="${loginUrl}" style="color:#7c3aed">${loginUrl}</a></p>
          <p style="margin:6px 0"><strong>E-mail:</strong> ${userEmail}</p>
          <p style="margin:12px 0 6px 0"><strong>Senha temporária (válida por 72h):</strong></p>
          <div style="background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center">
            <span style="font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px">${tempPassword}</span>
          </div>
        </div>
        <p style="color:#dc2626;font-size:13px;font-weight:500">⚠️ Ao fazer login, você será solicitado a criar uma senha permanente.</p>
        <div style="margin:24px 0;text-align:center">
          <a href="${loginUrl}" style="background:#7c3aed;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Acessar o Dashboard</a>
        </div>
      </div>`;

    const emailSubject = tpl?.subject ?? (isInvite
      ? `Seu acesso ao ${displayName} está pronto!`
      : `Nova senha temporária — ${displayName}`);

    const emailRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromEmail, to: [userEmail], subject: emailSubject, html: emailHtml }),
    });

    if (!emailRes.ok) {
      const errBody = await emailRes.text();
      return json({
        success: true,
        temp_password: tempPassword,
        warning: `Senha atualizada mas e-mail não enviado (Resend: ${errBody}).`,
      });
    }

    return json({
      success: true,
      message: isInvite
        ? `Convite reenviado para ${userEmail}`
        : `Nova senha temporária enviada para ${userEmail}`,
    });

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack : undefined;
    console.error("[c8-reset-password] ERRO:", msg, stack);
    return json({ error: `Erro interno: ${msg}` }, 500);
  }
});
