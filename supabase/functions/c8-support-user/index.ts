/**
 * Edge Function: c8-support-user  (Banco A — multi-tenant v2)
 *
 * Gerencia o usuário de suporte da agência para cada cliente do C8 Control.
 * Opera 100% no Banco A — sem Banco B.
 *
 * Email de suporte: <10chars-client-id>.<fnv8>@c8.internal
 * (mesmo esquema FNV-1a do crm-manage-user para garantir unicidade)
 *
 * Actions: provision | remove | check | reset_all
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

/** FNV-1a 32-bit — mesmo algoritmo do crm-manage-user */
function fnv8(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h  = (h * 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function supportInternalEmail(clientId: string): string {
  const prefix = clientId.replace(/-/g, "").substring(0, 10);
  const hash   = fnv8(`support::${clientId}`);
  return `${prefix}.${hash}@c8.internal`;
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Não autorizado" }, 401);

    const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
    const SVC_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const admin = createClient(SUPA_URL, SVC_KEY, { auth: { persistSession: false } });

    // Verificar chamador
    const jwt = authHeader.replace("Bearer ", "").trim();
    const { data: { user: caller }, error: jwtErr } = await admin.auth.getUser(jwt);
    if (jwtErr || !caller) return json({ error: "Sessão inválida" }, 401);

    const { data: profile } = await admin
      .from("profiles").select("role, organization_id").eq("id", caller.id).single();
    if (!["owner", "admin"].includes(profile?.role ?? ""))
      return json({ error: "Apenas owner/admin" }, 403);

    const orgId = profile.organization_id as string;

    const body = await req.json() as {
      action: "provision" | "reset_all" | "remove" | "check";
      client_id?: string;
      client_name?: string;
    };
    const { action, client_id, client_name } = body;

    // ── provision ─────────────────────────────────────────────────────────────
    async function provisionSupport(tenantId: string, tenantName: string) {
      const intEmail = supportInternalEmail(tenantId);
      const password = generatePassword();
      const loginKey = `suporte::${tenantId}`;

      // Verificar se já existe em auth.users (via c8_support_passwords)
      const { data: existing } = await admin
        .from("c8_support_passwords")
        .select("c8_user_id, support_email")
        .eq("organization_id", orgId)
        .eq("client_id", tenantId)
        .maybeSingle();

      let c8UserId: string;

      if (existing?.c8_user_id) {
        // Já existe — apenas atualiza a senha
        const { error: updErr } = await admin.auth.admin.updateUserById(
          existing.c8_user_id as string,
          {
            password,
            user_metadata: {
              full_name:  `Suporte — ${tenantName}`,
              client_id:  tenantId,
              organization_id: orgId,
              login_key:  loginKey,
              is_support: true,
              role:       "owner",
            },
          }
        );
        if (updErr) {
          // auth_user pode ter sido deletado — recriar
          console.warn("[c8-support-user] updateUser falhou, recriando:", updErr.message);
          existing.c8_user_id = null;
        } else {
          c8UserId = existing.c8_user_id as string;
        }
      }

      if (!existing?.c8_user_id) {
        // Verificar se já existe pelo e-mail interno (evitar duplicata)
        const listRes = await fetch(`${SUPA_URL}/auth/v1/admin/users?page=1&per_page=1000`, {
          headers: { "apikey": SVC_KEY, "Authorization": `Bearer ${SVC_KEY}` },
        });
        const listBody = await listRes.json() as { users?: Array<{ id: string; email?: string }> };
        const found = listBody.users?.find(u => u.email?.toLowerCase() === intEmail.toLowerCase());

        if (found) {
          // Reutilizar e atualizar senha
          await fetch(`${SUPA_URL}/auth/v1/admin/users/${found.id}`, {
            method: "PUT",
            headers: {
              "Content-Type":  "application/json",
              "apikey":        SVC_KEY,
              "Authorization": `Bearer ${SVC_KEY}`,
            },
            body: JSON.stringify({ password }),
          });
          c8UserId = found.id;
        } else {
          // Criar novo
          const r = await fetch(`${SUPA_URL}/auth/v1/admin/users`, {
            method: "POST",
            headers: {
              "Content-Type":  "application/json",
              "apikey":        SVC_KEY,
              "Authorization": `Bearer ${SVC_KEY}`,
            },
            body: JSON.stringify({
              email:         intEmail,
              password,
              email_confirm: true,
              user_metadata: {
                full_name:       `Suporte — ${tenantName}`,
                client_id:       tenantId,
                organization_id: orgId,
                login_key:       loginKey,
                is_support:      true,
                role:            "owner",
              },
              app_metadata: { provider: "email", providers: ["email"] },
            }),
          });
          const rb = await r.json() as Record<string, unknown>;
          if (!r.ok) throw new Error(String(rb.msg ?? rb.message ?? rb.error ?? "Erro ao criar usuário de suporte"));
          c8UserId = (rb as { id: string }).id;
        }
      }

      // Registrar em dashboard_users
      const { data: duExisting } = await admin
        .from("dashboard_users")
        .select("id")
        .eq("login_key", loginKey)
        .maybeSingle();

      if (duExisting) {
        await admin.from("dashboard_users").update({
          active: true, auth_user_id: c8UserId!, updated_at: new Date().toISOString(),
        }).eq("id", (duExisting as { id: string }).id);
      } else {
        // Buscar slug do cliente
        const { data: cl } = await admin
          .from("clients").select("dashboard_slug").eq("id", tenantId).maybeSingle();
        const slug = (cl as { dashboard_slug?: string } | null)?.dashboard_slug ?? tenantId;

        await admin.from("dashboard_users").insert({
          client_id:       tenantId,
          organization_id: orgId,
          login_key:       loginKey,
          real_email:      intEmail,
          client_slug:     slug,
          auth_user_id:    c8UserId!,
          full_name:       `Suporte — ${tenantName}`,
          role:            "owner",
          active:          true,
          is_support:      true,
        }).then(({ error: e }) => {
          if (e) console.warn("[c8-support-user] dashboard_users insert:", e.message);
        });
      }

      // Salvar/atualizar em c8_support_passwords
      await admin.from("c8_support_passwords").upsert({
        organization_id: orgId,
        client_id:       tenantId,
        support_email:   intEmail,
        password,
        c8_user_id:      c8UserId!,
      }, { onConflict: "organization_id,client_id" });

      return { client_id: tenantId, support_email: intEmail, password, c8_user_id: c8UserId! };
    }

    // ── action: provision ─────────────────────────────────────────────────────
    if (action === "provision") {
      if (!client_id) return json({ error: "client_id obrigatório" }, 400);
      const result = await provisionSupport(client_id, client_name ?? client_id);
      return json({ success: true, ...result });
    }

    // ── action: reset_all ─────────────────────────────────────────────────────
    if (action === "reset_all") {
      const { data: plans } = await admin
        .from("crm_client_plans")
        .select("client_id, clients(name, company)")
        .eq("organization_id", orgId)
        .neq("subscription_status", "cancelado");

      const results = [];
      for (const p of (plans ?? [])) {
        const cd = (p as unknown as { clients?: { name: string; company: string | null } }).clients;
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

      const { data: rec } = await admin
        .from("c8_support_passwords")
        .select("c8_user_id, support_email")
        .eq("organization_id", orgId).eq("client_id", client_id).maybeSingle();

      if (!rec) return json({ success: true, message: "Nenhum usuário de suporte cadastrado" });

      // Desativar em dashboard_users
      await admin.from("dashboard_users")
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq("client_id", client_id).eq("is_support", true);

      // Deletar de auth.users
      if (rec.c8_user_id) {
        await admin.auth.admin.deleteUser(rec.c8_user_id as string);
      }

      // Remover registro
      await admin.from("c8_support_passwords")
        .delete().eq("organization_id", orgId).eq("client_id", client_id);

      return json({ success: true, message: `Suporte ${rec.support_email} removido.` });
    }

    // ── action: check ─────────────────────────────────────────────────────────
    if (action === "check") {
      if (!client_id) return json({ error: "client_id obrigatório" }, 400);

      const { data: rec } = await admin
        .from("c8_support_passwords")
        .select("support_email, c8_user_id, updated_at")
        .eq("organization_id", orgId).eq("client_id", client_id).maybeSingle();

      if (!rec) return json({ success: true, exists: false });

      // Verificar se auth_user ainda existe
      if (rec.c8_user_id) {
        const { data: au } = await admin.auth.admin.getUserById(rec.c8_user_id as string);
        return json({
          success: true, exists: !!au?.user,
          support_email: rec.support_email,
          c8_user_id:    rec.c8_user_id,
          updated_at:    rec.updated_at,
        });
      }

      return json({ success: true, exists: false, support_email: rec.support_email });
    }

    return json({ error: "action inválida" }, 400);

  } catch (err) {
    console.error("[c8-support-user]", err);
    return json({ error: `Erro interno: ${String(err)}` }, 500);
  }
});
