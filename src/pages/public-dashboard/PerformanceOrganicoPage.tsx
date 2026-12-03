import { useSearchParams } from "react-router-dom";
import { format, startOfMonth, endOfMonth } from "date-fns";
import {
  AreaChart, Area, CartesianGrid, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import {
  Users, Target, TrendingUp, Info, Eye,
  MousePointerClick, MessageCircle, Heart, BarChart3, Video,
  UserPlus, Phone, Link2, Percent, ExternalLink,
} from "lucide-react";
import {
  Tooltip as ShadcnTooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useClientAuth } from "@/hooks/useClientAuth";
import { useOrganicInsights, type OrganicPost } from "@/hooks/useOrganicInsights";
import { DemographicsSection } from "@/components/performance/DemographicsSection";
import { cn } from "@/lib/utils";

/**
 * PerformanceOrganicoPage
 *
 * Insights orgânicos de Facebook e Instagram, alimentados pela tabela
 * organic_insights (Banco A) via hook useOrganicInsights. Layout no
 * padrão da página de Performance Anúncios. Ao final, seção de
 * Audiência Demográfica (componente compartilhado).
 */

const fmtInt = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

function truncate(str: string | null | undefined, len: number): string {
  if (!str) return "Publicação sem legenda";
  return str.length > len ? str.slice(0, len) + "…" : str;
}

export function PerformanceOrganicoPage() {
  const { auth } = useClientAuth();
  const [searchParams] = useSearchParams();
  const dateRange = {
    from: searchParams.get("from") ?? format(startOfMonth(new Date()), "yyyy-MM-dd"),
    to:   searchParams.get("to")   ?? format(endOfMonth(new Date()), "yyyy-MM-dd"),
  };

  const { daily, totals, posts, isLoading, isLoadingPosts, hasData } = useOrganicInsights(
    auth?.organization_id,
    auth?.id,
    dateRange
  );

  const demographicsEnabled = auth?.modules_config?.demographics_enabled === true;

  // Top 5 publicações por alcance
  const topPosts: OrganicPost[] = [...posts]
    .sort((a, b) => b.reach - a.reach)
    .slice(0, 5);

  const placeholderMetrics = [
    { label: "Alcance",           icon: <Eye                className="h-5 w-5 text-[#2D8CC7]" />, value: hasData ? fmtInt(totals.alcance) : null },
    { label: "Impressões",        icon: <BarChart3          className="h-5 w-5 text-blue-400" />, value: hasData ? fmtInt(totals.impressoes) : null },
    { label: "Cliques no Perfil", icon: <MousePointerClick  className="h-5 w-5 text-emerald-400" />, value: hasData ? fmtInt(totals.cliques_perfil) : null },
    { label: "Interações",        icon: <Heart              className="h-5 w-5 text-rose-400" />, value: hasData ? fmtInt(totals.interacoes) : null },
    { label: "Mensagens",         icon: <MessageCircle      className="h-5 w-5 text-white" />, value: hasData ? fmtInt(totals.mensagens) : null },
    { label: "Seguidores",        icon: <Users              className="h-5 w-5 text-violet-400" />, value: hasData ? fmtInt(totals.seguidores) : null },
    { label: "Engajamento",       icon: <TrendingUp         className="h-5 w-5 text-emerald-400" />, value: hasData ? fmtInt(totals.engajamento) : null },
    { label: "Taxa de Engajamento", icon: <Percent           className="h-5 w-5 text-[#2D8CC7]" />, value: hasData ? `${totals.taxa_engajamento.toFixed(2)}%` : null },
  ];

  const businessMetrics = [
    { label: "Cliques no Site",        icon: <Link2    className="h-4 w-4 text-[#2D8CC7]" />, value: hasData ? fmtInt(totals.website_clicks) : null, info: "Cliques no site a partir do perfil (website_clicks)." },
    { label: "Contatos Recebidos",     icon: <Phone    className="h-4 w-4 text-emerald-400" />, value: hasData ? fmtInt(totals.contatos) : null, info: "E-mails, ligações e mensagens iniciadas a partir do perfil." },
    { label: "Visualizações de Vídeo", icon: <Video    className="h-4 w-4 text-violet-400" />, value: hasData ? fmtInt(totals.video_views) : null, info: "Visualizações de vídeo na página do Facebook." },
    { label: "Novos Seguidores",       icon: <UserPlus className="h-4 w-4 text-orange-400" />, value: hasData ? fmtInt(totals.novos_seguidores) : null, info: "Novos seguidores no período (page_fan_adds + follower_count)." },
    { label: "Taxa de Engajamento",    icon: <Percent  className="h-4 w-4 text-[#2D8CC7]" />, value: hasData ? `${totals.taxa_engajamento.toFixed(2)}%` : null, info: "Interações ÷ impressões no período." },
  ];

  return (
    <TooltipProvider>
      <div className="space-y-8 max-w-[1600px] mx-auto">

        {/* ── Banner: ainda sem dados orgânicos no período ── */}
        {!hasData && !isLoading && (
          <div className="flex items-start gap-3 rounded-xl border border-[#2D8CC7]/30 bg-[#2D8CC7]/10 px-4 py-3">
            <Info className="h-4 w-4 text-[#2D8CC7] shrink-0 mt-0.5" />
            <p className="text-sm text-slate-200">
              Nenhum insight orgânico encontrado para o período selecionado. Os dados são sincronizados via Meta Graph API e serão exibidos aqui assim que disponíveis.
            </p>
          </div>
        )}

        {/* ── 1. MÉTRICAS ORGÂNICAS ── */}
        {isLoading ? (
          <div className="flex justify-center py-12">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#2D8CC7] border-t-transparent" />
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {placeholderMetrics.map(m => (
              <Card key={m.label} className="bg-[#1E293B] border-slate-800 shadow-lg relative group overflow-hidden">
                <div className="p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="p-2 rounded-lg bg-slate-800">{m.icon}</div>
                    <InfoTooltip text={`${m.label} — total do período, somando Facebook e Instagram.`} />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase font-black tracking-widest text-slate-500">{m.label}</p>
                    <p className={cn("text-2xl font-black mt-1 leading-none", m.value === null ? "text-slate-600" : "text-slate-100")}>
                      {m.value ?? "—"}
                    </p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}

        {/* ── 2. EVOLUÇÃO DIÁRIA + TOP PUBLICAÇÕES ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-stretch">
          <Card className="lg:col-span-2 bg-[#1E293B] border-slate-800 shadow-2xl h-full flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between shrink-0">
              <div>
                <CardTitle className="text-xl font-bold text-white">Evolução Diária</CardTitle>
                <p className="text-sm text-slate-400 mt-1">Alcance vs Interações vs Seguidores</p>
              </div>
              <InfoTooltip text="Acompanhe dia a dia a evolução do alcance, interações e novos seguidores." />
            </CardHeader>
            <CardContent className="flex-1 pt-4">
              {daily.length > 0 ? (
                <ResponsiveContainer width="100%" height={450}>
                  <AreaChart data={daily}>
                    <defs>
                      <linearGradient id="gAlcance" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2D8CC7" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#2D8CC7" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gInteracoes" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gSeguidores" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#a855f7" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <Tooltip contentStyle={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 8 }} labelStyle={{ color: "#f1f5f9" }} formatter={(v: number) => v.toLocaleString("pt-BR")} />
                    <Legend verticalAlign="top" align="right" height={36} iconType="circle" />
                    <Area type="monotone" dataKey="alcance" name="Alcance" stroke="#2D8CC7" fill="url(#gAlcance)" strokeWidth={2} />
                    <Area type="monotone" dataKey="interacoes" name="Interações" stroke="#10b981" fill="url(#gInteracoes)" strokeWidth={2} />
                    <Area type="monotone" dataKey="seguidores" name="Seguidores" stroke="#a855f7" fill="url(#gSeguidores)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[450px] flex flex-col items-center justify-center gap-3 text-slate-500">
                  <TrendingUp className="h-10 w-10 opacity-20" />
                  <p className="text-sm text-center">Sem dados diários para o período selecionado.</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* ── Top Publicações ── */}
          <Card className="bg-[#1E293B] border-slate-800 shadow-2xl overflow-hidden h-full flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between shrink-0">
              <CardTitle className="text-xl font-bold text-white">Top Publicações</CardTitle>
              <InfoTooltip text="Ranking das publicações orgânicas com maior alcance no período." />
            </CardHeader>
            <CardContent className="flex-1 pt-2">
              {isLoadingPosts ? (
                <div className="h-full flex items-center justify-center">
                  <div className="h-6 w-6 animate-spin rounded-full border-4 border-[#2D8CC7] border-t-transparent" />
                </div>
              ) : topPosts.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-500 py-8">
                  <Target className="h-10 w-10 opacity-20" />
                  <p className="text-sm text-center">Nenhuma publicação encontrada no período selecionado.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {topPosts.map((post, idx) => (
                    <TopPostCard key={post.id} post={post} rank={idx + 1} />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ── 3. INDICADORES DE NEGÓCIO ── */}
        <Card className="bg-[#1E293B] border-slate-800 shadow-2xl">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-xl font-bold text-white flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-[#2D8CC7]" />Indicadores de Negócio
            </CardTitle>
            <InfoTooltip text="Indicadores-chave de negócio provenientes das métricas orgânicas." />
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
              {businessMetrics.map(m => (
                <Card key={m.label} className="bg-slate-900/30 border-slate-800 p-5">
                  <div className="flex items-start justify-between">
                    <div className="h-8 w-8 rounded-lg flex items-center justify-center bg-slate-800">
                      {m.icon}
                    </div>
                    <InfoTooltip text={m.info} />
                  </div>
                  <p className="text-[10px] uppercase font-black tracking-widest text-slate-500 mt-3">{m.label}</p>
                  <p className={cn("text-2xl font-black mt-1", m.value === null ? "text-slate-600" : "text-slate-100")}>{m.value ?? "—"}</p>
                </Card>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* ── AUDIÊNCIA DEMOGRÁFICA (componente compartilhado) ── */}
        {demographicsEnabled && (
          <DemographicsSection
            organizationId={auth?.organization_id}
            clientId={auth?.id}
            range={dateRange}
            title="Audiência Demográfica"
            subtitle="Dados demográficos do público orgânico"
            emptyHint="Os dados demográficos são sincronizados via Meta Ads e Google Ads."
          />
        )}
      </div>
    </TooltipProvider>
  );
}

// ── Sub-componentes ──────────────────────────────────────────────────────────

function TopPostCard({ post, rank }: { post: OrganicPost; rank: number }) {
  const isFacebook = post.platform === "facebook";
  const preview = truncate(post.message, 60);

  return (
    <div className="rounded-lg border border-slate-700/50 bg-slate-900/40 p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-slate-500 w-4 shrink-0">#{rank}</span>
          <Badge
            variant="outline"
            className={cn(
              "text-[10px] font-semibold shrink-0",
              isFacebook
                ? "border-blue-500/40 text-blue-400 bg-blue-500/10"
                : "border-pink-500/40 text-pink-400 bg-pink-500/10"
            )}
          >
            {isFacebook ? "Facebook" : "Instagram"}
          </Badge>
        </div>
        {post.permalink && (
          <a
            href={post.permalink}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 text-slate-500 hover:text-slate-300 transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
      <p className="text-xs text-slate-400 leading-snug">{preview}</p>
      <div className="grid grid-cols-5 gap-1 pt-1">
        <PostStat label="Alcance"   value={post.reach} />
        <PostStat label="Curtidas"  value={post.likes} />
        <PostStat label="Coment."   value={post.comments} />
        <PostStat label="Compart."  value={post.shares} />
        <PostStat label="Eng. %"    value={`${(post.engagement_rate * 100).toFixed(2)}%`} />
      </div>
    </div>
  );
}

function PostStat({ label, value }: { label: string; value: number | string }) {
  const display = typeof value === "number"
    ? value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })
    : value;
  return (
    <div className="text-center">
      <p className="text-[10px] text-slate-500 leading-none">{label}</p>
      <p className="text-xs font-bold text-slate-200 mt-0.5">{display}</p>
    </div>
  );
}

function InfoTooltip({ text }: { text: string }) {
  return (
    <ShadcnTooltip>
      <TooltipTrigger asChild>
        <button className="rounded-full p-1 transition-colors hover:bg-purple-500/10 text-purple-400/60 hover:text-purple-400">
          <Info className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-[200px] text-xs bg-slate-900 border-slate-800 text-white shadow-2xl">{text}</TooltipContent>
    </ShadcnTooltip>
  );
}
