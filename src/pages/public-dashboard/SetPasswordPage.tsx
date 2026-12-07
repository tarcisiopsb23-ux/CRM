/**
 * SetPasswordPage — Dashboard Público
 *
 * Exibida após login com senha temporária (force_password_change = true).
 * O usuário DEVE definir uma senha permanente e uma pergunta de segurança
 * antes de acessar o dashboard.
 * Não pode ser ignorada — PublicDashboardLayout bloqueia o acesso enquanto
 * force_password_change estiver ativo na sessão.
 */

import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Activity, KeyRound, Eye, EyeOff, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card, CardContent, CardHeader, CardTitle, CardDescription,
} from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/lib/supabase";

// Perguntas de segurança disponíveis
const SECURITY_QUESTIONS = [
  "Qual o nome do seu animal de estimação?",
  "Qual a cidade onde você nasceu?",
  "Qual o nome da sua mãe?",
  "Qual foi sua primeira escola?",
  "Qual o modelo do seu primeiro carro?",
];

// Regras de validação da senha
const RULES = [
  { id: "len",   label: "Mínimo 8 caracteres",           test: (p: string) => p.length >= 8 },
  { id: "upper", label: "Pelo menos uma letra maiúscula", test: (p: string) => /[A-Z]/.test(p) },
  { id: "lower", label: "Pelo menos uma letra minúscula", test: (p: string) => /[a-z]/.test(p) },
  { id: "num",   label: "Pelo menos um número",           test: (p: string) => /\d/.test(p) },
];

// Computa SHA-256 hex de uma string
async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

export function SetPasswordPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate  = useNavigate();

  const [password,  setPassword]  = useState("");
  const [confirm,   setConfirm]   = useState("");
  const [showPwd,   setShowPwd]   = useState(false);
  const [showConf,  setShowConf]  = useState(false);
  const [question,  setQuestion]  = useState("");
  const [answer,    setAnswer]    = useState("");
  const [loading,   setLoading]   = useState(false);
  const [error,     setError]     = useState<string | null>(null);
  const [success,   setSuccess]   = useState(false);

  // Força tema dark
  useEffect(() => {
    document.documentElement.classList.remove("light");
    document.documentElement.classList.add("dark");
  }, []);

  // Verifica que há uma sessão ativa com force_password_change
  useEffect(() => {
    if (!slug) return;
    const raw = sessionStorage.getItem(`client_auth_v2_${slug}`);
    if (!raw) {
      navigate(`/${slug}/login`, { replace: true });
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed?.force_password_change) {
        navigate(`/${slug}`, { replace: true });
      }
    } catch {
      navigate(`/${slug}/login`, { replace: true });
    }
  }, [slug, navigate]);

  const rules          = RULES.map(r => ({ ...r, ok: r.test(password) }));
  const allRulesOk     = rules.every(r => r.ok);
  const passwordsMatch = password === confirm && confirm.length > 0;
  const normalizedAnswer = answer.trim().toLowerCase();
  const canSubmit      = allRulesOk && passwordsMatch && question !== "" && normalizedAnswer !== "" && !loading;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !slug) return;
    setError(null);
    setLoading(true);

    try {
      // Recupera sessão do sessionStorage
      const raw    = sessionStorage.getItem(`client_auth_v2_${slug}`);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed?.session?.access_token) throw new Error("Sessão não encontrada.");

      // Restaura sessão do Banco A
      const { error: sessionErr } = await supabase.auth.setSession({
        access_token:  parsed.session.access_token,
        refresh_token: parsed.session.refresh_token,
      });
      if (sessionErr) throw new Error(sessionErr.message);

      // 1. Atualiza senha e remove force_password_change
      const { error: updateErr } = await supabase.auth.updateUser({
        password,
        data: {
          force_password_change:    false,
          temp_password_expires_at: null,
        },
      });
      if (updateErr) throw new Error(updateErr.message);

      // 2. Salva pergunta e hash da resposta de segurança
      const hexHash = await sha256Hex(normalizedAnswer);
      const { error: secErr } = await supabase.auth.updateUser({
        data: {
          secret_question:     question,
          secret_answer_hash:  hexHash,
        },
      });
      if (secErr) throw new Error(secErr.message);

      // Atualiza sessionStorage removendo o flag
      const updated = { ...parsed, force_password_change: false };
      sessionStorage.setItem(`client_auth_v2_${slug}`, JSON.stringify(updated));

      setSuccess(true);

      // Redireciona para o dashboard após 2 segundos
      setTimeout(() => {
        navigate(`/${slug}`, { replace: true });
      }, 2000);

    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao definir senha. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
        <div className="w-full max-w-md text-center space-y-4">
          <div className="h-16 w-16 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="h-8 w-8 text-emerald-400" />
          </div>
          <h2 className="text-xl font-bold text-white">Senha definida com sucesso!</h2>
          <p className="text-slate-400 text-sm">Redirecionando para o dashboard...</p>
          <Loader2 className="h-5 w-5 text-slate-400 animate-spin mx-auto" />
        </div>
      </div>
    );
  }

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
              Você está usando uma senha temporária. Por segurança, defina uma senha permanente e uma pergunta de segurança.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">

              {/* Nova senha */}
              <div className="space-y-2">
                <Label htmlFor="password" className="text-slate-300">Nova senha</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPwd ? "text" : "password"}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="Digite sua nova senha"
                    className="bg-slate-900/50 border-slate-700 text-white h-12 pr-10"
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

              {/* Confirmar senha */}
              <div className="space-y-2">
                <Label htmlFor="confirm" className="text-slate-300">Confirmar senha</Label>
                <div className="relative">
                  <Input
                    id="confirm"
                    type={showConf ? "text" : "password"}
                    value={confirm}
                    onChange={e => setConfirm(e.target.value)}
                    placeholder="Confirme sua nova senha"
                    className="bg-slate-900/50 border-slate-700 text-white h-12 pr-10"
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
                <div className="bg-slate-900/50 border border-slate-700 rounded-lg p-3 space-y-1.5">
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

              {/* Pergunta de segurança */}
              <div className="space-y-2">
                <Label htmlFor="question" className="text-slate-300">Pergunta de segurança</Label>
                <Select value={question} onValueChange={setQuestion}>
                  <SelectTrigger
                    id="question"
                    className="bg-slate-900/50 border-slate-700 text-white h-12"
                  >
                    <SelectValue placeholder="Selecione uma pergunta..." />
                  </SelectTrigger>
                  <SelectContent className="bg-[#1E293B] border-slate-700">
                    {SECURITY_QUESTIONS.map(q => (
                      <SelectItem
                        key={q}
                        value={q}
                        className="text-white focus:bg-slate-700 focus:text-white"
                      >
                        {q}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Resposta */}
              <div className="space-y-2">
                <Label htmlFor="answer" className="text-slate-300">Resposta</Label>
                <Input
                  id="answer"
                  type="text"
                  value={answer}
                  onChange={e => setAnswer(e.target.value)}
                  placeholder="Sua resposta"
                  className="bg-slate-900/50 border-slate-700 text-white h-12"
                  autoComplete="off"
                />
              </div>

              {error && (
                <div className="bg-red-900/20 border border-red-800 rounded-lg px-3 py-2">
                  <p className="text-xs text-red-400">{error}</p>
                </div>
              )}

              <Button
                type="submit"
                disabled={!canSubmit}
                className="w-full bg-[#2D8CC7] hover:bg-[#2D8CC7]/90 h-12 font-bold"
              >
                {loading
                  ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />Salvando...</>
                  : <><KeyRound className="h-4 w-4 mr-2" />Definir senha permanente</>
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
