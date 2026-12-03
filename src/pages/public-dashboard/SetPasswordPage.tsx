/**
 * SetPasswordPage — Dashboard Público
 *
 * Exibida após login com senha temporária (force_password_change = true).
 * O usuário DEVE definir uma senha permanente E cadastrar uma pergunta de
 * segurança antes de acessar o dashboard.
 *
 * UI idêntica ao login do C8 Control.
 */

import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Card, CardContent, CardHeader, CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Activity, Lock, Eye, EyeOff,
  CheckCircle2, XCircle, Loader2, AlertCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

// ─── Regras de senha ──────────────────────────────────────────────────────────
const RULES = [
  { id: "len",   label: "Mínimo 8 caracteres",           test: (p: string) => p.length >= 8 },
  { id: "upper", label: "Pelo menos uma letra maiúscula", test: (p: string) => /[A-Z]/.test(p) },
  { id: "lower", label: "Pelo menos uma letra minúscula", test: (p: string) => /[a-z]/.test(p) },
  { id: "num",   label: "Pelo menos um número",           test: (p: string) => /\d/.test(p) },
  { id: "sym",   label: "Pelo menos um símbolo",          test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

const SECURITY_QUESTIONS = [
  "Nome do seu primeiro animal de estimação?",
  "Cidade onde você nasceu?",
  "Nome da sua mãe?",
  "Nome da escola primária?",
  "Qual era o modelo do seu primeiro carro?",
  "Nome do seu melhor amigo de infância?",
  "Qual era o seu apelido de infância?",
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

function normalizeAnswer(answer: string): string {
  return answer.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function SetPasswordPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate  = useNavigate();

  const [password,    setPassword]    = useState("");
  const [confirm,     setConfirm]     = useState("");
  const [showPwd,     setShowPwd]     = useState(false);
  const [showConf,    setShowConf]    = useState(false);
  const [secQuestion, setSecQuestion] = useState("");
  const [secAnswer,   setSecAnswer]   = useState("");
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState<string | null>(null);
  const [success,     setSuccess]     = useState(false);

  // Força tema dark
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("light");
    root.classList.add("dark");
    root.removeAttribute("data-sidebar-color");
  }, []);

  // Verifica sessão com force_password_change
  useEffect(() => {
    if (!slug) return;
    const raw = sessionStorage.getItem(`client_auth_v2_${slug}`);
    if (!raw) { navigate(`/${slug}/login`, { replace: true }); return; }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed?.force_password_change) navigate(`/${slug}`, { replace: true });
    } catch {
      navigate(`/${slug}/login`, { replace: true });
    }
  }, [slug, navigate]);

  const rules          = RULES.map(r => ({ ...r, ok: r.test(password) }));
  const allRulesOk     = rules.every(r => r.ok);
  const passwordsMatch = password === confirm && confirm.length > 0;
  const securityOk     = secQuestion.length > 0 && secAnswer.trim().length > 0;
  const canSubmit      = allRulesOk && passwordsMatch && securityOk && !loading;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !slug) return;
    setError(null);
    setLoading(true);

    try {
      const raw    = sessionStorage.getItem(`client_auth_v2_${slug}`);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed?.session?.access_token) throw new Error("Sessão não encontrada.");

      await supabase.auth.setSession({
        access_token:  parsed.session.access_token,
        refresh_token: parsed.session.refresh_token ?? "",
      });

      // Hash da resposta de segurança
      const answerHash = await sha256hex(normalizeAnswer(secAnswer));

      const { error: updateErr } = await supabase.auth.updateUser({
        password,
        data: {
          force_password_change:    false,
          temp_password_expires_at: null,
          secret_question:          secQuestion,
          secret_answer_hash:       answerHash,
        },
      });

      if (updateErr) throw new Error(updateErr.message);

      // Atualiza sessionStorage removendo o flag
      const updated = { ...parsed, force_password_change: false };
      sessionStorage.setItem(`client_auth_v2_${slug}`, JSON.stringify(updated));

      setSuccess(true);
      setTimeout(() => navigate(`/${slug}`, { replace: true }), 2000);

    } catch (err: any) {
      setError(err.message ?? "Erro ao definir senha. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  // ── Sucesso ───────────────────────────────────────────────────────────────
  if (success) {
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
            <CardContent className="pt-8 pb-8 text-center space-y-4">
              <div className="h-14 w-14 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-7 w-7 text-emerald-400" />
              </div>
              <p className="text-white font-semibold">Senha definida com sucesso!</p>
              <p className="text-slate-400 text-sm">Redirecionando para o dashboard...</p>
              <Loader2 className="h-5 w-5 text-slate-400 animate-spin mx-auto" />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // ── Formulário ────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-8">

        {/* Logo / título */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="h-16 w-16 bg-[#2D8CC7] rounded-2xl flex items-center justify-center shadow-xl shadow-[#2D8CC7]/20 mb-4">
            <Activity className="h-10 w-10 text-white" />
          </div>
          <h1 className="text-3xl font-black text-white uppercase tracking-tighter">C8 Control</h1>
          <p className="text-slate-400 font-medium italic text-sm">Powered by Agência C8</p>
        </div>

        <Card className="bg-[#1E293B] border-slate-800 shadow-2xl overflow-hidden border-t-4 border-t-[#2D8CC7]">
          <CardHeader>
            <CardTitle className="text-white">Defina sua senha permanente</CardTitle>
            <CardDescription className="text-slate-400 text-xs">
              Você está usando uma senha temporária. Defina uma senha permanente e cadastre
              uma pergunta de segurança para recuperação de acesso.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">

              {error && (
                <div className="flex items-center gap-2 rounded-md bg-red-500/10 border border-red-500/20 px-3 py-2 text-sm text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              {/* Nova senha */}
              <div className="space-y-2">
                <Label className="text-slate-300">Nova senha</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <Input
                    type={showPwd ? "text" : "password"}
                    placeholder="••••••••"
                    className="bg-slate-900/50 border-slate-700 text-white pl-10 pr-10 h-12"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                  <button type="button" onClick={() => setShowPwd(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200">
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Confirmar senha */}
              <div className="space-y-2">
                <Label className="text-slate-300">Confirmar senha</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <Input
                    type={showConf ? "text" : "password"}
                    placeholder="••••••••"
                    className="bg-slate-900/50 border-slate-700 text-white pl-10 pr-10 h-12"
                    value={confirm}
                    onChange={e => setConfirm(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                  <button type="button" onClick={() => setShowConf(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200">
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
                <div className="bg-slate-900/50 border border-slate-700 rounded-lg p-3 space-y-1.5">
                  {rules.map(r => (
                    <div key={r.id} className="flex items-center gap-2">
                      {r.ok
                        ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        : <XCircle className="h-3.5 w-3.5 text-slate-500 shrink-0" />}
                      <span className={`text-xs ${r.ok ? "text-emerald-400" : "text-slate-500"}`}>
                        {r.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Divisor */}
              <div className="border-t border-slate-700 pt-4">
                <p className="text-slate-300 text-sm font-medium mb-1">Pergunta de segurança</p>
                <p className="text-slate-500 text-xs mb-3">
                  Usada para recuperar seu acesso caso esqueça a senha.
                </p>

                {/* Seleção da pergunta */}
                <div className="space-y-2 mb-3">
                  <Label className="text-slate-400 text-xs">Pergunta</Label>
                  <Select value={secQuestion} onValueChange={setSecQuestion}>
                    <SelectTrigger className="bg-slate-900/50 border-slate-700 text-white h-12">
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

                {/* Resposta */}
                <div className="space-y-2">
                  <Label className="text-slate-400 text-xs">Sua resposta</Label>
                  <Input
                    type="text"
                    placeholder="Digite sua resposta"
                    className="bg-slate-900/50 border-slate-700 text-white h-12"
                    value={secAnswer}
                    onChange={e => setSecAnswer(e.target.value)}
                    autoComplete="off"
                  />
                </div>
              </div>

              <Button
                type="submit"
                className="w-full bg-[#2D8CC7] hover:bg-[#2D8CC7]/90 h-12 font-bold"
                disabled={!canSubmit}
              >
                {loading
                  ? <><Loader2 className="h-5 w-5 animate-spin mr-2" />Salvando...</>
                  : "Definir senha permanente"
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
