/**
 * C8LoginPage
 *
 * Tela de login genérica do domínio app.c8control.com.br (/login).
 * Resolve o slug pelo e-mail via client-dashboard-auth.
 * Se o e-mail estiver vinculado a mais de um cliente, exibe seleção com nome e logo.
 * UI idêntica ao PublicDashboardLoginPage original do C8 Control.
 */

import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Card, CardContent, CardHeader, CardTitle,
  CardDescription, CardFooter,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Activity, Lock, Mail, Loader2, AlertCircle, Building2 } from "lucide-react";
import type { ClientAuth, ModulesConfig } from "@/contexts/ClientAuthContext";
import type { DynamicUser } from "@/hooks/useDynamicAuth";
import type { Session } from "@supabase/supabase-js";

interface ClientOption {
  slug: string;
  name: string;
  logo_url: string | null;
}

const RL_MAX    = 5;
const RL_WINDOW = 15 * 60 * 1000;

function checkRateLimit(key: string): boolean {
  const raw = sessionStorage.getItem(`rl_c8login_${key}`);
  if (!raw) return true;
  const { count, start } = JSON.parse(raw) as { count: number; start: number };
  if (Date.now() - start > RL_WINDOW) return true;
  return count < RL_MAX;
}

function incrementRateLimit(key: string) {
  const raw = sessionStorage.getItem(`rl_c8login_${key}`);
  const now = Date.now();
  const entry = raw ? JSON.parse(raw) : { count: 0, start: now };
  if (now - entry.start > RL_WINDOW) {
    sessionStorage.setItem(`rl_c8login_${key}`, JSON.stringify({ count: 1, start: now }));
  } else {
    sessionStorage.setItem(`rl_c8login_${key}`, JSON.stringify({ ...entry, count: entry.count + 1 }));
  }
}

