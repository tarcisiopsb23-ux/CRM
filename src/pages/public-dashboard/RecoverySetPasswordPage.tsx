/**
 * RecoverySetPasswordPage
 *
 * Página de redefinição de senha acessada via link de recuperação.
<<<<<<< HEAD
 * URL: /redefine-password?slug=<slug>&return_to=<url>&code=<pkce_code>
 *
 * Fluxo:
 * 1. Troca o code PKCE por sessão (ou usa sessão existente se não houver code)
 * 2. Exibe formulário para nova senha com validação das regras
 * 3. Atualiza senha via supabase.auth.updateUser
=======
 * URL: /public/dashboard/:slug/redefine-senha?return_to=<url>&code=<pkce_code>
 *      (também aceita o formato legado sem slug: /redefine-password?slug=...)
 *
 * Fluxo:
 * 1. Troca o code PKCE por sessão (ou usa sessão existente se não houver code)
 * 2. Exibe formulário para nova senha + pergunta de segurança obrigatória
 * 3. Atualiza senha e pergunta via supabase.auth.updateUser
>>>>>>> maestria/main
 * 4. Redireciona para return_to (se válido) ou para /<slug>/login
 *
 * Segurança:
 * - return_to só é aceito se a origem corresponder a VITE_CRM_URL ou VITE_C8_CRM_URL
 * - Sem sessão válida → estado "link inválido"
 */

