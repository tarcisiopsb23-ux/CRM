/**
 * C8LoginPage
 *
 * Tela de login genérica do domínio app.c8control.com.br.
 * Aceita e-mail + senha, resolve o slug via client-dashboard-auth,
 * e redireciona para o dashboard do cliente correto.
 *
 * Se o e-mail estiver vinculado a mais de um cliente, exibe uma tela
 * de seleção com nome e logo antes de concluir o login.
 */

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, EyeOff, Loader2, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Session } from "@supabase/supabase-js";
import type { ClientAuth, ModulesConfig } from "@/contexts/ClientAuthContext";
import type { DynamicUser } from "@/hooks/useDynamicAuth";

const EDGE_URL  = import.meta.env.VITE_SUPABASE_URL as string;
const ANON_KEY  = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

interface ClientOption {  slug: string;
  name: string;
  logo_url: string | null;
}

function checkRateLimit(key: string): boolean {
  const raw = sessionStorage.getItem(`rl_c8login_${key}`);
  if (!raw) return true;
  const { count, since } = JSON.parse(raw) as { count: number; since: number };
  if (Date.now() - since > 15 * 60 * 1000) return true;
  return count < 5;
}

function incrementRateLimit(key: string) {
  const raw = sessionStorage.getItem(`rl_c8login_${key}`);
  if (raw) {
    const d = JSON.parse(raw) as { count: number; since: number };
    if (Date.now() - d.since > 15 * 60 * 1000) {
      sessionStorage.setItem(`rl_c8login_${key}`, JSON.stringify({ count: 1, since: Date.now() }));
    } else {
      sessionStorage.setItem(`rl_c8login_${key}`, JSON.stringify({ ...d, count: d.count + 1 }));
    }
  } else {
    sessionStorage.setItem(`rl_c8login_${key}`, JSON.stringify({ count: 1, since: Date.now() }));
  }
}

