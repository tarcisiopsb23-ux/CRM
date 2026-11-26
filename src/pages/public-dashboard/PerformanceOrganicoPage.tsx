import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Users, Target, CheckCircle2, TrendingUp, PieChart,
  DollarSign, Globe, Info, Eye, MousePointerClick,
  MessageCircle, Share2, Heart, BarChart3,
} from "lucide-react";
import {
  Tooltip as ShadcnTooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { useClientAuth } from "@/hooks/useClientAuth";
import { cn } from "@/lib/utils";

/**
 * PerformanceOrganicoPage
 *
 * Placeholder para insights orgânicos do Facebook e Instagram.
 * Segue o padrão visual da PerformancePage (anúncios), com métricas
 * zeradas/«Em breve» até que as tabelas alimentem a página.
 * Ao final, seção de Audiência Demográfica (estrutura visual, sem dados).
 */

export function PerformanceOrganicoPage() {
  const { auth } = useClientAuth();
  const [searchParams] = useSearchParams();
  const dateRange = useMemo(() => ({
    from: searchParams.get("from") ?? "",
    to:   searchParams.get("to")   ?? "",
  }), [searchParams.get("from"), searchParams.get("to")]); // eslint-disable-line react-hooks/exhaustive-deps

  const demographicsEnabled = auth?.modules_config?.demographics_enabled === true;

  // ── Cards placeholder — mesmos nomes/estrutura da página de anúncios ──────
  const placeholderMetrics = [
    { label: "Alcance",          icon: <Eye               className="h-5 w-5 text-[#2D8CC7]" /> },
    { label: "Impressões",       icon: <BarChart3         className="h-5 w-5 text-blue-400" /> },
    { label: "Cliques no Perfil", icon: <MousePointerClick className="h-5 w-5 text-emerald-400" /> },
    { label: "Interações",       icon: <Heart             className="h-5 w-5 text-rose-400" /> },
    { label: "Mensagens",        icon: <MessageCircle     className="h-5 w-5 text-white" /> },
    { label: "Seguidores",       icon: <Users             className="h-5 w-5 text-violet-400" /> },
    { label: "Compartilhamentos", icon: <Share2           className="h-5 w-5 text-orange-400" /> },
    { label: "Engajamento",      icon: <TrendingUp        className="h-5 w-5 text-emerald-400" /> },
  ];

  return (
    <TooltipProvider>
      <div className="space-y-8 max-w-[1600px] mx-auto">

        {/* ── Banner: página em construção ── */}
        <div className="flex items-start gap-3 rounded-xl border border-[#2D8CC7]/30 bg-[#2D8CC7]/10 px-4 py-3">
          <Info className="h-4 w-4 text-[#2D8CC7] shrink-0 mt-0.5" />
          <p className="text-sm text-slate-200">
            Os insights orgânicos de Facebook e Instagram serão exibidos aqui. Os blocos abaixo serão alimentados pelas tabelas do banco de dados.
          </p>
        </div>

        {/* ── 1. MÉTRICAS ORGÂNICAS (placeholder) ── */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {placeholderMetrics.map(m => (
            <Card key={m.label} className="bg-[#1E293B] border-slate-800 shadow-lg relative group overflow-hidden">
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="p-2 rounded-lg bg-slate-800">{m.icon}</div>
                  <InfoTooltip text={`${m.label} — Em breve, alimentado pelos dados orgânicos de Facebook e Instagram.`} />
                </div>
                <div>
                  <p className="text-[10px] uppercase font-black tracking-widest text-slate-500">{m.label}</p>
                  <p className="text-2xl font-black mt-1 leading-none text-slate-600">Em breve</p>
                </div>
              </div>
            </Card>
          ))}
        </div>

        {/* ── 2. EVOLUÇÃO DIÁRIA (placeholder) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-stretch">
          <Card className="lg:col-span-2 bg-[#1E293B] border-slate-800 shadow-2xl h-full flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between shrink-0">
              <div>
                <CardTitle className="text-xl font-bold text-white">Evolução Diária</CardTitle>
                <p className="text-sm text-slate-400 mt-1">Alcance vs Interações vs Seguidores</p>
              </div>
              <InfoTooltip text="Acompanhe dia a dia a evolução do alcance, interações e novos seguidores." />
            </CardHeader>
            <CardContent className="flex-1 min-h-[450px] pt-4 flex flex-col items-center justify-center gap-3 text-slate-500">
              <TrendingUp className="h-10 w-10 opacity-20" />
              <p className="text-sm text-center">Em breve — gráfico diário de métricas orgânicas.</p>
            </CardContent>
          </Card>
          <Card className="bg-[#1E293B] border-slate-800 shadow-2xl overflow-hidden h-full flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between shrink-0">
              <CardTitle className="text-xl font-bold text-white">Top Publicações</CardTitle>
              <InfoTooltip text="Ranking das publicações orgânicas com maior engajamento no período." />
            </CardHeader>
            <CardContent className="flex-1 flex flex-col items-center justify-center pt-6 gap-3 text-slate-500">
              <Target className="h-10 w-10 opacity-20" />
              <p className="text-sm text-center">Em breve — ranking das publicações orgânicas.</p>
            </CardContent>
          </Card>
        </div>

        {/* ── 3. INDICADORES DE NEGÓCIO (placeholder) ── */}
        <Card className="bg-[#1E293B] border-slate-800 shadow-2xl">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-xl font-bold text-white flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-[#2D8CC7]" />Indicadores de Negócio
            </CardTitle>
            <InfoTooltip text="Indicadores-chave de negócio provenientes das métricas orgânicas." />
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
              {["Leads Orgânicos", "Conversão", "Faturamento Org.", "ROAS Org.", "Ticket Médio"].map(label => (
                <Card key={label} className="bg-slate-900/30 border-slate-800 p-5">
                  <div className="flex items-start justify-between">
                    <div className="h-8 w-8 rounded-lg flex items-center justify-center bg-slate-800">
                      <BarChart3 className="h-4 w-4 text-slate-500" />
                    </div>
                    <InfoTooltip text={`${label} — Em breve.`} />
                  </div>
                  <p className="text-[10px] uppercase font-black tracking-widest text-slate-500 mt-3">{label}</p>
                  <p className="text-2xl font-black text-slate-600 mt-1">—</p>
                  <p className="text-[9px] text-slate-600 mt-2">Em breve</p>
                </Card>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* ── AUDIÊNCIA DEMOGRÁFICA (estrutura visual, sem dados) ── */}
        {demographicsEnabled && (
          <div className="space-y-6">
            <div className="flex items-center gap-2 border-b border-border/40 pb-3">
              <Globe className="h-5 w-5 text-[#2D8CC7]" />
              <h2 className="text-lg font-bold text-foreground">Audiência Demográfica</h2>
              <span className="text-xs text-muted-foreground ml-1">Dados demográficos do público orgânico</span>
            </div>

            {/* Linha 1: Gênero + Dispositivo (placeholders visuais) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-[#1E293B] border-slate-800">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-bold text-slate-100">Distribuição por Gênero</CardTitle>
                </CardHeader>
                <CardContent className="flex items-center justify-center h-[200px] text-slate-600">
                  <div className="flex flex-col items-center gap-2">
                    <PieChart className="h-8 w-8 opacity-20" />
                    <p className="text-sm text-center">Em breve</p>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-[#1E293B] border-slate-800">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-bold text-slate-100">Distribuição por Dispositivo</CardTitle>
                </CardHeader>
                <CardContent className="flex items-center justify-center h-[200px] text-slate-600">
                  <div className="flex flex-col items-center gap-2">
                    <PieChart className="h-8 w-8 opacity-20" />
                    <p className="text-sm text-center">Em breve</p>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Linha 2: Faixa etária (placeholder visual) */}
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">Distribuição por Faixa Etária</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-center h-[220px] text-slate-600">
                <div className="flex flex-col items-center gap-2">
                  <BarChart3 className="h-8 w-8 opacity-20" />
                  <p className="text-sm text-center">Em breve</p>
                </div>
              </CardContent>
            </Card>

            {/* Linha 3: Plataforma (placeholder visual) */}
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">Performance por Plataforma</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-center h-[200px] text-slate-600">
                <div className="flex flex-col items-center gap-2">
                  <Globe className="h-8 w-8 opacity-20" />
                  <p className="text-sm text-center">Em breve</p>
                </div>
              </CardContent>
            </Card>

            {/* Linha 4: Top cidades (placeholder visual) */}
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">Top Localidades</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-widest text-slate-500 border-b border-slate-700">
                        <th className="pb-2 text-left">Cidade</th>
                        <th className="pb-2 text-left">Estado</th>
                        <th className="pb-2 text-right">Cliques</th>
                        <th className="pb-2 text-right">Conversões</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {[0, 1, 2, 3, 4].map(i => (
                        <tr key={i} className="hover:bg-slate-800/40 transition-colors">
                          <td className="py-2 font-medium text-slate-600">—</td>
                          <td className="py-2 text-slate-600">—</td>
                          <td className="py-2 text-right text-slate-600">—</td>
                          <td className="py-2 text-right font-bold text-slate-600">—</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {/* Linha 5: Heatmap Eficiência Hora × Dia (placeholder visual) */}
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">Eficiência por Hora × Dia da Semana</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-center h-[180px] text-slate-600">
                <div className="flex flex-col items-center gap-2">
                  <BarChart3 className="h-8 w-8 opacity-20" />
                  <p className="text-sm text-center">Em breve</p>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}

// ── Sub-componentes ──────────────────────────────────────────────────────────

function InfoTooltip({ text, light = false }: any) {
  return (
    <ShadcnTooltip>
      <TooltipTrigger asChild>
        <button className={cn("rounded-full p-1 transition-colors", light ? "hover:bg-white/20 text-purple-300/60" : "hover:bg-purple-500/10 text-purple-400/60 hover:text-purple-400")}>
          <Info className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-[200px] text-xs bg-slate-900 border-slate-800 text-white shadow-2xl">{text}</TooltipContent>
    </ShadcnTooltip>
  );
}