import { useState, useEffect } from "react";
<<<<<<< HEAD
=======
import { useParams } from "react-router-dom";
>>>>>>> maestria/main
import { KeyRound, Eye, EyeOff, CheckCircle2, XCircle, Loader2, ShieldCheck, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
<<<<<<< HEAD
=======
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
>>>>>>> maestria/main
import { supabase } from "@/lib/supabase";

// Regras de validação da senha (mesmas do SetPasswordPage)
const RULES = [
  { id: "len",   label: "Mínimo 8 caracteres",           test: (p: string) => p.length >= 8 },
  { id: "upper", label: "Pelo menos uma letra maiúscula", test: (p: string) => /[A-Z]/.test(p) },
  { id: "lower", label: "Pelo menos uma letra minúscula", test: (p: string) => /[a-z]/.test(p) },
  { id: "num",   label: "Pelo menos um número",           test: (p: string) => /\d/.test(p) },
];

<<<<<<< HEAD
=======
const SECURITY_QUESTIONS = [
  "Nome do seu primeiro animal de estimação?",
  "Cidade onde você nasceu?",
  "Nome da sua mãe?",
  "Nome da escola primária?",
  "Qual era o modelo do seu primeiro carro?",
];

async function sha256hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

>>>>>>> maestria/main
function isValidReturnTo(returnTo: string): boolean {
  if (!returnTo) return false;
  try {
    const url = new URL(returnTo);
    const crmUrl = import.meta.env.VITE_CRM_URL ?? import.meta.env.VITE_C8_CRM_URL ?? "";
    if (!crmUrl) return false;
    const allowedOrigin = new URL(crmUrl).origin;
    return url.origin === allowedOrigin;
  } catch {
    return false;
  }
}

type PageState = "loading" | "ready" | "invalid_link" | "expired" | "success";

export function RecoverySetPasswordPage() {
<<<<<<< HEAD
  const params   = new URLSearchParams(window.location.search);
  const slug     = params.get("slug") ?? undefined;
=======
  // Suporta slug via route params (/public/dashboard/:slug/redefine-senha)
  const { slug: slugParam } = useParams<{ slug?: string }>();
  const params   = new URLSearchParams(window.location.search);
  const slug     = slugParam ?? params.get("slug") ?? undefined;
>>>>>>> maestria/main
  const returnTo = params.get("return_to") ?? undefined;
  const code     = params.get("code") ?? undefined;

  const validReturnTo = returnTo && isValidReturnTo(returnTo) ? returnTo : undefined;
<<<<<<< HEAD
  const loginFallback = slug ? `/${slug}/login` : "/login";
=======
  const loginFallback = slug ? `/public/dashboard/${slug}/login` : "/login";
>>>>>>> maestria/main

  const [pageState, setPageState] = useState<PageState>("loading");
  const [password,  setPassword]  = useState("");
  const [confirm,   setConfirm]   = useState("");
  const [showPwd,   setShowPwd]   = useState(false);
  const [showConf,  setShowConf]  = useState(false);
  const [loading,   setLoading]   = useState(false);
  const [error,     setError]     = useState<string | null>(null);

<<<<<<< HEAD
=======
  // Pergunta de segurança
  const [secQuestion, setSecQuestion] = useState("");
  const [secAnswer,   setSecAnswer]   = useState("");

>>>>>>> maestria/main
  // Força tema dark
  useEffect(() => {
    document.documentElement.classList.remove("light");
    document.documentElement.classList.add("dark");
  }, []);

  // Inicializa sessão — suporta tanto hash fragment (implicit) quanto code (PKCE)
  useEffect(() => {
    const initSession = async () => {
      try {
        // Tenta pegar token do hash fragment (#access_token=...&refresh_token=...)
        const hash = window.location.hash;
        if (hash && hash.includes("access_token")) {
          const hashParams = new URLSearchParams(hash.replace(/^#/, ""));
          const accessToken  = hashParams.get("access_token");
          const refreshToken = hashParams.get("refresh_token") ?? undefined;
          if (accessToken) {
            const { error: sessErr } = await supabase.auth.setSession({
              access_token:  accessToken,
              refresh_token: refreshToken ?? "",
            });
            if (sessErr) {
              setPageState(sessErr.message?.toLowerCase().includes("expired") ? "expired" : "invalid_link");
              return;
            }
            // Limpa o hash da URL sem recarregar
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
            setPageState("ready");
            return;
          }
        }

        // Fallback: tenta code PKCE na query string
        if (code) {
          const { error: exchErr } = await supabase.auth.exchangeCodeForSession(window.location.href);
          if (exchErr) {
            const msg = exchErr.message ?? "";
            if (
              msg.toLowerCase().includes("expired") ||
              msg.toLowerCase().includes("invalid jwt") ||
              msg.toLowerCase().includes("session_not_found")
            ) {
              setPageState("expired");
            } else {
              setPageState("invalid_link");
            }
            return;
          }
        }

        const { data: { session }, error: sessErr } = await supabase.auth.getSession();
        if (sessErr || !session) {
          setPageState("invalid_link");
          return;
        }

        setPageState("ready");
      } catch {
        setPageState("invalid_link");
      }
    };

    initSession();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rules          = RULES.map(r => ({ ...r, ok: r.test(password) }));
  const allRulesOk     = rules.every(r => r.ok);
  const passwordsMatch = password === confirm && confirm.length > 0;
<<<<<<< HEAD
  const canSubmit      = allRulesOk && passwordsMatch && !loading;
=======
  const securityOk     = secQuestion.length > 0 && secAnswer.trim().length > 0;
  const canSubmit      = allRulesOk && passwordsMatch && securityOk && !loading;
>>>>>>> maestria/main

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    setLoading(true);

    try {
<<<<<<< HEAD
      const { error: updateErr } = await supabase.auth.updateUser({
        password,
        data: { force_password_change: false },
=======
      // Calcula hash da resposta de segurança (NFD para remover acentos — deve coincidir com secret-question/verify-answer)
      const normalizedAnswer = secAnswer.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const answerHash = await sha256hex(normalizedAnswer);

      const { error: updateErr } = await supabase.auth.updateUser({
        password,
        data: {
          force_password_change: false,
          secret_question:    secQuestion,
          secret_answer_hash: answerHash,
        },
>>>>>>> maestria/main
      });

      if (updateErr) {
        const msg = updateErr.message ?? "";
        if (
          msg.toLowerCase().includes("expired") ||
          msg.toLowerCase().includes("session_not_found") ||
          msg.toLowerCase().includes("invalid jwt")
        ) {
          setPageState("expired");
          return;
        }
        throw new Error(msg);
      }

      setPageState("success");

      setTimeout(() => {
        if (validReturnTo) {
          window.location.href = validReturnTo;
        } else {
          window.location.href = loginFallback;
        }
      }, 2000);
    } catch (err: any) {
      setError(err.message ?? "Erro ao definir senha. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  // ── Estados especiais ───────────────────────────────────────────────────────

  if (pageState === "loading") {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center">
        <Loader2 className="h-8 w-8 text-[#2D8CC7] animate-spin" />
      </div>
    );
  }

  if (pageState === "expired") {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
        <div className="w-full max-w-md text-center space-y-4">
          <div className="h-16 w-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto">
            <AlertCircle className="h-8 w-8 text-red-400" />
          </div>
          <h2 className="text-xl font-bold text-white">Sua sessão expirou</h2>
          <p className="text-slate-400 text-sm">Solicite um novo link de redefinição de senha.</p>
          <a
            href={loginFallback}
            className="inline-block text-[#2D8CC7] text-sm underline hover:text-[#2D8CC7]/80"
          >
            Voltar ao login
          </a>
        </div>
      </div>
    );
  }

  if (pageState === "invalid_link") {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
        <div className="w-full max-w-md text-center space-y-4">
          <div className="h-16 w-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto">
            <XCircle className="h-8 w-8 text-red-400" />
          </div>
          <h2 className="text-xl font-bold text-white">Link inválido</h2>
          <p className="text-slate-400 text-sm">
            Este link de redefinição é inválido ou já foi utilizado.
          </p>
          <a
            href={loginFallback}
            className="inline-block text-[#2D8CC7] text-sm underline hover:text-[#2D8CC7]/80"
          >
            Voltar ao login
          </a>
        </div>
      </div>
    );
  }

  if (pageState === "success") {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
        <div className="w-full max-w-md text-center space-y-4">
          <div className="h-16 w-16 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="h-8 w-8 text-emerald-400" />
          </div>
          <h2 className="text-xl font-bold text-white">Senha redefinida com sucesso!</h2>
          <p className="text-slate-400 text-sm">Redirecionando...</p>
          <Loader2 className="h-5 w-5 text-slate-400 animate-spin mx-auto" />
        </div>
      </div>
    );
  }

  // ── Formulário ──────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">

        {/* Ícone e título */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="h-16 w-16 bg-[#2D8CC7]/20 rounded-2xl flex items-center justify-center shadow-xl shadow-[#2D8CC7]/20">
            <ShieldCheck className="h-9 w-9 text-[#2D8CC7]" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">Redefinir senha</h1>
            <p className="text-slate-400 text-sm mt-1">
              Digite sua nova senha para o C8 Control.
            </p>
          </div>
        </div>

        {/* Formulário */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-slate-300 text-sm">Nova senha</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPwd ? "text" : "password"}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Digite sua nova senha"
                className="bg-[#1E293B] border-slate-700 text-white placeholder:text-slate-500 pr-10"
                autoComplete="new-password"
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

          <div className="space-y-1.5">
            <Label htmlFor="confirm" className="text-slate-300 text-sm">Confirmar senha</Label>
            <div className="relative">
              <Input
                id="confirm"
                type={showConf ? "text" : "password"}
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                placeholder="Confirme sua nova senha"
                className="bg-[#1E293B] border-slate-700 text-white placeholder:text-slate-500 pr-10"
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowConf(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              >
                {showConf ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {confirm && !passwordsMatch && (
              <p className="text-xs text-red-400 flex items-center gap-1">
                <XCircle className="h-3 w-3" /> As senhas não coincidem
              </p>
            )}
            {confirm && passwordsMatch && (
              <p className="text-xs text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" /> Senhas coincidem
              </p>
            )}
          </div>

          {/* Regras de validação */}
          {password && (
            <div className="bg-[#1E293B] rounded-lg p-3 space-y-1.5">
              {rules.map(r => (
                <div key={r.id} className="flex items-center gap-2">
                  {r.ok
                    ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    : <XCircle className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  }
                  <span className={`text-xs ${r.ok ? "text-emerald-400" : "text-slate-500"}`}>
                    {r.label}
                  </span>
                </div>
              ))}
            </div>
          )}

<<<<<<< HEAD
=======
          {/* Pergunta de segurança — obrigatória ao redefinir via recovery */}
          <div className="space-y-3 pt-2 border-t border-slate-700">
            <p className="text-slate-300 text-sm font-medium">Pergunta de segurança</p>
            <p className="text-slate-500 text-xs">
              Defina ou atualize sua pergunta de segurança.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="sec-question" className="text-slate-400 text-xs">Pergunta</Label>
              <Select value={secQuestion} onValueChange={setSecQuestion}>
                <SelectTrigger
                  id="sec-question"
                  className="bg-[#1E293B] border-slate-700 text-white h-10"
                >
                  <SelectValue placeholder="Selecione uma pergunta..." />
                </SelectTrigger>
                <SelectContent className="bg-[#1E293B] border-slate-700">
                  {SECURITY_QUESTIONS.map(q => (
                    <SelectItem key={q} value={q} className="text-white hover:bg-slate-700">
                      {q}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sec-answer" className="text-slate-400 text-xs">Resposta *</Label>
              <Input
                id="sec-answer"
                type="text"
                value={secAnswer}
                onChange={e => setSecAnswer(e.target.value)}
                placeholder="Digite sua resposta"
                className="bg-[#1E293B] border-slate-700 text-white placeholder:text-slate-500"
                autoComplete="off"
              />
            </div>
          </div>

>>>>>>> maestria/main
          {error && (
            <div className="bg-red-900/20 border border-red-800 rounded-lg px-3 py-2">
              <p className="text-xs text-red-400">{error}</p>
            </div>
          )}

          <Button
            type="submit"
            disabled={!canSubmit}
            className="w-full bg-[#2D8CC7] hover:bg-[#2D8CC7]/90 text-white font-semibold h-11"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <KeyRound className="h-4 w-4 mr-2" />}
            Redefinir senha
          </Button>
        </form>
      </div>
    </div>
  );
}
