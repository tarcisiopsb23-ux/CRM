/**
 * Edge Function: c8-support-user
 * Projeto: Maestr.ia
 *
 * Gerencia o usuário de suporte da agência no Banco A.
 * Opera exclusivamente no Banco A — sem referências a client_supabase_url.
 *
 * Email de suporte: {10 primeiros chars do client_id sem hífens}@agenciac8.com.br
 * Email interno em auth.users: <support_email>::support@c8.internal
 *
 * Actions: provision, reset_all, remove, check
 *
 * Secrets (injetados automaticamente):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   C8_SUPPORT_EMAIL_DOMAIN (opcional, default: agenciac8.com.br)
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

function generatePassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => chars[b % chars.length]).join("");
}

/** Generates deterministic support email from client_id */
function supportEmailFor(clientId: string): string {
  const domain = Deno.env.get("C8_SUPPORT_EMAIL_DOMAIN") ?? "agenciac8.com.br";
  const prefix = clientId.replace(/-/g, "").substring(0, 10);
  return `${prefix}@${domain}`;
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

    const orgId = profile.organization_id as string;

    const body = await req.json() as {
      action: "provision" | "reset_all" | "remove" | "check";
      client_id?: string;
      client_name?: string;
      local_only?: boolean;
    };
    const { action, client_id, client_name } = body;

    // ── Helper: provision support for a single tenant ─────────────────────────
    async function provisionSupport(tenantId: string, tenantName: string) {
      const password = generatePassword();
      const supportEmail = supportEmailFor(tenantId);
      const internalEmail = `${supportEmail}::support@c8.internal`;

      // Check existing record in c8_support_passwords
      const { data: existing } = await adminClient
        .from("c8_support_passwords")
        .select("support_email, c8_user_id")
        .eq("organization_id", orgId)
        .eq("client_id", tenantId)
        .maybeSingle();

      let c8UserId: string;

      if (existing?.c8_user_id) {
        // Update password for existing auth user
        const { error: updateErr } = await adminClient.auth.admin.updateUserById(existing.c8_user_id, {
          password,
          ban_duration: "none",
          user_metadata: {
            full_name: `Suporte — ${tenantName}`,
            is_support: true,
            role: "owner",
          },
        });
        if (updateErr) {
          console.warn("[c8-support-user] updateUserById error:", updateErr.message, "— will create new");
          // User might have been deleted; create fresh
          const { data: newU, error: createErr } = await adminClient.auth.admin.createUser({
            email: internalEmail,
            password,
            email_confirm: true,
            user_metadata: { full_name: `Suporte — ${tenantName}`, client_id: tenantId, role: "owner", is_support: true },
          });
          if (createErr || !newU?.user) throw new Error(`Erro ao criar suporte: ${createErr?.message}`);
          c8UserId = newU.user.id;
        } else {
          c8UserId = existing.c8_user_id;
        }
      } else {
        // Check by internal email first
        const { data: usersPage } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
        const found = usersPage?.users?.find(
          (u: { email?: string }) => u.email?.toLowerCase() === internalEmail.toLowerCase()
        );

        if (found) {
          await adminClient.auth.admin.updateUserById(found.id, {
            password,
            ban_duration: "none",
            user_metadata: { full_name: `Suporte — ${tenantName}`, is_support: true, role: "owner" },
          });
          c8UserId = found.id;
        } else {
          // Create new support user
          const { data: newUser, error: createErr } = await adminClient.auth.admin.createUser({
            email: internalEmail,
            password,
            email_confirm: true,
            user_metadata: {
              full_name: `Suporte — ${tenantName}`,
              client_id: tenantId,
              role: "owner",
              is_support: true,
            },
          });
          if (createErr || !newUser?.user)
            throw new Error(`Erro ao criar suporte: ${createErr?.message}`);
          c8UserId = newUser.user.id;
        }
      }

      // Ensure dashboard_users entry for support
      const loginKey = `${supportEmail}::support`;
      const { data: duRecord } = await adminClient
        .from("dashboard_users")
        .select("id")
        .eq("client_id", tenantId)
        .eq("is_support", true)
        .maybeSingle();

      if (duRecord) {
        await adminClient
          .from("dashboard_users")
          .update({ auth_user_id: c8UserId, active: true })
          .eq("id", duRecord.id);
      } else {
        await adminClient.from("dashboard_users").insert({
          client_id: tenantId,
          login_key: loginKey,
          real_email: supportEmail,
          auth_user_id: c8UserId,
          role: "owner",
          active: true,
          is_support: true,
          invite_pending: false,
        }).catch((e: unknown) => console.warn("[c8-support-user] dashboard_users insert:", e));
      }

      // Save/update record in c8_support_passwords
      const { error: saveErr } = await adminClient
        .from("c8_support_passwords")
        .upsert(
          { organization_id: orgId, client_id: tenantId, support_email: supportEmail, password, c8_user_id: c8UserId },
          { onConflict: "organization_id,client_id" }
        );
      if (saveErr) throw new Error(`Erro ao salvar senha: ${saveErr.message}`);

      return { client_id: tenantId, support_email: supportEmail, password, c8_user_id: c8UserId };
    }

    // ── action: provision ─────────────────────────────────────────────────────
    if (action === "provision") {
      if (!client_id) return json({ error: "client_id obrigatório" }, 400);
      const name = client_name ?? client_id;
      const result = await provisionSupport(client_id, name);
      return json({ success: true, ...result });
    }

    // ── action: reset_all ─────────────────────────────────────────────────────
    if (action === "reset_all") {
      const { data: plans } = await adminClient
        .from("crm_client_plans")
        .select("client_id, clients(name, company)")
        .eq("organization_id", orgId)
        .neq("subscription_status", "cancelado");

      const results = [];
      for (const p of plans ?? []) {
        const cd = p.clients as unknown as { name: string; company: string | null } | null;
        const name = cd?.company || cd?.name || p.client_id;
        try {
          const r = await provisionSupport(p.client_id, name);
          results.push({ ...r, client_name: name, success: true });
        } catch (e) {
          results.push({ client_id: p.client_id, client_name: name, success: false, error: String(e) });
        }
      }
      return json({ success: true, results });
    }

    // ── action: remove ────────────────────────────────────────────────────────
    if (action === "remove") {
      if (!client_id) return json({ error: "client_id obrigatório" }, 400);

      const { data: supportRecord, error: fetchErr } = await adminClient
        .from("c8_support_passwords")
        .select("support_email, c8_user_id")
        .eq("organization_id", orgId)
        .eq("client_id", client_id)
        .maybeSingle();

      if (fetchErr) return json({ error: fetchErr.message }, 500);
      if (!supportRecord)
        return json({ success: true, message: "Nenhum usuário de suporte cadastrado para este cliente." });

      const { c8_user_id } = supportRecord;

      // Delete from dashboard_users
      await adminClient
        .from("dashboard_users")
        .delete()
        .eq("client_id", client_id)
        .eq("is_support", true);

      // Delete from auth.users (Banco A) unless local_only
      if (!body.local_only && c8_user_id) {
        const { error: delErr } = await adminClient.auth.admin.deleteUser(c8_user_id);
        if (delErr) {
          console.warn("[c8-support-user] deleteUser error:", delErr.message);
        }
      }

      // Remove record from c8_support_passwords
      const { error: removeErr } = await adminClient
        .from("c8_support_passwords")
        .delete()
        .eq("organization_id", orgId)
        .eq("client_id", client_id);

      if (removeErr) return json({ error: `Erro ao remover registro: ${removeErr.message}` }, 500);

      return json({
        success: true,
        local_only: body.local_only ?? false,
        message: body.local_only
          ? "Registro de suporte removido localmente."
          : `Usuário de suporte removido com sucesso.`,
      });
    }

    // ── action: check ─────────────────────────────────────────────────────────
    if (action === "check") {
      if (!client_id) return json({ error: "client_id obrigatório" }, 400);

      const { data: supportRecord } = await adminClient
        .from("c8_support_passwords")
        .select("support_email, c8_user_id, updated_at")
        .eq("organization_id", orgId)
        .eq("client_id", client_id)
        .maybeSingle();

      if (!supportRecord)
        return json({ success: true, exists: false, reason: "Nenhum registro em c8_support_passwords" });

      const { support_email, c8_user_id } = supportRecord;

      if (c8_user_id) {
        const { data: userById, error: byIdErr } = await adminClient.auth.admin.getUserById(c8_user_id);
        if (!byIdErr && userById?.user) {
          return json({
            success: true,
            exists: true,
            support_email,
            c8_user_id,
            last_sign_in: userById.user.last_sign_in_at ?? null,
            confirmed: !!userById.user.email_confirmed_at,
            updated_at: supportRecord.updated_at,
          });
        }
      }

      return json({
        success: true,
        exists: false,
        support_email,
        reason: "Usuário não encontrado no Banco A",
      });
    }

    return json({ error: "action inválida" }, 400);

  } catch (err) {
    console.error("[c8-support-user]", err);
    return json({ error: `Erro interno: ${String(err)}` }, 500);
  }
});