async function callAuth(body: Record<string, string>) {
  const res = await fetch(`${EDGE_URL}/functions/v1/client-dashboard-auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return { status: res.status, data };
}

function saveSession(slug: string, data: Record<string, unknown>, forceChange: boolean) {
  const session       = data.session as Session;
  const bankAClientInfo = data.client_info as Record<string, unknown>;
  const bankAUser     = data.user as Record<string, unknown>;

  const dynamicUser: DynamicUser = {
    id:        bankAUser.id as string,
    email:     bankAUser.email as string,
    full_name: (bankAUser.full_name as string) ?? null,
    role:      (bankAUser.role as string) ?? "member",
    client_id: bankAClientInfo.id as string,
    avatar_url: null,
  };

  const auth: ClientAuth = {
    id:              bankAClientInfo.id as string,
    organization_id: bankAClientInfo.organization_id as string,
    name:            (bankAClientInfo.name as string) ?? "",
    company:         (bankAClientInfo.company as string) ?? null,
    favicon_url:     null,
    authenticated:   true,
    show_ia_content: (bankAClientInfo.show_ia_content as boolean) ?? false,
    modules_config:  (bankAClientInfo.modules_config as ModulesConfig) ?? undefined,
    metadata: {
      dashboard_performance: (bankAClientInfo.metadata as Record<string, unknown>)?.dashboard_performance as boolean ?? true,
      dashboard_atendimento: (bankAClientInfo.metadata as Record<string, unknown>)?.dashboard_atendimento as boolean ?? false,
    },
    user:    dynamicUser,
    session: session,
    force_password_change: forceChange,
  };

  sessionStorage.setItem(`client_auth_v2_${slug}`, JSON.stringify(auth));
}

export function C8LoginPage() {
  const navigate = useNavigate();

  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [showPwd,  setShowPwd]  = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState<string | null>(null);

  // Seleção de cliente quando há múltiplos
  const [clients,         setClients]         = useState<ClientOption[]>([]);
  const [pendingPassword, setPendingPassword] = useState("");
  const [pendingEmail,    setPendingEmail]    = useState("");
  const [selectLoading,   setSelectLoading]   = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const emailNorm = email.trim().toLowerCase();
    if (!checkRateLimit(emailNorm)) {
      setError("Muitas tentativas. Aguarde 15 minutos.");
      return;
    }

    setLoading(true);
    incrementRateLimit(emailNorm);

    try {
      const { status, data } = await callAuth({ email: emailNorm, password });

      if (status === 429) { setError(data.error ?? "Muitas tentativas."); return; }

      // Múltiplos clientes — mostrar seleção
      if (data.multiple && Array.isArray(data.clients)) {
        setClients(data.clients as ClientOption[]);
        setPendingPassword(password);
        setPendingEmail(emailNorm);
        return;
      }

      if (!data.session) { setError(data.error ?? "E-mail ou senha inválidos."); return; }

      const slug: string = data.slug ?? "";
      const forceChange  = !!data.force_password_change;
      saveSession(slug, data, forceChange);

      if (forceChange) {
        navigate(`/public/dashboard/${slug}/set-password`, { replace: true });
      } else {
        navigate(`/public/dashboard/${slug}`, { replace: true });
      }
    } catch {
      setError("Erro ao conectar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  const handleSelectClient = async (slug: string) => {
    setSelectLoading(slug);
    setError(null);
    try {
      const { status, data } = await callAuth({ email: pendingEmail, password: pendingPassword, slug });

      if (status === 429) { setError(data.error ?? "Muitas tentativas."); return; }
      if (!data.session)  { setError(data.error ?? "Erro ao autenticar."); return; }

      const forceChange = !!data.force_password_change;
      saveSession(slug, data, forceChange);

      if (forceChange) {
        navigate(`/public/dashboard/${slug}/set-password`, { replace: true });
      } else {
        navigate(`/public/dashboard/${slug}`, { replace: true });
      }
    } catch {
      setError("Erro ao conectar. Tente novamente.");
    } finally {
      setSelectLoading(null);
    }
  };

  // ── Tela de seleção de cliente ──────────────────────────────────────────────
  if (clients.length > 0) {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center space-y-2">
            <h1 className="text-2xl font-bold text-white">Escolha o cliente</h1>
            <p className="text-slate-400 text-sm">Seu e-mail está vinculado a mais de um cliente.</p>
          </div>

          {error && (
            <div className="bg-red-900/20 border border-red-800 rounded-lg px-3 py-2">
              <p className="text-xs text-red-400">{error}</p>
            </div>
          )}

          <div className="space-y-3">
            {clients.map(client => (
              <button
                key={client.slug}
                onClick={() => handleSelectClient(client.slug)}
                disabled={!!selectLoading}
                className="w-full flex items-center gap-4 bg-[#1E293B] hover:bg-[#273549] border border-slate-700 rounded-xl p-4 transition-colors text-left disabled:opacity-60"
              >
                {selectLoading === client.slug ? (
                  <Loader2 className="h-10 w-10 text-violet-400 animate-spin shrink-0" />
                ) : client.logo_url ? (
                  <img src={client.logo_url} alt={client.name} className="h-10 w-10 rounded-lg object-contain bg-white/5 p-1 shrink-0" />
                ) : (
                  <div className="h-10 w-10 rounded-lg bg-violet-600/20 flex items-center justify-center shrink-0">
                    <Building2 className="h-5 w-5 text-violet-400" />
                  </div>
                )}
                <span className="text-white font-medium text-sm">{client.name}</span>
              </button>
            ))}
          </div>

          <button
            onClick={() => { setClients([]); setPendingPassword(""); }}
            className="w-full text-center text-sm text-slate-500 hover:text-slate-300 transition-colors"
          >
            ← Voltar ao login
          </button>
        </div>
      </div>
    );
  }

  // ── Tela de login ───────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-8">

        <div className="text-center space-y-2">
          <div className="h-14 w-14 bg-violet-600/20 rounded-2xl flex items-center justify-center mx-auto shadow-xl shadow-violet-600/20">
            <Building2 className="h-8 w-8 text-violet-400" />
          </div>
          <h1 className="text-2xl font-bold text-white">C8 Control</h1>
          <p className="text-slate-400 text-sm">Acesse o seu dashboard</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-slate-300 text-sm">E-mail</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className="bg-[#1E293B] border-slate-700 text-white placeholder:text-slate-500 h-11"
              autoComplete="email"
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-slate-300 text-sm">Senha</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPwd ? "text" : "password"}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Digite sua senha"
                className="bg-[#1E293B] border-slate-700 text-white placeholder:text-slate-500 h-11 pr-10"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPwd(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-red-900/20 border border-red-800 rounded-lg px-3 py-2">
              <p className="text-xs text-red-400">{error}</p>
            </div>
          )}

          <Button
            type="submit"
            disabled={loading || !email.trim() || !password}
            className="w-full bg-violet-600 hover:bg-violet-700 text-white font-semibold h-11"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Entrar
          </Button>
        </form>
      </div>
    </div>
  );
}