async function callAuth(body: Record<string, string>) {
  const edgeUrl = import.meta.env.VITE_SUPABASE_URL as string;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  const res = await fetch(`${edgeUrl}/functions/v1/client-dashboard-auth`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey":        anonKey,
      "Authorization": `Bearer ${anonKey}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return { status: res.status, ok: res.ok, data };
}

function saveSession(slug: string, data: Record<string, unknown>, forceChange: boolean) {
  const session         = data.session as Session;
  const bankAClientInfo = data.client_info as Record<string, unknown>;
  const bankAUser       = data.user as Record<string, unknown>;
  const meta            = (bankAClientInfo.metadata ?? {}) as Record<string, unknown>;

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
    name:            (bankAClientInfo.name ?? bankAClientInfo.client_name ?? "") as string,
    company:         (bankAClientInfo.company ?? bankAClientInfo.client_company ?? null) as string | null,
    favicon_url:     null,
    authenticated:   true,
    show_ia_content: (bankAClientInfo.show_ia_content as boolean) ?? false,
    modules_config:  (bankAClientInfo.modules_config as ModulesConfig) ?? undefined,
    metadata: {
      dashboard_performance: (meta.dashboard_performance as boolean) ?? true,
      dashboard_atendimento: (meta.dashboard_atendimento as boolean) ?? false,
      conversion_metrics:   meta.conversion_metrics as never,
      dashboard_kpis:       meta.dashboard_kpis as never,
      geral_dashboard_cards: meta.geral_dashboard_cards as never,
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
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState<string | null>(null);

  // Seleção de cliente quando há múltiplos
  const [clients,         setClients]         = useState<ClientOption[]>([]);
  const [pendingPassword, setPendingPassword] = useState("");
  const [pendingEmail,    setPendingEmail]    = useState("");
  const [selectLoading,   setSelectLoading]   = useState<string | null>(null);

  // Força tema dark
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("light");
    root.classList.add("dark");
    root.removeAttribute("data-sidebar-color");
  }, []);

  const doNavigate = (slug: string, forceChange: boolean) => {
    if (forceChange) {
      navigate(`/${slug}/set-password`, { replace: true });
    } else {
      navigate(`/${slug}`, { replace: true });
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const emailNorm = email.trim().toLowerCase();
    if (!checkRateLimit(emailNorm)) {
      setError("Muitas tentativas. Aguarde 15 minutos antes de tentar novamente.");
      return;
    }

    setLoading(true);
    incrementRateLimit(emailNorm);

    try {
      const { status, ok, data } = await callAuth({ email: emailNorm, password });

      if (status === 429) { setError(data.error ?? "Muitas tentativas."); return; }

      // Múltiplos clientes
      if (data.multiple && Array.isArray(data.clients)) {
        setClients(data.clients as ClientOption[]);
        setPendingPassword(password);
        setPendingEmail(emailNorm);
        return;
      }

      if (!ok || !data.session) { setError(data.error ?? "E-mail ou senha inválidos."); return; }

      const slug: string = data.slug ?? "";
      if (!slug) { setError("Não foi possível identificar o cliente. Tente acessar pelo link direto."); return; }

      const forceChange = !!data.force_password_change;
      saveSession(slug, data, forceChange);
      doNavigate(slug, forceChange);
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
      const { ok, data } = await callAuth({ email: pendingEmail, password: pendingPassword, slug });
      if (!ok || !data.session) { setError(data.error ?? "Erro ao autenticar."); return; }
      const forceChange = !!data.force_password_change;
      saveSession(slug, data, forceChange);
      doNavigate(slug, forceChange);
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
        <div className="w-full max-w-md space-y-8">

          <div className="flex flex-col items-center text-center space-y-2">
            <div className="h-16 w-16 bg-[#2D8CC7] rounded-2xl flex items-center justify-center shadow-xl shadow-[#2D8CC7]/20 mb-4">
              <Activity className="h-10 w-10 text-white" />
            </div>
            <h1 className="text-3xl font-black text-white uppercase tracking-tighter">C8 Control</h1>
            <p className="text-slate-400 font-medium italic text-sm">Powered by Agência C8</p>
          </div>

          <Card className="bg-[#1E293B] border-slate-800 shadow-2xl overflow-hidden border-t-4 border-t-[#2D8CC7]">
            <CardHeader>
              <CardTitle className="text-white">Escolha o cliente</CardTitle>
              <CardDescription className="text-slate-400 text-xs">
                Seu e-mail está vinculado a mais de um cliente. Selecione qual deseja acessar.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {error && (
                <div className="flex items-center gap-2 rounded-md bg-red-500/10 border border-red-500/20 px-3 py-2 text-sm text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}
              {clients.map(client => (
                <button
                  key={client.slug}
                  onClick={() => handleSelectClient(client.slug)}
                  disabled={!!selectLoading}
                  className="w-full flex items-center gap-4 bg-slate-900/50 hover:bg-slate-900/80 border border-slate-700 rounded-lg p-4 transition-colors text-left disabled:opacity-60"
                >
                  {selectLoading === client.slug ? (
                    <Loader2 className="h-10 w-10 text-[#2D8CC7] animate-spin shrink-0" />
                  ) : client.logo_url ? (
                    <img src={client.logo_url} alt={client.name} className="h-10 w-10 rounded-lg object-contain bg-white/5 p-1 shrink-0" />
                  ) : (
                    <div className="h-10 w-10 rounded-lg bg-[#2D8CC7]/20 flex items-center justify-center shrink-0">
                      <Building2 className="h-5 w-5 text-[#2D8CC7]" />
                    </div>
                  )}
                  <span className="text-white font-medium text-sm">{client.name}</span>
                </button>
              ))}
            </CardContent>
            <CardFooter>
              <Button
                variant="link"
                className="text-slate-500 text-xs w-full"
                onClick={() => { setClients([]); setPendingPassword(""); setError(null); }}
              >
                ← Voltar ao login
              </Button>
            </CardFooter>
          </Card>

          <footer className="text-center text-slate-500 text-[10px] uppercase tracking-widest font-bold">
            <p>&copy; {new Date().getFullYear()} Agência C8. Todos os Direitos Reservados.</p>
          </footer>
        </div>
      </div>
    );
  }

  // ── Tela de login ───────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-8">

        <div className="flex flex-col items-center text-center space-y-2">
          <div className="h-16 w-16 bg-[#2D8CC7] rounded-2xl flex items-center justify-center shadow-xl shadow-[#2D8CC7]/20 mb-4">
            <Activity className="h-10 w-10 text-white" />
          </div>
          <h1 className="text-3xl font-black text-white uppercase tracking-tighter">C8 Control</h1>
          <p className="text-slate-400 font-medium italic text-sm">Powered by Agência C8</p>
        </div>

        <Card className="bg-[#1E293B] border-slate-800 shadow-2xl overflow-hidden border-t-4 border-t-[#2D8CC7]">
          <CardHeader>
            <CardTitle className="text-white">Entrar no C8 Control</CardTitle>
            <CardDescription className="text-slate-400 text-xs">
              Use o e-mail e senha configurados pelo administrador.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleLogin} className="space-y-4">
              {error && (
                <div className="flex items-center gap-2 rounded-md bg-red-500/10 border border-red-500/20 px-3 py-2 text-sm text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}
              <div className="space-y-2">
                <Label className="text-slate-300">E-mail</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <Input
                    type="email"
                    placeholder="seu@email.com"
                    className="bg-slate-900/50 border-slate-700 text-white pl-10 h-12"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label className="text-slate-300">Senha</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <Input
                    type="password"
                    placeholder="••••••••"
                    className="bg-slate-900/50 border-slate-700 text-white pl-10 h-12"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </div>
              </div>
              <Button
                type="submit"
                className="w-full bg-[#2D8CC7] hover:bg-[#2D8CC7]/90 h-12 font-bold"
                disabled={loading}
              >
                {loading
                  ? <><Loader2 className="h-5 w-5 animate-spin mr-2" />Entrando...</>
                  : "Entrar no C8 Control"
                }
              </Button>
            </form>
          </CardContent>
        </Card>

        <footer className="text-center text-slate-500 text-[10px] uppercase tracking-widest font-bold">
          <p>&copy; {new Date().getFullYear()} Agência C8. Todos os Direitos Reservados.</p>
        </footer>
      </div>
    </div>
  );
}
