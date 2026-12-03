import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export interface EmailTemplate {
  id: string;
  organization_id: string;
  slug: string;
  name: string;
  description: string | null;
  subject: string;
  html_body: string;
  design_json: Record<string, unknown> | null; // design do Unlayer para reedição visual
  variables: string[];
  is_default: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// Templates padrão embutidos no frontend — usados quando não há template no banco
// e como base para seed ao criar o primeiro template de cada tipo.
// design_json: estrutura do Unlayer para reedição visual
// html_body: HTML de fallback quando não há design_json (edge functions sem Unlayer)
export const DEFAULT_TEMPLATES: Omit<EmailTemplate, "id" | "organization_id" | "created_at" | "updated_at">[] = [
  {
    slug: "user_invite",
    name: "Convite de Usuário",
    description: "Enviado ao convidar um novo usuário para o dashboard do cliente.",
    subject: "Seu acesso ao {{client_name}} está pronto!",
    variables: ["client_name", "user_name", "user_email", "temp_password", "dashboard_url"],
    is_default: true,
    is_active: true,
    design_json: {
      body: {
        id: "user_invite",
        rows: [
          {
            id: "row_header", cells: [1],
            columns: [{
              id: "col_header",
              contents: [{
                id: "logo_text", type: "text",
                values: {
                  text: "<h2 style=\"color:#7c3aed;margin:0\">Seu acesso ao {{client_name}} está pronto!</h2>",
                  containerPadding: "20px 30px 10px",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_body", cells: [1],
            columns: [{
              id: "col_body",
              contents: [
                {
                  id: "greeting", type: "text",
                  values: {
                    text: "<p>Olá, <strong>{{user_name}}</strong>!</p><p>Você foi convidado para acessar o dashboard de <strong>{{client_name}}</strong>.</p>",
                    containerPadding: "10px 30px",
                  },
                },
                {
                  id: "info_box", type: "text",
                  values: {
                    text: "<table width=\"100%\" style=\"background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px\"><tr><td><p style=\"margin:6px 0\"><strong>URL:</strong> <a href=\"{{dashboard_url}}\" style=\"color:#7c3aed\">{{dashboard_url}}</a></p><p style=\"margin:6px 0\"><strong>E-mail:</strong> {{user_email}}</p><p style=\"margin:12px 0 6px 0\"><strong>Senha temporária:</strong></p><div style=\"background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center\"><span style=\"font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px\">{{temp_password}}</span></div></td></tr></table>",
                    containerPadding: "10px 30px",
                  },
                },
                {
                  id: "warning", type: "text",
                  values: {
                    text: "<p style=\"color:#dc2626;font-size:13px;font-weight:500\">⚠️ Por segurança, altere sua senha no primeiro acesso.</p>",
                    containerPadding: "10px 30px",
                  },
                },
              ],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_button", cells: [1],
            columns: [{
              id: "col_button",
              contents: [{
                id: "cta_button", type: "button",
                values: {
                  text: "Acessar o Dashboard",
                  href: { name: "web", values: { href: "{{dashboard_url}}", target: "_blank" } },
                  containerPadding: "20px 30px 30px",
                  buttonColors: { color: "#ffffff", backgroundColor: "#7c3aed", hoverColor: "#ffffff", hoverBackgroundColor: "#6d28d9" },
                  size: { autoWidth: false, width: "220px" },
                  textAlign: "center",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff", textAlign: "center" },
          },
        ],
        values: { backgroundColor: "#f4f4f4", fontFamily: { label: "Arial", value: "arial,helvetica,sans-serif" }, contentWidth: "600px" },
      },
    },
    html_body: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
  <h2 style="color:#7c3aed">Seu acesso ao {{client_name}} está pronto!</h2>
  <p>Olá, <strong>{{user_name}}</strong>!</p>
  <p>Você foi convidado para acessar o dashboard de <strong>{{client_name}}</strong>.</p>
  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:20px 0">
    <p style="margin:6px 0"><strong>URL:</strong> <a href="{{dashboard_url}}" style="color:#7c3aed">{{dashboard_url}}</a></p>
    <p style="margin:6px 0"><strong>E-mail:</strong> {{user_email}}</p>
    <p style="margin:12px 0 6px 0"><strong>Senha temporária:</strong></p>
    <div style="background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center">
      <span style="font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px">{{temp_password}}</span>
    </div>
  </div>
  <p style="color:#dc2626;font-size:13px;font-weight:500">⚠️ Por segurança, altere sua senha no primeiro acesso.</p>
  <div style="margin:24px 0;text-align:center">
    <a href="{{dashboard_url}}" style="background:#7c3aed;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Acessar o Dashboard</a>
  </div>
</div>`,
  },
  {
    slug: "password_reset",
    name: "Reset de Senha",
    description: "Enviado ao resetar a senha de um usuário existente.",
    subject: "Nova senha temporária — {{client_name}}",
    variables: ["client_name", "user_email", "temp_password", "dashboard_url"],
    is_default: true,
    is_active: true,
    design_json: {
      body: {
        id: "password_reset",
        rows: [
          {
            id: "row_header", cells: [1],
            columns: [{
              id: "col_header",
              contents: [{
                id: "title", type: "text",
                values: {
                  text: "<h2 style=\"color:#7c3aed;margin:0\">Nova senha temporária</h2>",
                  containerPadding: "20px 30px 10px",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_body", cells: [1],
            columns: [{
              id: "col_body",
              contents: [
                {
                  id: "body_text", type: "text",
                  values: {
                    text: "<p>Olá! Uma nova senha temporária foi gerada para o acesso ao dashboard de <strong>{{client_name}}</strong>.</p>",
                    containerPadding: "10px 30px",
                  },
                },
                {
                  id: "info_box", type: "text",
                  values: {
                    text: "<table width=\"100%\" style=\"background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px\"><tr><td><p style=\"margin:6px 0\"><strong>URL:</strong> <a href=\"{{dashboard_url}}\" style=\"color:#7c3aed\">{{dashboard_url}}</a></p><p style=\"margin:6px 0\"><strong>E-mail:</strong> {{user_email}}</p><p style=\"margin:12px 0 6px 0\"><strong>Senha temporária:</strong></p><div style=\"background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center\"><span style=\"font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px\">{{temp_password}}</span></div></td></tr></table>",
                    containerPadding: "10px 30px",
                  },
                },
                {
                  id: "warning", type: "text",
                  values: {
                    text: "<p style=\"color:#dc2626;font-size:13px;font-weight:500\">⚠️ Ao fazer login, você será solicitado a criar uma nova senha permanente.</p>",
                    containerPadding: "10px 30px",
                  },
                },
              ],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_button", cells: [1],
            columns: [{
              id: "col_button",
              contents: [{
                id: "cta", type: "button",
                values: {
                  text: "Acessar o Dashboard",
                  href: { name: "web", values: { href: "{{dashboard_url}}", target: "_blank" } },
                  containerPadding: "20px 30px 30px",
                  buttonColors: { color: "#ffffff", backgroundColor: "#7c3aed", hoverColor: "#ffffff", hoverBackgroundColor: "#6d28d9" },
                  size: { autoWidth: false, width: "220px" },
                  textAlign: "center",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff", textAlign: "center" },
          },
        ],
        values: { backgroundColor: "#f4f4f4", fontFamily: { label: "Arial", value: "arial,helvetica,sans-serif" }, contentWidth: "600px" },
      },
    },
    html_body: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
  <h2 style="color:#7c3aed">Nova senha temporária</h2>
  <p>Olá! Uma nova senha temporária foi gerada para o acesso ao dashboard de <strong>{{client_name}}</strong>.</p>
  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:20px 0">
    <p style="margin:6px 0"><strong>URL:</strong> <a href="{{dashboard_url}}" style="color:#7c3aed">{{dashboard_url}}</a></p>
    <p style="margin:6px 0"><strong>E-mail:</strong> {{user_email}}</p>
    <p style="margin:12px 0 6px 0"><strong>Senha temporária:</strong></p>
    <div style="background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center">
      <span style="font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px">{{temp_password}}</span>
    </div>
  </div>
  <p style="color:#dc2626;font-size:13px;font-weight:500">⚠️ Ao fazer login, você será solicitado a criar uma nova senha permanente.</p>
  <div style="margin:24px 0;text-align:center">
    <a href="{{dashboard_url}}" style="background:#7c3aed;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Acessar o Dashboard</a>
  </div>
</div>`,
  },
  {
    slug: "password_recovery",
    name: "Recuperação de Senha — C8 Control",
    description: "Enviado quando o usuário solicita a redefinição de senha pelo link 'Esqueceu sua senha'.",
    subject: "Redefinição de senha — C8 Control",
    variables: ["client_name", "user_email", "recovery_link", "dashboard_url"],
    is_default: true,
    is_active: true,
    design_json: {
      body: {
        id: "password_recovery",
        rows: [
          {
            id: "row_header", cells: [1],
            columns: [{
              id: "col_header",
              contents: [{
                id: "title_text", type: "text",
                values: {
                  text: "<h2 style=\"color:#2D8CC7;margin:0\">Redefinição de senha — C8 Control</h2>",
                  containerPadding: "20px 30px 10px",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_body", cells: [1],
            columns: [{
              id: "col_body",
              contents: [
                {
                  id: "greeting", type: "text",
                  values: {
                    text: "<p>Olá, <strong>{{client_name}}</strong>!</p><p>Recebemos uma solicitação para redefinir a senha da sua conta <strong>{{user_email}}</strong>.</p>",
                    containerPadding: "10px 30px",
                  },
                },
                {
                  id: "expiry_note", type: "text",
                  values: {
                    text: "<p style=\"background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;color:#475569;font-size:13px;\">⏱️ Este link é válido por <strong>1 hora</strong>. Após esse prazo, solicite um novo link.</p>",
                    containerPadding: "10px 30px",
                  },
                },
              ],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_button", cells: [1],
            columns: [{
              id: "col_button",
              contents: [{
                id: "cta_button", type: "button",
                values: {
                  text: "Redefinir minha senha",
                  href: { name: "web", values: { href: "{{recovery_link}}", target: "_blank" } },
                  containerPadding: "20px 30px 30px",
                  buttonColors: { color: "#ffffff", backgroundColor: "#2D8CC7", hoverColor: "#ffffff", hoverBackgroundColor: "#1e6fa0" },
                  size: { autoWidth: false, width: "220px" },
                  textAlign: "center",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff", textAlign: "center" },
          },
          {
            id: "row_footer", cells: [1],
            columns: [{
              id: "col_footer",
              contents: [{
                id: "footer_text", type: "text",
                values: {
                  text: "<p style=\"color:#94a3b8;font-size:12px;\">Se você não solicitou a redefinição de senha, ignore este e-mail. Sua senha permanece a mesma.</p><p style=\"color:#94a3b8;font-size:12px;\">Acesse o dashboard: <a href=\"{{dashboard_url}}\" style=\"color:#2D8CC7;\">{{dashboard_url}}</a></p>",
                  containerPadding: "10px 30px 20px",
                },
              }],
            }],
            values: { backgroundColor: "#f8fafc" },
          },
        ],
        values: { backgroundColor: "#f4f4f4", fontFamily: { label: "Arial", value: "arial,helvetica,sans-serif" }, contentWidth: "600px" },
      },
    },
    html_body: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
  <h2 style="color:#2D8CC7">Redefinição de senha — C8 Control</h2>
  <p>Olá, <strong>{{client_name}}</strong>!</p>
  <p>Recebemos uma solicitação para redefinir a senha da sua conta <strong>{{user_email}}</strong>.</p>
  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;color:#475569;font-size:13px;margin:16px 0">
    ⏱️ Este link é válido por <strong>1 hora</strong>.
  </div>
  <div style="margin:24px 0;text-align:center">
    <a href="{{recovery_link}}" style="background:#2D8CC7;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Redefinir minha senha</a>
  </div>
  <p style="color:#94a3b8;font-size:12px">Se você não solicitou a redefinição, ignore este e-mail.</p>
  <p style="color:#94a3b8;font-size:12px">Acesse o dashboard: <a href="{{dashboard_url}}" style="color:#2D8CC7">{{dashboard_url}}</a></p>
</div>`,
  },
  {
    slug: "tenant_welcome",
    name: "Boas-vindas ao C8 Control",
    description: "Enviado ao provisionar um novo cliente no C8 Control.",
    subject: "Bem-vindo ao C8 Control — {{client_name}}",
    variables: ["client_name", "admin_email", "temp_password", "plan_name", "max_users", "dashboard_url"],
    is_default: true,
    is_active: true,
    design_json: {
      body: {
        id: "tenant_welcome",
        rows: [
          {
            id: "row_header", cells: [1],
            columns: [{
              id: "col_header",
              contents: [{
                id: "title", type: "text",
                values: {
                  text: "<h2 style=\"color:#7c3aed;margin:0\">Bem-vindo ao C8 Control!</h2>",
                  containerPadding: "20px 30px 10px",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_body", cells: [1],
            columns: [{
              id: "col_body",
              contents: [
                {
                  id: "greeting", type: "text",
                  values: {
                    text: "<p>Olá, <strong>{{client_name}}</strong>!</p><p>Sua conta no <strong>C8 Control</strong> foi criada com sucesso.</p>",
                    containerPadding: "10px 30px",
                  },
                },
                {
                  id: "info_box", type: "text",
                  values: {
                    text: "<table width=\"100%\" style=\"background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px\"><tr><td><p style=\"margin:6px 0\"><strong>URL:</strong> <a href=\"{{dashboard_url}}\" style=\"color:#7c3aed\">{{dashboard_url}}</a></p><p style=\"margin:6px 0\"><strong>E-mail:</strong> {{admin_email}}</p><p style=\"margin:12px 0 6px 0\"><strong>Senha temporária:</strong></p><div style=\"background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center\"><span style=\"font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px\">{{temp_password}}</span></div><p style=\"margin:8px 0 0;font-size:12px;color:#64748b\">Plano: {{plan_name}} · {{max_users}} usuário(s)</p></td></tr></table>",
                    containerPadding: "10px 30px",
                  },
                },
                {
                  id: "warning", type: "text",
                  values: {
                    text: "<p style=\"color:#dc2626;font-size:13px;font-weight:500\">⚠️ Ao fazer login, você será solicitado a criar uma senha permanente.</p>",
                    containerPadding: "10px 30px",
                  },
                },
              ],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_button", cells: [1],
            columns: [{
              id: "col_button",
              contents: [{
                id: "cta", type: "button",
                values: {
                  text: "Acessar o C8 Control",
                  href: { name: "web", values: { href: "{{dashboard_url}}", target: "_blank" } },
                  containerPadding: "20px 30px 30px",
                  buttonColors: { color: "#ffffff", backgroundColor: "#7c3aed", hoverColor: "#ffffff", hoverBackgroundColor: "#6d28d9" },
                  size: { autoWidth: false, width: "220px" },
                  textAlign: "center",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff", textAlign: "center" },
          },
        ],
        values: { backgroundColor: "#f4f4f4", fontFamily: { label: "Arial", value: "arial,helvetica,sans-serif" }, contentWidth: "600px" },
      },
    },
    html_body: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
  <h2 style="color:#7c3aed">Bem-vindo ao C8 Control!</h2>
  <p>Olá, <strong>{{client_name}}</strong>!</p>
  <p>Sua conta no <strong>C8 Control</strong> foi criada com sucesso.</p>
  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:20px 0">
    <p style="margin:6px 0"><strong>URL:</strong> <a href="{{dashboard_url}}" style="color:#7c3aed">{{dashboard_url}}</a></p>
    <p style="margin:6px 0"><strong>E-mail:</strong> {{admin_email}}</p>
    <p style="margin:12px 0 6px 0"><strong>Senha temporária:</strong></p>
    <div style="background:#ede9fe;border:1px solid #c4b5fd;border-radius:6px;padding:12px;text-align:center">
      <span style="font-family:monospace;font-size:22px;font-weight:bold;color:#5b21b6;letter-spacing:2px">{{temp_password}}</span>
    </div>
    <p style="margin:8px 0 0;font-size:12px;color:#64748b">Plano: {{plan_name}} · {{max_users}} usuário(s)</p>
  </div>
  <p style="color:#dc2626;font-size:13px;font-weight:500">⚠️ Ao fazer login, você será solicitado a criar uma senha permanente.</p>
  <div style="margin:24px 0;text-align:center">
    <a href="{{dashboard_url}}" style="background:#7c3aed;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Acessar o C8 Control</a>
  </div>
</div>`,
  },

  {
    slug: "password_recovery",
    name: "Recuperação de Senha — C8 Control",
    description: "Enviado quando o usuário solicita a redefinição de senha pelo link 'Esqueceu sua senha'.",
    subject: "Redefinição de senha — C8 Control",
    variables: ["client_name", "user_email", "recovery_link", "dashboard_url"],
    is_default: true,
    is_active: true,
    design_json: {
      body: {
        id: "password_recovery",
        rows: [
          {
            id: "row_header", cells: [1],
            columns: [{
              id: "col_header",
              contents: [{
                id: "title_text", type: "text",
                values: {
                  text: "<h2 style=\"color:#2D8CC7;margin:0\">Redefinição de senha — C8 Control</h2>",
                  containerPadding: "20px 30px 10px",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_body", cells: [1],
            columns: [{
              id: "col_body",
              contents: [
                {
                  id: "greeting", type: "text",
                  values: {
                    text: "<p>Olá, <strong>{{client_name}}</strong>!</p><p>Recebemos uma solicitação para redefinir a senha da sua conta <strong>{{user_email}}</strong>.</p>",
                    containerPadding: "10px 30px",
                  },
                },
                {
                  id: "expiry_note", type: "text",
                  values: {
                    text: "<p style=\"background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;color:#475569;font-size:13px;\">⏱️ Este link é válido por <strong>1 hora</strong>. Após esse prazo, solicite um novo link.</p>",
                    containerPadding: "10px 30px",
                  },
                },
              ],
            }],
            values: { backgroundColor: "#ffffff" },
          },
          {
            id: "row_button", cells: [1],
            columns: [{
              id: "col_button",
              contents: [{
                id: "cta_button", type: "button",
                values: {
                  text: "Redefinir minha senha",
                  href: { name: "web", values: { href: "{{recovery_link}}", target: "_blank" } },
                  containerPadding: "20px 30px 30px",
                  buttonColors: { color: "#ffffff", backgroundColor: "#2D8CC7", hoverColor: "#ffffff", hoverBackgroundColor: "#1e6fa0" },
                  size: { autoWidth: false, width: "220px" },
                  textAlign: "center",
                },
              }],
            }],
            values: { backgroundColor: "#ffffff", textAlign: "center" },
          },
          {
            id: "row_footer", cells: [1],
            columns: [{
              id: "col_footer",
              contents: [{
                id: "footer_text", type: "text",
                values: {
                  text: "<p style=\"color:#94a3b8;font-size:12px;\">Se você não solicitou a redefinição de senha, ignore este e-mail. Sua senha permanece a mesma.</p><p style=\"color:#94a3b8;font-size:12px;\">Acesse o dashboard: <a href=\"{{dashboard_url}}\" style=\"color:#2D8CC7;\">{{dashboard_url}}</a></p>",
                  containerPadding: "10px 30px 20px",
                },
              }],
            }],
            values: { backgroundColor: "#f8fafc" },
          },
        ],
        values: { backgroundColor: "#f4f4f4", fontFamily: { label: "Arial", value: "arial,helvetica,sans-serif" }, contentWidth: "600px" },
      },
    },
    html_body: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">
  <h2 style="color:#2D8CC7">Redefinição de senha — C8 Control</h2>
  <p>Olá, <strong>{{client_name}}</strong>!</p>
  <p>Recebemos uma solicitação para redefinir a senha da sua conta <strong>{{user_email}}</strong>.</p>
  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;color:#475569;font-size:13px;margin:16px 0">
    ⏱️ Este link é válido por <strong>1 hora</strong>.
  </div>
  <div style="margin:24px 0;text-align:center">
    <a href="{{recovery_link}}" style="background:#2D8CC7;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Redefinir minha senha</a>
  </div>
  <p style="color:#94a3b8;font-size:12px">Se você não solicitou a redefinição, ignore este e-mail.</p>
  <p style="color:#94a3b8;font-size:12px">Acesse o dashboard: <a href="{{dashboard_url}}" style="color:#2D8CC7">{{dashboard_url}}</a></p>
</div>`,
  },

  {
    slug:       "partner_invite",
    name:       "Convite ao Portal Parceiro",
    description: "Enviado ao convidar um parceiro/terceirizado para o Portal Parceiro.",
    is_default: true,
    is_active:  true,
    subject:    "Convite para o Portal Parceiro — {{org_name}}",
    variables: [
      "partner_name",
      "partner_email",
      "partner_slug",
      "temp_password",
      "login_url",
      "token_url",
      "org_name",
      "expires_hours",
    ],
    design_json: null,
    html_body: `<div style="font-family:Inter,sans-serif;max-width:560px;margin:0 auto;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.08)">
  <div style="background:#7c3aed;padding:32px 40px;text-align:center">
    <span style="color:#fff;font-size:22px;font-weight:900;letter-spacing:-0.5px">C8 Parceiro</span>
    <p style="color:#ede9fe;font-size:13px;margin:4px 0 0">Portal de Colaboradores · {{org_name}}</p>
  </div>
  <div style="background:#fff;padding:32px 40px">
    <h2 style="margin:0 0 8px;color:#1e293b;font-size:20px">Olá, {{partner_name}}!</h2>
    <p style="color:#64748b;font-size:15px;line-height:1.6;margin:0 0 24px">
      Você foi convidado para colaborar na plataforma <strong>C8 Parceiro</strong>.
    </p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:24px;margin:0 0 20px">
      <p style="margin:0 0 12px;font-size:12px;font-weight:600;color:#475569;text-transform:uppercase;letter-spacing:.5px">Suas credenciais</p>
      <p style="margin:4px 0;font-size:14px;color:#334155"><strong>E-mail:</strong> {{partner_email}}</p>
      <p style="margin:4px 0;font-size:14px;color:#334155"><strong>URL:</strong> <a href="{{login_url}}" style="color:#7c3aed">{{login_url}}</a></p>
      <div style="background:#ede9fe;border:1px solid #c4b5fd;border-radius:8px;padding:16px;margin:16px 0 0;text-align:center">
        <p style="margin:0 0 6px;font-size:12px;color:#6d28d9;font-weight:600;text-transform:uppercase;letter-spacing:.5px">Senha provisória</p>
        <span style="font-family:monospace;font-size:24px;font-weight:900;color:#5b21b6;letter-spacing:3px">{{temp_password}}</span>
      </div>
    </div>
    <div style="background:#fef3c7;border:1px solid #fbbf24;border-radius:8px;padding:14px 16px;margin:0 0 24px">
      <p style="margin:0;font-size:13px;color:#92400e">⏰ <strong>Este convite expira em {{expires_hours}} horas.</strong></p>
    </div>
    <div style="text-align:center;margin:0 0 20px">
      <a href="{{token_url}}" style="display:inline-block;background:#7c3aed;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:14px 36px;border-radius:10px">
        Acessar o Portal Parceiro →
      </a>
    </div>
    <p style="font-size:13px;color:#64748b;background:#f8fafc;border-radius:8px;padding:14px 16px;margin:0">
      🔐 No primeiro login você deverá criar uma senha permanente. A senha acima não poderá ser reutilizada.
    </p>
  </div>
  <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:20px 40px;text-align:center">
    <p style="margin:0;font-size:12px;color:#94a3b8">E-mail automático · C8 Control · {{org_name}}</p>
  </div>
</div>`,
  },
];

export function useEmailTemplates(organizationId: string | undefined) {
  const qc = useQueryClient();

  const query = useQuery<EmailTemplate[]>({
    queryKey: ["email_templates", organizationId],
    queryFn: async () => {
      if (!organizationId) return [];
      const { data, error } = await supabase
        .from("email_templates")
        .select("*")
        .eq("organization_id", organizationId)
        .order("slug")
        .order("is_default", { ascending: false });
      if (error) throw error;
      return (data ?? []) as EmailTemplate[];
    },
    enabled: !!organizationId,
    staleTime: 30_000,
  });

  const save = useMutation({
    mutationFn: async (template: Partial<EmailTemplate> & { slug: string; subject: string; html_body: string; name: string; design_json?: Record<string, unknown> | null }) => {
      if (!organizationId) throw new Error("Organização não identificada.");
      if (template.id) {
        const { error } = await supabase
          .from("email_templates")
          .update({
            subject:     template.subject,
            html_body:   template.html_body,
            design_json: template.design_json ?? null,
            name:        template.name,
            description: template.description,
            is_active:   template.is_active,
          })
          .eq("id", template.id)
          .eq("organization_id", organizationId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("email_templates")
          .insert({
            organization_id: organizationId,
            slug:        template.slug,
            name:        template.name,
            description: template.description ?? null,
            subject:     template.subject,
            html_body:   template.html_body,
            design_json: template.design_json ?? null,
            variables:   template.variables ?? [],
            is_default:  false,
            is_active:   true,
          });
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_templates", organizationId] }),
  });

  // "Excluir" = remove o template customizado (is_default = false)
  // Templates padrão não podem ser deletados, apenas desativados
  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (!organizationId) throw new Error("Organização não identificada.");
      // Verifica se é padrão — padrão não pode ser deletado
      const tpl = query.data?.find(t => t.id === id);
      if (tpl?.is_default) {
        // Desativa em vez de deletar
        const { error } = await supabase
          .from("email_templates")
          .update({ is_active: false })
          .eq("id", id)
          .eq("organization_id", organizationId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("email_templates")
          .delete()
          .eq("id", id)
          .eq("organization_id", organizationId)
          .eq("is_default", false);
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_templates", organizationId] }),
  });

  const restore = useMutation({
    mutationFn: async (id: string) => {
      if (!organizationId) throw new Error("Organização não identificada.");
      const { error } = await supabase
        .from("email_templates")
        .update({ is_active: true })
        .eq("id", id)
        .eq("organization_id", organizationId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_templates", organizationId] }),
  });

  // Seed: insere os templates padrão para essa organização se não existirem
  const seedDefaults = useMutation({
    mutationFn: async () => {
      if (!organizationId) throw new Error("Organização não identificada.");
      // Usa upsert com ignoreDuplicates para ser idempotente
      const { error } = await supabase.from("email_templates").upsert(
        DEFAULT_TEMPLATES.map(t => ({ ...t, organization_id: organizationId })),
        { onConflict: "organization_id,slug,is_default", ignoreDuplicates: true }
      );
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_templates", organizationId] }),
  });

  return { ...query, save, remove, restore, seedDefaults };
}
