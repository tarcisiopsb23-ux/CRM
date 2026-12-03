import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useClientReports } from "@/hooks/useHubPerformance";
import { usePartnershipImpact, fmtImpact, isLowerBetterImpact } from "@/hooks/usePartnershipImpact";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  CartesianGrid, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, Cell,
  PieChart, Pie,
} from "recharts";
import {
  Activity, ArrowDown, ArrowUp, BarChart3, Briefcase, Calendar,
  CheckCircle2, DollarSign, ExternalLink, Eye, Heart, Info, Link2, MessageCircle,
  MousePointer2, MousePointerClick, Percent, Phone, PieChart as PieChartIcon,
  Target, TrendingUp, UserPlus, Users, Video, Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip as ShadcnTooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import PeriodSelector, { DateRange, getDateRangeFromPreset, PeriodSelectorOption } from "@/components/filters/PeriodSelector";
import { ModernFunnel } from "@/components/ui/modern-funnel";
import { HorizontalScroll } from "@/components/ui/horizontal-scroll";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format, subDays, startOfMonth, endOfMonth, subMonths, parseISO, isBefore, subYears } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useClientKPIs, useClientKPIHistory } from "@/hooks/useClientKPIs";
import { useClientConversationKpis } from "@/hooks/useClientConversationKpis";
import { useOrganicInsights, type OrganicPost } from "@/hooks/useOrganicInsights";
import { ConversationKpiDashboard } from "@/components/whatsapp/ConversationKpiDashboard";
import { fmtKpiValue } from "@/lib/formatters";
import { supabase } from "@/lib/supabase";
import { useCampaignDemographics } from "@/hooks/useCampaignDemographics";

const isLowerBetter = (name: string) => /cac|cpa|cpl|cpc|cpm|custo/i.test(name);

const PERFORMANCE_PERIOD_OPTIONS: PeriodSelectorOption[] = [
  { value: "7d", label: "Últimos 7 dias" },
  { value: "30d", label: "Últimos 30 dias" },
  { value: "month", label: "Mês atual" },
  { value: "90d", label: "Últimos 90 dias" },
  { value: "180d", label: "Últimos 180 dias" },
  { value: "1y", label: "Último ano" },
];

// Mapeamento de labels internos para texto legível no dashboard
const METRIC_LABEL_DISPLAY: Record<string, string> = {
  conversas_iniciadas: "Conv. Iniciadas",
  primeiras_respostas: "Primeiras Respostas",
  conexoes_msg:        "Conv. Iniciadas",
  leads:               "Leads",
  leads_pixel:         "Leads",
  compras:             "Compras",
  checkouts:           "Checkouts",
  cliques_link:        "Cliques no Link",
  engajamento:         "Engajamentos",
  impressoes:          "Impressões",
  instalacoes:         "Instalações",
};

function displayLabel(label: string | null | undefined): string {
  if (!label) return "Cliques";
  return METRIC_LABEL_DISPLAY[label] ?? label;
}

// Agrega linhas diárias de campaign_data por (platform, campaign_name)
function aggregateCampaigns(rows: any[]) {
  const map = new Map<string, any>();
  for (const r of rows) {
    const key = `${r.platform}||${r.campaign_id ?? r.campaign_name ?? ""}`;
    if (!map.has(key)) {
      map.set(key, {
        platform: r.platform,
        campaign_name: r.campaign_name ?? "—",
        campaign_id: r.campaign_id ?? null,
        objective: r.objective ?? null,
        objective_metric_label: r.objective_metric_label ?? null,
        spend: 0, leads: 0, sales: 0, clicks: 0, impressions: 0, revenue: 0, reach: 0,
        objective_metric_value: 0,
        daily: [] as any[],
      });
    }
    const agg = map.get(key)!;
    agg.spend                  += r.spend                  ?? 0;
    agg.leads                  += r.leads                  ?? 0;
    agg.sales                  += r.sales                  ?? 0;
    agg.clicks                 += r.clicks                 ?? 0;
    agg.impressions            += r.impressions            ?? 0;
    agg.revenue                += r.revenue                ?? 0;
    agg.reach                  += r.reach                  ?? 0;
    agg.objective_metric_value += r.objective_metric_value ?? 0;
    if (!agg.objective && r.objective) agg.objective = r.objective;
    if (!agg.objective_metric_label && r.objective_metric_label) agg.objective_metric_label = r.objective_metric_label;
    agg.daily.push(r);
  }
  return Array.from(map.values()).map(c => {
    const hasRealMetric = c.objective_metric_label && c.objective_metric_value > 0;
    const mainResult = hasRealMetric ? c.objective_metric_value
      : c.leads > 0 ? c.leads
      : c.sales > 0 ? c.sales
      : c.clicks;
    const resultLabel = hasRealMetric
      ? displayLabel(c.objective_metric_label)
      : c.leads > 0 ? displayLabel(c.objective_metric_label ?? "leads")
      : c.sales > 0 ? "Vendas"
      : "Cliques";
    const objective = c.objective ?? (c.sales > 0 ? "Vendas" : c.leads > 0 ? "Geração de Leads" : "Tráfego");
    const cpr = c.spend > 0 && mainResult > 0 ? c.spend / mainResult : 0;
    const ctr  = c.impressions > 0 ? (c.clicks / c.impressions) * 100 : 0;
    const cpc  = c.clicks > 0 ? c.spend / c.clicks : 0;
    const cpm  = c.impressions > 0 ? (c.spend / c.impressions) * 1000 : 0;
    const roas = c.spend > 0 && c.revenue > 0 ? c.revenue / c.spend : 0;
    // Ordena dias cronologicamente
    const daily = [...c.daily].sort((a: any, b: any) => a.date > b.date ? 1 : -1);
    return { ...c, objective, mainResult, resultLabel, cpr, ctr, cpc, cpm, roas, daily };
  }).sort((a, b) => b.spend - a.spend);
}

// Popup de detalhes de campanha
function CampaignDetailModal({ campaign, onClose }: { campaign: any; onClose: () => void }) {
  const fmt = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtInt = (v: number) => v.toLocaleString("pt-BR");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between">
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">{campaign.platform}</p>
            <h2 className="text-lg font-black text-slate-800 mt-0.5">{campaign.campaign_name}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{campaign.objective}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl font-bold leading-none">×</button>
        </div>
        {/* Totais */}
        <div className="px-6 py-4 grid grid-cols-4 gap-4 border-b border-slate-100">
          {[
            { label: "Investimento", value: `R$ ${fmt(campaign.spend)}` },
            { label: "Impressões",   value: fmtInt(campaign.impressions) },
            { label: "Cliques",      value: fmtInt(campaign.clicks) },
            { label: "CTR",          value: campaign.ctr > 0 ? `${campaign.ctr.toFixed(2)}%` : "—" },
            { label: "CPC",          value: campaign.cpc > 0 ? `R$ ${fmt(campaign.cpc)}` : "—" },
            { label: "CPM",          value: campaign.cpm > 0 ? `R$ ${fmt(campaign.cpm)}` : "—" },
            { label: "Alcance",      value: campaign.reach > 0 ? fmtInt(campaign.reach) : "—" },
            { label: campaign.resultLabel, value: String(campaign.mainResult) },
            { label: "Custo/Result.", value: campaign.cpr > 0 ? `R$ ${fmt(campaign.cpr)}` : "—" },
            { label: "Faturamento",  value: campaign.revenue > 0 ? `R$ ${fmt(campaign.revenue)}` : "—" },
            { label: "ROAS",         value: campaign.roas > 0 ? `${campaign.roas.toFixed(1)}x` : "—" },
          ].map(m => (
            <div key={m.label} className="bg-slate-50 rounded-xl p-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{m.label}</p>
              <p className="text-base font-black text-slate-800 mt-1">{m.value}</p>
            </div>
          ))}
        </div>
        {/* Tabela diária */}
        <div className="flex-1 overflow-auto px-6 py-4">
          <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Resultados por Dia</p>
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="text-slate-400 text-[10px] uppercase font-black tracking-widest border-b border-slate-100">
                <th className="pb-2 pr-4">Data</th>
                <th className="pb-2 pr-4 text-right">Invest.</th>
                <th className="pb-2 pr-4 text-right">Impressões</th>
                <th className="pb-2 pr-4 text-right">Cliques</th>
                <th className="pb-2 pr-4 text-right">CTR</th>
                <th className="pb-2 pr-4 text-right">CPC</th>
                <th className="pb-2 pr-4 text-right">Alcance</th>
                <th className="pb-2 pr-4 text-right">{campaign.resultLabel}</th>
                <th className="pb-2 text-right">Faturamento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {campaign.daily.map((d: any) => {
                const dCtr = d.impressions > 0 ? ((d.clicks / d.impressions) * 100).toFixed(2) : "—";
                const dCpc = d.clicks > 0 ? `R$ ${fmt(d.spend / d.clicks)}` : "—";
                const dResult = campaign.objective_metric_label && d.objective_metric_value > 0
                  ? d.objective_metric_value
                  : d.sales > 0 ? d.sales : d.leads > 0 ? d.leads : d.clicks;
                return (
                  <tr key={d.date} className="hover:bg-slate-50">
                    <td className="py-2 pr-4 text-slate-600 font-medium">{d.date}</td>
                    <td className="py-2 pr-4 text-right text-slate-600">R$ {fmt(d.spend ?? 0)}</td>
                    <td className="py-2 pr-4 text-right text-slate-500">{d.impressions > 0 ? fmtInt(d.impressions) : "—"}</td>
                    <td className="py-2 pr-4 text-right text-slate-500">{d.clicks > 0 ? fmtInt(d.clicks) : "—"}</td>
                    <td className="py-2 pr-4 text-right text-slate-500">{dCtr !== "—" ? `${dCtr}%` : "—"}</td>
                    <td className="py-2 pr-4 text-right text-slate-500">{dCpc}</td>
                    <td className="py-2 pr-4 text-right text-slate-500">{d.reach > 0 ? fmtInt(d.reach) : "—"}</td>
                    <td className="py-2 pr-4 text-right font-bold text-slate-700">{dResult}</td>
                    <td className="py-2 text-right text-slate-600">{d.revenue > 0 ? `R$ ${fmt(d.revenue)}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
const KPI_COLORS = ["#10b981","#2D8CC7","#f59e0b","#a855f7","#f43f5e","#06b6d4","#e879f9","#34d399"];
const DEMO_COLORS   = ["#6366f1","#10b981","#f59e0b","#f43f5e","#2D8CC7","#a855f7"];
const HEATMAP_DAYS  = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const HEATMAP_HOURS = Array.from({ length: 24 }, (_, i) => i);

type Period = "7d" | "30d" | "month" | "90d" | "180d" | "1y" | "custom";

export function ClientPerformanceTab({ organizationId, clientId }: { organizationId: string; clientId: string }) {
  const [period, setPeriod] = useState<Period>("month");
  const [selectedRange, setSelectedRange] = useState<DateRange>(() => getDateRangeFromPreset("month"));
  const [contractStartDate, setContractStartDate] = useState<Date | null>(null);
  const [activeKpiId, setActiveKpiId] = useState<string | null>(null);

  const dateRange = useMemo(() => ({
    from: format(selectedRange.from, "yyyy-MM-dd"),
    to: format(selectedRange.to, "yyyy-MM-dd"),
  }), [selectedRange]);

  useEffect(() => {
    supabase.from("contracts")
      .select("start_date, contract_date, is_dashboard_reference")
      .eq("organization_id", organizationId)
      .eq("client_id", clientId)
      .order("start_date", { ascending: true })
      .then(({ data }) => {
        if (!data || data.length === 0) return;
        const ref = data.find((c: any) => c.is_dashboard_reference) ?? data[0];
        const raw = String(ref.contract_date ?? ref.start_date).substring(0, 10);
        setContractStartDate(startOfMonth(parseISO(raw)));
      });
  }, [organizationId, clientId]);

  const { campaignDataQuery, dailyMetricsQuery } = useClientReports(organizationId, clientId, dateRange);
  const campaigns = useMemo(() => aggregateCampaigns((campaignDataQuery.data ?? []) as any[]), [campaignDataQuery.data]);
  const [campaignFilter, setCampaignFilter] = useState<"Todas" | "meta" | "google">("Todas");
  const filteredCampaigns = useMemo(() =>
    campaignFilter === "Todas" ? campaigns : campaigns.filter((c: any) => c.platform === campaignFilter),
    [campaigns, campaignFilter]
  );
  const [selectedCampaign, setSelectedCampaign] = useState<any>(null);
  const dailyMetrics = (dailyMetricsQuery.data ?? []) as any[];

  // chartData: usa daily_metrics quando disponível; fallback agrega campaign_data por dia
  const chartData = useMemo(() => {
    if (dailyMetrics.length > 0) return dailyMetrics;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const byDay = new Map<string, { date: string; total_spend: number; total_revenue: number; total_leads: number; total_sales: number; total_clicks: number; total_impressions: number }>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const r of (campaignDataQuery.data ?? []) as any[]) {
      const d = r.date as string;
      if (!d) continue;
      if (!byDay.has(d)) byDay.set(d, { date: d, total_spend: 0, total_revenue: 0, total_leads: 0, total_sales: 0, total_clicks: 0, total_impressions: 0 });
      const row = byDay.get(d)!;
      row.total_spend       += r.spend       || 0;
      row.total_revenue     += r.revenue     || 0;
      row.total_leads       += r.leads       || 0;
      row.total_sales       += r.sales       || 0;
      row.total_clicks      += r.clicks      || 0;
      row.total_impressions += r.impressions || 0;
    }
    return Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [dailyMetrics, campaignDataQuery.data]);
  const { data: kpis = [] } = useClientKPIs(organizationId, clientId);
  const { data: kpiHistory = [] } = useClientKPIHistory(organizationId, clientId);
  const kpisArr = (kpis as any[]).filter((k: any) => k.name !== "__lead_manual" && k.name !== "__sale_manual");
  const historyArr = kpiHistory as any[];

  // Busca metadata do cliente para filtrar KPIs no dashboard
  const { data: clientMetadata } = useQuery({
    queryKey: ["client_metadata_dashboard_kpis", clientId],
    queryFn: async () => {
      if (!clientId) return null;
      const { data } = await supabase.from("clients").select("metadata").eq("id", clientId).single();
      return (data?.metadata ?? {}) as Record<string, unknown>;
    },
    enabled: !!clientId,
  });

  const conversationKpis = useClientConversationKpis(organizationId, clientId, dateRange);
  const organic = useOrganicInsights(organizationId, clientId, dateRange);

  const totals = useMemo(() => {
    // Usa daily_metrics quando disponível; fallback para campaign_data quando vazia
    const source = dailyMetrics.length > 0 ? dailyMetrics : null;
    if (source) {
      return source.reduce((acc, curr) => ({
        spend:       acc.spend       + (curr.total_spend       || 0),
        leads:       acc.leads       + (curr.total_leads       || 0),
        sales:       acc.sales       + (curr.total_sales       || 0),
        revenue:     acc.revenue     + (curr.total_revenue     || curr.revenue     || 0),
        impressions: acc.impressions + (curr.total_impressions || curr.impressions || 0),
        clicks:      acc.clicks      + (curr.total_clicks      || curr.clicks      || 0),
      }), { spend: 0, leads: 0, sales: 0, revenue: 0, impressions: 0, clicks: 0 });
    }
    // Fallback: agrega de campaign_data (granularidade por campanha × dia)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return ((campaignDataQuery.data ?? []) as any[]).reduce((acc, curr) => ({
      spend:       acc.spend       + (curr.spend       || 0),
      leads:       acc.leads       + (curr.leads       || 0),
      sales:       acc.sales       + (curr.sales       || 0),
      revenue:     acc.revenue     + (curr.revenue     || 0),
      impressions: acc.impressions + (curr.impressions || 0),
      clicks:      acc.clicks      + (curr.clicks      || 0),
    }), { spend: 0, leads: 0, sales: 0, revenue: 0, impressions: 0, clicks: 0 });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dailyMetrics, campaignDataQuery.data]);

  const roas = totals.spend > 0 ? (totals.revenue / totals.spend).toFixed(1) : "0.0";
  const cpa = totals.sales > 0 ? (totals.spend / totals.sales).toFixed(0) : "0";
  const ctr = totals.impressions > 0 ? ((totals.clicks / totals.impressions) * 100).toFixed(2) : "0.00";
  const cpc = totals.clicks > 0 ? (totals.spend / totals.clicks).toFixed(2) : "0.00";
  const cpm = totals.impressions > 0 ? ((totals.spend / totals.impressions) * 1000).toFixed(2) : "0.00";
  const cpl = totals.leads > 0 ? (totals.spend / totals.leads).toFixed(2) : "0.00";
  const ticketMedio = totals.sales > 0 ? (totals.revenue / totals.sales).toFixed(0) : "0";
  // Se não há leads, usa cliques como denominador (igual ao funil adaptativo)
  const conversionRate = totals.leads > 0
    ? ((totals.sales / totals.leads) * 100).toFixed(1)
    : totals.clicks > 0
      ? ((totals.sales / totals.clicks) * 100).toFixed(1)
      : "0.0";
  const conversionLabel = totals.leads > 0 ? "Leads → Vendas" : totals.clicks > 0 ? "Cliques → Vendas" : "Conversão";

  const fmtVal = (v: number | null | undefined, unit: string) => fmtKpiValue(v, unit);

  // KPI cards — mesmo padrão do public/dashboard
  const kpiCards = useMemo(() => {
    const contractStart = contractStartDate ? startOfMonth(contractStartDate) : null;
    return kpisArr.map((kpi, idx) => {
      const history = historyArr
        .filter((h: any) => h.kpi_id === kpi.id)
        .sort((a: any, b: any) => String(b.month_year).localeCompare(String(a.month_year)));

      const postHistory = contractStart
        ? history.filter((h: any) => !isBefore(startOfMonth(parseISO(String(h.month_year).substring(0, 10))), contractStart))
        : history;
      const preHistory = contractStart
        ? history.filter((h: any) => isBefore(startOfMonth(parseISO(String(h.month_year).substring(0, 10))), contractStart))
        : [];

      if (postHistory.length === 0) {
        return { ...kpi, current: null, prev: null, growth: null, color: KPI_COLORS[idx % KPI_COLORS.length] };
      }

      const currentEntry = postHistory[0];
      const current = currentEntry?.value ?? null;
      let prevEntry = postHistory[1] ?? null;
      if (!prevEntry && preHistory.length > 0) prevEntry = preHistory[0];
      const prev = prevEntry?.value ?? null;
      const growth = current !== null && prev !== null && prev !== 0
        ? ((current - prev) / prev) * 100 : null;
      return { ...kpi, current, prev, growth, color: KPI_COLORS[idx % KPI_COLORS.length] };
    });
  }, [kpisArr, historyArr, contractStartDate]);

  // Filtra pelos IDs selecionados para o dashboard (vazio = exibe todos)
  const visibleKpiCards = useMemo(() => {
    const dashboardKpis = Array.isArray(clientMetadata?.dashboard_kpis)
      ? (clientMetadata.dashboard_kpis as string[]) : [];
    if (dashboardKpis.length === 0) return kpiCards;
    return kpiCards.filter((k: any) => dashboardKpis.includes(k.id));
  }, [kpiCards, clientMetadata]);

  // Sparkline (6 meses) por KPI
  const kpiSparkline = useMemo(() => {
    const monthKeys = Array.from({ length: 6 }).map((_, i) => format(subMonths(new Date(), i), "yyyy-MM")).reverse();
    const byKpi = new Map<string, { month: string; value: number }[]>();
    for (const kpi of kpisArr) {
      byKpi.set(kpi.id, monthKeys.map(mk => ({
        month: mk,
        value: historyArr.find(h => h.kpi_id === kpi.id && String(h.month_year).startsWith(mk))?.value ?? 0,
      })));
    }
    return byKpi;
  }, [kpisArr, historyArr]);

  // Evolução longo prazo (12 meses, pre/post contract)
  const selectedKpi = kpisArr.find(k => k.id === (activeKpiId ?? kpisArr[0]?.id)) ?? kpisArr[0];
  const selectedColor = selectedKpi ? KPI_COLORS[kpisArr.indexOf(selectedKpi) % KPI_COLORS.length] : "#2D8CC7";

  const longTermData = useMemo(() => {
    const contractStart = contractStartDate ? startOfMonth(contractStartDate) : null;
    return Array.from({ length: 12 }).map((_, i) => {
      const month = startOfMonth(subMonths(new Date(), 11 - i));
      const monthStr = format(month, "yyyy-MM");
      const isVigencia = contractStart ? !isBefore(month, contractStart) : false;
      const point: any = { name: format(month, "MMM/yy", { locale: ptBR }), isVigencia };
      kpisArr.forEach(kpi => {
        const h = historyArr.find((h: any) => h.kpi_id === kpi.id && String(h.month_year).substring(0, 7) === monthStr);
        point[kpi.name] = h ? h.value : null;
      });
      return point;
    });
  }, [kpisArr, historyArr, contractStartDate]);

  // Impacto da parceria — dois cards para faturamento, um para os demais
  const partnershipImpact = usePartnershipImpact(kpisArr, historyArr, contractStartDate);

  // Comparativo de performance — mesmo padrão do public/dashboard
  const perfRows = useMemo(() => {
    const contractStart = contractStartDate ? startOfMonth(contractStartDate) : null;
    const fmtRow = (v: number, unit: string) => fmtKpiValue(v, unit);
    return kpisArr.map(kpi => {
      const all = historyArr
        .filter((h: any) => h.kpi_id === kpi.id)
        .sort((a: any, b: any) => String(b.month_year).localeCompare(String(a.month_year)));
      const postHistory = contractStart
        ? all.filter((h: any) => !isBefore(startOfMonth(parseISO(String(h.month_year).substring(0, 10))), contractStart))
        : all;
      const preHistory = contractStart
        ? all.filter((h: any) => isBefore(startOfMonth(parseISO(String(h.month_year).substring(0, 10))), contractStart))
        : [];
      const preLast12 = preHistory.slice(0, 12);
      const preAvg = preLast12.length > 0 ? preLast12.reduce((a: number, h: any) => a + Number(h.value), 0) / preLast12.length : null;
      const postLast12 = postHistory.slice(0, 12);
      const postAvg = postLast12.length > 0 ? postLast12.reduce((a: number, h: any) => a + Number(h.value), 0) / postLast12.length : null;
      const displayCurrent = postAvg ?? postHistory[0]?.value ?? null;
      const target = kpi.target_value ?? null;
      const vsAvg = displayCurrent !== null && preAvg !== null && preAvg !== 0 ? ((displayCurrent - preAvg) / preAvg) * 100 : null;
      const pctMeta = displayCurrent !== null && target !== null && target !== 0 ? (displayCurrent / target) * 100 : null;
      const lower = isLowerBetter(kpi.name);
      let status = "Sem dados";
      if (displayCurrent !== null) {
        if (pctMeta !== null && (lower ? pctMeta <= 100 : pctMeta >= 100)) status = "Meta atingida";
        else if (pctMeta !== null && (lower ? pctMeta <= 105 : pctMeta >= 90)) status = "Próximo da meta";
        else if (vsAvg !== null && (lower ? vsAvg <= -5 : vsAvg >= 5)) status = "Acima da média";
        else if (vsAvg !== null && (lower ? vsAvg >= 5 : vsAvg <= -5)) status = "Abaixo da média";
        else if (vsAvg !== null) status = "Na média";
      }
      return { kpi, current: displayCurrent, preAvg, target, vsAvg, pctMeta, status, fmt: fmtRow };
    });
  }, [kpisArr, historyArr, contractStartDate]);

  // Consolidado mensal (12 meses)
  const consolidadoMonths = useMemo(() =>
    Array.from({ length: 12 }).map((_, i) => subMonths(new Date(), 11 - i)), []);

  const isLoading = dailyMetricsQuery.isLoading;

  const { aggregated: demographics, hasData: hasDemographicsData } =
    useCampaignDemographics(organizationId, clientId, dateRange);

  if (isLoading) return (
    <div className="flex items-center justify-center p-12">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );

  return (
    <TooltipProvider>
      <div className="space-y-6 animate-in fade-in duration-500">

        {/* ── FILTRO DE PERÍODO ── */}
        <div className="flex flex-wrap items-center gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-violet-500" />
            <span className="text-xs font-black uppercase tracking-widest text-violet-600">Período</span>
          </div>
          <PeriodSelector
            initialPreset={period}
            options={PERFORMANCE_PERIOD_OPTIONS}
            onChange={(range, preset) => {
              setSelectedRange(range);
              setPeriod(preset as Period);
            }}
          />
          <div className="ml-auto text-[10px] font-bold text-slate-400 uppercase tracking-widest">
            {format(new Date(dateRange.from), "dd/MM/yyyy")} — {format(new Date(dateRange.to), "dd/MM/yyyy")}
          </div>
        </div>

        <Tabs defaultValue="anuncios" className="w-full">
          <TabsList className="flex flex-wrap h-auto gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 w-fit">
            <TabsTrigger
              value="anuncios"
              className="flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-bold data-[state=active]:bg-white data-[state=active]:text-violet-700 data-[state=active]:shadow-sm data-[state=active]:border data-[state=active]:border-slate-200 text-slate-500"
            >
              <BarChart3 className="h-4 w-4" /> Anúncios
            </TabsTrigger>
            <TabsTrigger
              value="organico"
              className="flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-bold data-[state=active]:bg-white data-[state=active]:text-[#2D8CC7] data-[state=active]:shadow-sm data-[state=active]:border data-[state=active]:border-slate-200 text-slate-500"
            >
              <TrendingUp className="h-4 w-4" /> Orgânico
            </TabsTrigger>
            <TabsTrigger
              value="atendimento"
              className="flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-bold data-[state=active]:bg-white data-[state=active]:text-emerald-700 data-[state=active]:shadow-sm data-[state=active]:border data-[state=active]:border-slate-200 text-slate-500"
            >
              <MessageCircle className="h-4 w-4" /> Atendimento
            </TabsTrigger>
          </TabsList>

        {/* ── ABA: ANÚNCIOS (performance) ── */}
        <TabsContent value="anuncios" className="space-y-8 mt-6">
        <div className="space-y-8">

        {/* ── 1. MÉTRICAS DE CAMPANHA ── */}
        <div>
          <SectionTitle icon={<DollarSign className="h-4 w-4 text-blue-500" />} label="Métricas de Campanha" />
          <div className={`grid gap-4 mt-3 ${totals.leads > 0 ? "grid-cols-2 md:grid-cols-3 lg:grid-cols-6" : "grid-cols-2 md:grid-cols-3 lg:grid-cols-5"}`}>
            <MetricCard label="Investimento" value={`R$ ${totals.spend.toLocaleString("pt-BR")}`} icon={<DollarSign className="h-5 w-5 text-blue-500" />} info="Valor total investido em mídia paga no período selecionado." />
            {totals.leads > 0 && (
              <MetricCard label="Leads" value={totals.leads} icon={<Users className="h-5 w-5 text-indigo-500" />} info="Total de leads gerados pelas campanhas no período." />
            )}
            <MetricCard label="Vendas" value={totals.sales} icon={<Target className="h-5 w-5 text-emerald-500" />} info="Total de vendas atribuídas às campanhas no período." />
            <MetricCard label="Conversão" value={`${conversionRate}%`} icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />} info={`Taxa de conversão: ${conversionLabel}.`} />
            <MetricCard label="Faturamento Est." value={`R$ ${totals.revenue.toLocaleString("pt-BR")}`} icon={<TrendingUp className="h-5 w-5 text-white" />} info="Receita estimada gerada pelas vendas atribuídas às campanhas." highlight />
            <MetricCard label="ROAS" value={`${roas}x`} icon={<PieChartIcon className="h-5 w-5 text-orange-500" />} info="Retorno sobre investimento em anúncios (faturamento ÷ investimento)." />
          </div>
        </div>

        {/* ── 2. EVOLUÇÃO DIÁRIA + FUNIL ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          <Card className="lg:col-span-2 border-none shadow-sm ring-1 ring-slate-200 flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between shrink-0">
              <div>
                <CardTitle className="text-base font-bold text-slate-800">Evolução Diária</CardTitle>
                <p className="text-xs text-slate-500 mt-1">Investimento vs Faturamento vs Leads</p>
              </div>
              <InfoTooltip text="Acompanhe dia a dia a evolução do investimento, faturamento estimado e volume de leads. Identifique picos de performance e o impacto de ajustes nas campanhas." />
            </CardHeader>
            <CardContent className="flex-1 min-h-[380px] pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="gRev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.15} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gSpend" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2D8CC7" stopOpacity={0.15} />
                      <stop offset="95%" stopColor="#2D8CC7" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 11 }}
                    tickFormatter={s => format(new Date(String(s)), "dd/MM")} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px", boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }} itemStyle={{ color: "#1e293b", fontSize: "12px", fontWeight: "bold" }} labelStyle={{ color: "#64748b", fontSize: "11px" }} />
                  <Legend verticalAlign="top" align="right" height={36} iconType="circle" />
                  <Area type="monotone" dataKey="total_revenue" name="Faturamento Est. (R$)" stroke="#10b981" strokeWidth={3} fillOpacity={1} fill="url(#gRev)" />
                  <Area type="monotone" dataKey="total_spend" name="Investimento (R$)" stroke="#2D8CC7" strokeWidth={3} fillOpacity={1} fill="url(#gSpend)" />
                  <Line type="monotone" dataKey="total_leads" name="Leads" stroke="#6366f1" strokeWidth={2} dot={{ r: 3 }} />
                </AreaChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm ring-1 ring-slate-200 flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between shrink-0">
              <CardTitle className="text-base font-bold text-slate-800">Funil de Conversão</CardTitle>
              <InfoTooltip text="Visualize como os usuários avançam em cada etapa da jornada: de impressões até vendas. As taxas entre etapas revelam onde há maior perda e onde focar otimizações." />
            </CardHeader>
            <CardContent className="flex-1 flex flex-col justify-center pt-2">
              <ModernFunnel textVariant="white" steps={(() => {
                const hasLeads = totals.leads > 0;
                const steps = hasLeads ? [
                  { label: "Impressões",  value: totals.impressions.toLocaleString("pt-BR"), color: "bg-[#2b3a4a] dark:bg-slate-700", percentage: ((totals.clicks / (totals.impressions || 1)) * 100).toFixed(1) + "%", rateLabel: "CTR" },
                  { label: "Cliques",     value: totals.clicks.toLocaleString("pt-BR"),       color: "bg-[#1e4d7b] dark:bg-blue-900",   percentage: ((totals.leads / (totals.clicks || 1)) * 100).toFixed(1) + "%", rateLabel: "TX. CONV." },
                  { label: "Leads",       value: totals.leads,                                color: "bg-[#2d4e8a] dark:bg-indigo-900",  percentage: ((totals.sales / (totals.leads || 1)) * 100).toFixed(1) + "%", rateLabel: "TX. FECH." },
                  { label: "Vendas",      value: totals.sales,                                color: "bg-[#1a6b5a] dark:bg-emerald-900" },
                ] : [
                  { label: "Impressões",  value: totals.impressions.toLocaleString("pt-BR"), color: "bg-[#2b3a4a] dark:bg-slate-700", percentage: ((totals.clicks / (totals.impressions || 1)) * 100).toFixed(1) + "%", rateLabel: "CTR" },
                  { label: "Cliques",     value: totals.clicks.toLocaleString("pt-BR"),       color: "bg-[#1e4d7b] dark:bg-blue-900",   percentage: ((totals.sales / (totals.clicks || 1)) * 100).toFixed(1) + "%", rateLabel: "TX. CONV." },
                  { label: "Vendas",      value: totals.sales,                                color: "bg-[#1a6b5a] dark:bg-emerald-900" },
                ];
                // marca o último como isLast
                steps[steps.length - 1] = { ...steps[steps.length - 1], isLast: true } as typeof steps[0];
                return steps;
              })()} />
              <div className="mt-6 pt-5 border-t border-slate-100 text-center">
                <p className="text-slate-400 text-[10px] uppercase font-black tracking-widest">Faturamento Estimado</p>
                <p className="text-2xl font-black text-emerald-600 mt-1">R$ {totals.revenue.toLocaleString("pt-BR")}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ── 3. EFICIÊNCIA DO TRÁFEGO ── */}
        <div>
          <SectionTitle icon={<MousePointer2 className="h-4 w-4 text-indigo-500" />} label="Eficiência do Tráfego" />
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mt-3">
            <MetricCard label="CTR" value={`${ctr}%`} icon={<MousePointer2 className="h-5 w-5 text-blue-500" />} info="Taxa de clique (CTR). Fórmula: cliques ÷ impressões × 100. Indica o quão atrativo é o anúncio para o público." />
            <MetricCard label="CPC" value={`R$ ${Number(cpc).toLocaleString("pt-BR")}`} icon={<ArrowDown className="h-5 w-5 text-emerald-500" />} info="Custo por clique (CPC). Fórmula: investimento ÷ cliques. Quanto menor, mais eficiente o tráfego gerado." />
            <MetricCard label="CPM" value={`R$ ${Number(cpm).toLocaleString("pt-BR")}`} icon={<Activity className="h-5 w-5 text-orange-500" />} info="Custo por mil impressões (CPM). Fórmula: investimento ÷ impressões × 1000. Mede o custo de alcance." />
            <MetricCard label="CPL" value={`R$ ${Number(cpl).toLocaleString("pt-BR")}`} icon={<Users className="h-5 w-5 text-purple-500" />} info="Custo por lead (CPL). Fórmula: investimento ÷ leads. Quanto menor, mais eficiente a geração de leads." />
            <MetricCard label="CPA" value={`R$ ${cpa}`} icon={<Zap className="h-5 w-5 text-slate-600" />} info="Custo por aquisição (CPA). Fórmula: investimento ÷ vendas. Indica o custo médio para fechar uma venda." />
            <MetricCard label="Ticket Médio" value={`R$ ${Number(ticketMedio).toLocaleString("pt-BR")}`} icon={<TrendingUp className="h-5 w-5 text-emerald-600" />} info="Ticket médio estimado. Fórmula: faturamento ÷ vendas. Valor médio gerado por cada venda fechada." />
          </div>
        </div>

        {/* ── 4. TOP CAMPANHAS ── */}
        <Card className="border-none shadow-sm ring-1 ring-slate-200">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base font-bold text-slate-800">Top Campanhas do Período</CardTitle>
            <div className="flex items-center gap-2">
              {(["Todas", "meta", "google"] as const).map(f => (
                <button
                  key={f}
                  onClick={() => setCampaignFilter(f)}
                  className={cn(
                    "px-3 py-1 rounded-full text-[11px] font-bold transition-colors",
                    campaignFilter === f
                      ? "bg-slate-800 text-white"
                      : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                  )}
                >
                  {f === "Todas" ? "Todas" : f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
              <InfoTooltip text="Ranking das campanhas com maior volume de resultado no período. Compare eficiência entre campanhas e plataformas — identifique quais geram melhor ROAS e menor custo por aquisição." />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {selectedCampaign && <CampaignDetailModal campaign={selectedCampaign} onClose={() => setSelectedCampaign(null)} />}
            <div className="overflow-x-auto scrollbar-light">
              <div className="overflow-y-auto scrollbar-light" style={{ maxHeight: "336px" }}>
                <table className="text-left border-collapse whitespace-nowrap" style={{ minWidth: "1300px", width: "100%" }}>
                  <thead className="sticky top-0 bg-white z-10">
                    <tr className="text-slate-400 text-[10px] uppercase font-black tracking-widest border-b border-slate-100">
                      <th className="px-4 py-3 w-20">Plat.</th>
                      <th className="px-4 py-3 min-w-[350px]">Campanha</th>
                      <th className="px-4 py-3 text-right w-32">Investimento</th>
                      <th className="px-4 py-3 text-center w-32">Resultado</th>
                      <th className="px-4 py-3 text-right w-32">Custo/Result.</th>
                      <th className="px-4 py-3 text-right w-28">Faturamento</th>
                      <th className="px-4 py-3 text-right w-20">ROAS</th>
                      <th className="px-4 py-3 text-right w-28">Impressões</th>
                      <th className="px-4 py-3 text-right w-24">Cliques</th>
                      <th className="px-4 py-3 text-right w-20">CTR</th>
                      <th className="px-4 py-3 text-right w-24">CPC</th>
                      <th className="px-4 py-3 text-right w-24">CPM</th>
                      <th className="px-4 py-3 text-right w-24">Alcance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {filteredCampaigns.length === 0 ? (
                      <tr><td colSpan={13} className="py-10 text-center text-slate-400 text-sm italic">Sem dados de campanhas para este período.</td></tr>
                    ) : filteredCampaigns.map((c: any) => (
                      <tr key={`${c.platform}-${c.campaign_name}`} className="hover:bg-slate-50 transition-colors cursor-pointer" onClick={() => setSelectedCampaign(c)}>
                        <td className="px-4 py-3 text-slate-500 font-bold text-xs w-20">{c.platform}</td>
                        <td className="px-4 py-3 min-w-[350px] whitespace-normal">
                          <div className="font-bold text-slate-800 text-sm hover:text-blue-600 transition-colors">{c.campaign_name}</div>
                          <div className="text-[10px] font-normal text-slate-400 uppercase tracking-wide mt-0.5">{c.objective}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600 text-right text-sm w-32 font-medium">R$ {c.spend.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
                        <td className="px-4 py-3 text-center w-32">
                          <div className="font-black text-slate-800 text-sm">{c.mainResult.toLocaleString("pt-BR")}</div>
                          <div className="text-[10px] font-normal text-slate-400">{c.resultLabel}</div>
                        </td>
                        <td className="px-4 py-3 text-right text-sm w-32 font-medium text-slate-600">{c.cpr > 0 ? `R$ ${c.cpr.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</td>
                        <td className="px-4 py-3 text-right text-sm w-28 font-medium text-slate-600">{c.revenue > 0 ? `R$ ${c.revenue.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "—"}</td>
                        <td className="px-4 py-3 text-right w-20">
                          <span className={cn("font-black px-2 py-1 rounded text-xs", c.roas >= 4 ? "bg-emerald-500/10 text-emerald-600" : "bg-orange-500/10 text-orange-500")}>
                            {c.roas > 0 ? `${c.roas.toFixed(1)}x` : "0.0x"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-sm w-28 text-slate-500">{c.impressions > 0 ? c.impressions.toLocaleString("pt-BR") : "—"}</td>
                        <td className="px-4 py-3 text-right text-sm w-24 text-slate-500">{c.clicks > 0 ? c.clicks.toLocaleString("pt-BR") : "—"}</td>
                        <td className="px-4 py-3 text-right text-sm w-20">
                          <span className={cn("font-bold", c.ctr >= 2 ? "text-emerald-600" : c.ctr >= 1 ? "text-slate-600" : c.ctr > 0 ? "text-orange-500" : "text-slate-400")}>
                            {c.ctr > 0 ? `${c.ctr.toFixed(2)}%` : "—"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-sm w-24 text-slate-500">{c.cpc > 0 ? `R$ ${c.cpc.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</td>
                        <td className="px-4 py-3 text-right text-sm w-24 text-slate-500">{c.cpm > 0 ? `R$ ${c.cpm.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</td>
                        <td className="px-4 py-3 text-right text-sm w-24 text-slate-500">{c.reach > 0 ? c.reach.toLocaleString("pt-BR") : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── 5. IMPACTO DA PARCERIA ── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <SectionTitle icon={<Activity className="h-4 w-4 text-emerald-500" />} label="Impacto da Parceria" />
            <InfoTooltip text="Comparação entre a média dos indicadores antes e depois do início do contrato com a agência. O percentual mostra o crescimento (ou redução) médio após a parceria." />
          </div>
          {partnershipImpact.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 gap-3 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              <Activity className="h-8 w-8 opacity-20" />
              <p className="text-sm text-center">Dados insuficientes para calcular o impacto.<br />São necessários registros antes e após o início do contrato.</p>
            </div>
          ) : (
            <HorizontalScroll>
              {partnershipImpact.map((item) => {
                const isPositive = isLowerBetterImpact(item.kpiName)
                  ? (item.growth ?? 0) <= 0
                  : (item.growth ?? 0) >= 0;
                return (
                  <div key={item.id} className="flex-none min-w-[325px] bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[10px] uppercase font-black tracking-widest text-slate-500">{item.label}</p>
                        <p className="text-[9px] text-slate-400 mt-0.5">{item.subtitle}</p>
                      </div>
                      <InfoTooltip text={`${item.label}: ${item.subtitle}`} />
                    </div>
                    <div className="flex items-end justify-between gap-4">
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase">Antes</p>
                        <p className="text-lg font-black text-slate-400">{fmtImpact(item.pre, item.unit)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-bold text-slate-500 uppercase">
                          {item.type === "ultimo_mes" ? "Último Mês" : "Atual"}
                        </p>
                        <p className="text-2xl font-black text-slate-900">{fmtImpact(item.post, item.unit)}</p>
                      </div>
                    </div>
                    {item.growth !== null && (
                      <div className={cn("inline-flex items-center gap-1 text-[11px] font-black px-2.5 py-1 rounded-full",
                        isPositive ? "bg-emerald-500/10 text-emerald-600" : "bg-red-500/10 text-red-500"
                      )}>
                        {(item.growth ?? 0) >= 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                        {Math.abs(item.growth ?? 0).toFixed(1)}% vs antes
                      </div>
                    )}
                  </div>
                );
              })}
            </HorizontalScroll>
          )}
        </div>

        {/* ── 6. INDICADORES DE NEGÓCIO (KPIs manuais) ── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <SectionTitle icon={<Briefcase className="h-4 w-4 text-violet-500" />} label="Indicadores de Negócio" />
            <InfoTooltip text="Indicadores-chave registrados manualmente pela equipe. Cada card exibe o valor do mês atual e a variação percentual em relação ao mês anterior (MoM)." />
          </div>
          {kpisArr.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              <BarChart3 className="h-10 w-10 opacity-20" />
              <p className="text-sm text-center">Nenhum indicador cadastrado ainda.<br />Configure os KPIs na aba de configurações do cliente.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
              {visibleKpiCards.map(kpi => (
                <Card key={kpi.id} className="border-none shadow-sm ring-1 ring-slate-200 overflow-hidden">
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="h-8 w-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: kpi.color + "18" }}>
                        <BarChart3 className="h-4 w-4" style={{ color: kpi.color }} />
                      </div>
                      <div className="flex items-center gap-2">
                        {kpi.growth !== null && (
                          <div className={cn("flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded",
                            (isLowerBetter(kpi.name) ? kpi.growth <= 0 : kpi.growth >= 0)
                              ? "bg-emerald-500/10 text-emerald-600" : "bg-red-500/10 text-red-500"
                          )}>
                            {kpi.growth >= 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                            {Math.abs(kpi.growth).toFixed(0)}%
                          </div>
                        )}
                        <InfoTooltip text={`${kpi.name}: valor do mês atual com variação percentual em relação ao mês anterior. O mini-gráfico mostra a tendência dos últimos 6 meses.`} />
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-black tracking-widest text-slate-500">{kpi.name}</p>
                      <p className="text-2xl font-black text-slate-900 mt-1">
                        {kpi.current !== null ? fmtVal(kpi.current, kpi.unit) : <span className="text-slate-300">—</span>}
                      </p>
                      {kpi.prev !== null ? (
                        <p className="text-[10px] text-slate-400 mt-1">Anterior: <span className="font-bold">{fmtVal(kpi.prev, kpi.unit)}</span></p>
                      ) : (
                        <p className="text-[10px] text-slate-300 mt-1">Mês atual vs anterior</p>
                      )}
                    </div>
                    <div className="h-10">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={kpiSparkline.get(kpi.id) ?? []}>
                          <Line type="monotone" dataKey="value" stroke={kpi.color} strokeWidth={2} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* ── 6. EVOLUÇÃO DE LONGO PRAZO ── */}
        <Card className="border-none shadow-sm ring-1 ring-slate-200">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold text-slate-800">Evolução de Longo Prazo</CardTitle>
                <InfoTooltip text="Histórico de 12 meses do indicador selecionado. Barras cinzas representam o período anterior ao contrato; barras coloridas representam o período de parceria ativa com a agência." />
              </div>
              <p className="text-xs text-slate-500 mt-1">12 meses — histórico anterior vs parceria ativa</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">
              {kpisArr.map((kpi, idx) => (
                <button key={kpi.id}
                  onClick={() => setActiveKpiId(kpi.id)}
                  className={cn("text-[10px] font-black px-3 py-1.5 rounded-full border transition-all",
                    (activeKpiId ?? kpisArr[0]?.id) === kpi.id
                      ? "text-white border-transparent shadow-sm"
                      : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
                  )}
                  style={(activeKpiId ?? kpisArr[0]?.id) === kpi.id ? { backgroundColor: KPI_COLORS[idx % KPI_COLORS.length], borderColor: KPI_COLORS[idx % KPI_COLORS.length] } : {}}
                >
                  {kpi.name}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {kpisArr.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-slate-400 text-sm">Nenhum KPI cadastrado.</div>
            ) : (
              <>
                <div className="flex items-center gap-4 mb-4">
                  <div className="flex items-center gap-1.5">
                    <div className="h-3 w-3 rounded-sm bg-slate-300" />
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Histórico Anterior</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="h-3 w-3 rounded-sm" style={{ backgroundColor: selectedColor }} />
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Parceria Ativa</span>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={longTermData} barSize={28}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#1e293b", border: "1px solid #334155", borderRadius: "10px", boxShadow: "0 4px 12px rgba(0,0,0,0.2)" }}
                      itemStyle={{ color: "#fff", fontSize: "12px", fontWeight: "bold" }}
                      labelStyle={{ color: "#a855f7", fontSize: "11px", fontWeight: "bold" }}
                      cursor={{ fill: "rgba(148,163,184,0.08)" }}
                    />
                    {selectedKpi && (
                      <Bar dataKey={selectedKpi.name} radius={[4, 4, 0, 0]}>
                        {longTermData.map((entry, idx) => (
                          <Cell key={idx} fill={entry.isVigencia ? selectedColor : "#cbd5e1"} />
                        ))}
                      </Bar>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </>
            )}
          </CardContent>
        </Card>

        {/* ── 5. INDICADORES DE NEGÓCIO (KPIs manuais) ── */}
        <Card className="border-none shadow-sm ring-1 ring-slate-200 overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base font-bold text-slate-800">Comparativo de Performance</CardTitle>
              <InfoTooltip text="Comparação do valor atual de cada KPI com a média histórica e a meta definida. O status indica se o indicador está acima, na média ou abaixo do esperado." />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {perfRows.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-sm">Nenhum KPI cadastrado para comparar.</div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50">
                      <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500">Indicador</TableHead>
                      <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 text-center">Atual</TableHead>
                      <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 text-center">Média Hist.</TableHead>
                      <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 text-center">Meta</TableHead>
                      <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 text-center">vs Média</TableHead>
                      <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 text-center">% Meta</TableHead>
                      <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 text-center">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {perfRows.map(({ kpi, current, preAvg, target, vsAvg, pctMeta, status, fmt }) => {
                      const statusColor = status === "Meta atingida" ? "bg-emerald-500/10 text-emerald-600"
                        : status === "Próximo da meta" ? "bg-blue-500/10 text-blue-600"
                        : status === "Acima da média" ? "bg-violet-500/10 text-violet-600"
                        : status === "Abaixo da média" ? "bg-red-500/10 text-red-500"
                        : status === "Na média" ? "bg-slate-100 text-slate-500"
                        : "bg-slate-100 text-slate-400";
                      return (
                        <TableRow key={kpi.id} className="hover:bg-slate-50">
                          <TableCell className="font-bold text-slate-800">{kpi.name}</TableCell>
                          <TableCell className="text-center font-bold text-slate-700">{current !== null ? fmt(current, kpi.unit) : "—"}</TableCell>
                          <TableCell className="text-center text-slate-500">{preAvg !== null ? fmt(preAvg, kpi.unit) : "—"}</TableCell>
                          <TableCell className="text-center text-slate-500">{target !== null ? fmt(target, kpi.unit) : "—"}</TableCell>
                          <TableCell className="text-center">
                            {vsAvg !== null ? (
                              <span className={cn("text-xs font-bold", vsAvg >= 0 ? "text-emerald-600" : "text-red-500")}>
                                {vsAvg >= 0 ? "+" : ""}{vsAvg.toFixed(1)}%
                              </span>
                            ) : "—"}
                          </TableCell>
                          <TableCell className="text-center">
                            {pctMeta !== null ? (
                              <span className={cn("text-xs font-bold", pctMeta >= 100 ? "text-emerald-600" : "text-orange-500")}>
                                {pctMeta.toFixed(0)}%
                              </span>
                            ) : "—"}
                          </TableCell>
                          <TableCell className="text-center">
                            <span className={cn("text-[10px] font-black px-2 py-1 rounded-full", statusColor)}>{status}</span>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ── 9. CONSOLIDADO MENSAL ── */}
        {kpisArr.length > 0 && (
          <Card className="border-none shadow-sm ring-1 ring-slate-200 overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base font-bold text-slate-800">Consolidado Mensal (12 meses)</CardTitle>
              <InfoTooltip text="Tabela com os valores registrados de cada KPI nos últimos 12 meses. Permite acompanhar a evolução histórica de todos os indicadores em uma visão consolidada." />
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto scrollbar-thin scrollbar-thumb-slate-200 scrollbar-track-transparent">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50">
                      <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 min-w-[200px] sticky left-0 bg-slate-50 z-10 pr-6">Indicador</TableHead>
                      {consolidadoMonths.map(m => (
                        <TableHead key={m.toISOString()} className="text-center font-black text-[10px] uppercase tracking-widest text-slate-500 min-w-[130px] px-6">
                          {format(m, "MMM/yy", { locale: ptBR })}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {kpisArr.map(kpi => (
                      <TableRow key={kpi.id} className="group hover:bg-violet-50 transition-colors">
                        <TableCell className="font-bold text-slate-800 sticky left-0 bg-white group-hover:bg-violet-50 z-10 border-r border-slate-100 transition-colors">{kpi.name}</TableCell>
                        {consolidadoMonths.map(m => {
                          const mk = format(m, "yyyy-MM");
                          const v = historyArr.find(h => h.kpi_id === kpi.id && String(h.month_year).startsWith(mk))?.value;
                          return (
                            <TableCell key={mk} className="text-center text-slate-600 text-sm px-6 whitespace-nowrap group-hover:text-slate-900 transition-colors">
                              {v !== undefined ? fmtVal(v, kpi.unit) : <span className="text-slate-300">—</span>}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── AUDIÊNCIA & DEMOGRÁFICOS ── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <SectionTitle icon={<Users className="h-4 w-4 text-indigo-500" />} label="Audiência & Demográficos" />
            <InfoTooltip text="Dados demográficos agregados das campanhas: faixa etária, gênero, dispositivo, localização e mapa de calor de engajamento por dia/hora. Quando não há dados de hora, o heatmap é estimado distribuindo os cliques do dia pelas horas comerciais (8h–20h)." />
          </div>

          {!hasDemographicsData ? (
            <div className="flex flex-col items-center justify-center py-10 gap-3 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              <Users className="h-8 w-8 opacity-20" />
              <p className="text-sm text-center">Sem dados demográficos para o período selecionado.</p>
            </div>
          ) : (
            <div className="space-y-6">

              {/* Row 1: Age bar chart + Gender donut + Device donut */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                {/* Age bar chart */}
                <Card className="lg:col-span-1 border-none shadow-sm ring-1 ring-slate-200">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-bold text-slate-700">Faixa Etária</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {demographics.byAge.length === 0 || demographics.byAge.every(r => r.impressions === 0) ? (
                      <div className="flex flex-col items-center justify-center h-[220px] text-slate-400 gap-2">
                        <BarChart3 className="h-6 w-6 opacity-30" />
                        <p className="text-xs italic">Sem dados de faixa etária.</p>
                      </div>
                    ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart
                        data={demographics.byAge}
                        layout="vertical"
                        margin={{ top: 0, right: 16, left: 8, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                        <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 11 }} />
                        <YAxis type="category" dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#64748b", fontSize: 11 }} width={72} />
                        <Tooltip
                          contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px" }}
                          itemStyle={{ color: "#1e293b", fontSize: "12px", fontWeight: "bold" }}
                        />
                        <Bar dataKey="impressions" name="Impressões" fill="#6366f1" radius={[0, 4, 4, 0]} />
                        <Bar dataKey="clicks" name="Cliques" fill="#10b981" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>

                {/* Gender donut */}
                <Card className="border-none shadow-sm ring-1 ring-slate-200">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-bold text-slate-700">Gênero</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col items-center">
                    {demographics.byGender.length === 0 || demographics.byGender.every(g => g.value === 0) ? (
                      <div className="flex flex-col items-center justify-center h-[160px] text-slate-400 gap-2">
                        <PieChart className="h-6 w-6 opacity-30" />
                        <p className="text-xs italic">Sem dados de gênero.</p>
                      </div>
                    ) : (
                    <ResponsiveContainer width="100%" height={160}>
                      <PieChart>
                        <Pie data={demographics.byGender} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={3}>
                          {demographics.byGender.map((_e, idx) => (
                            <Cell key={idx} fill={DEMO_COLORS[idx % DEMO_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px" }} itemStyle={{ color: "#1e293b", fontSize: "12px", fontWeight: "bold" }} formatter={(value: number) => [value.toLocaleString("pt-BR"), "Impressões"]} />
                      </PieChart>
                    </ResponsiveContainer>
                    )}
                    <div className="flex flex-wrap justify-center gap-3 mt-2">
                      {demographics.byGender.map((g, idx) => (
                        <div key={g.label} className="flex items-center gap-1.5">
                          <div className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: DEMO_COLORS[idx % DEMO_COLORS.length] }} />
                          <span className="text-[11px] font-bold text-slate-600">{g.label}</span>
                          <span className="text-[11px] text-slate-400">{g.value.toLocaleString("pt-BR")}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* Device donut */}
                <Card className="border-none shadow-sm ring-1 ring-slate-200">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-bold text-slate-700">Dispositivo</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col items-center">
                    {demographics.byDevice.length === 0 || demographics.byDevice.every(d => d.value === 0) ? (
                      <div className="flex flex-col items-center justify-center h-[160px] text-slate-400 gap-2">
                        <PieChart className="h-6 w-6 opacity-30" />
                        <p className="text-xs italic">Sem dados de dispositivo.</p>
                      </div>
                    ) : (
                    <ResponsiveContainer width="100%" height={160}>
                      <PieChart>
                        <Pie data={demographics.byDevice} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={3}>
                          {demographics.byDevice.map((_e, idx) => (
                            <Cell key={idx} fill={DEMO_COLORS[idx % DEMO_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px" }} itemStyle={{ color: "#1e293b", fontSize: "12px", fontWeight: "bold" }} formatter={(value: number) => [value.toLocaleString("pt-BR"), "Impressões"]} />
                      </PieChart>
                    </ResponsiveContainer>
                    )}
                    <div className="flex flex-wrap justify-center gap-3 mt-2">
                      {demographics.byDevice.map((d, idx) => (
                        <div key={d.label} className="flex items-center gap-1.5">
                          <div className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: DEMO_COLORS[idx % DEMO_COLORS.length] }} />
                          <span className="text-[11px] font-bold text-slate-600">{d.label}</span>
                          <span className="text-[11px] text-slate-400">{d.value.toLocaleString("pt-BR")}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Row 2: Location table + Heatmap */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

                {/* Location top-10 table */}
                <Card className="border-none shadow-sm ring-1 ring-slate-200">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-bold text-slate-700">Top 10 Localidades</CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="overflow-auto" style={{ maxHeight: "280px" }}>
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-slate-50">
                            <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500">Cidade</TableHead>
                            <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500">Estado</TableHead>
                            <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 text-right">Cliques</TableHead>
                            <TableHead className="font-black text-[10px] uppercase tracking-widest text-slate-500 text-right">Conversões</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {demographics.byLocation.slice(0, 10).map((loc, idx) => (
                            <TableRow key={idx} className="hover:bg-slate-50">
                              <TableCell className="font-bold text-slate-700 text-sm">{loc.city || "—"}</TableCell>
                              <TableCell className="text-slate-500 text-sm">{loc.state || "—"}</TableCell>
                              <TableCell className="text-right text-slate-600 text-sm font-medium">{loc.clicks.toLocaleString("pt-BR")}</TableCell>
                              <TableCell className="text-right text-slate-600 text-sm font-medium">{loc.conversions.toLocaleString("pt-BR")}</TableCell>
                            </TableRow>
                          ))}
                          {demographics.byLocation.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={4} className="py-8 text-center text-slate-400 text-sm italic">
                                Sem dados de localização.
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>

                {/* Heatmap: day × hour */}
                <Card className="border-none shadow-sm ring-1 ring-slate-200">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-bold text-slate-700">
                        Mapa de Calor — Engajamento
                      </CardTitle>
                      {!demographics.hasHourData && (
                        <span className="flex items-center gap-1 text-[10px] text-amber-600 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 font-medium">
                          <Info className="h-3 w-3 shrink-0" />
                          Estimado por dia
                        </span>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    {(() => {
                      const heatLookup = new Map<string, number>();
                      let maxVal = 0;
                      for (const cell of demographics.heatmap) {
                        const key = `${cell.day}_${cell.hour}`;
                        heatLookup.set(key, cell.value);
                        if (cell.value > maxVal) maxVal = cell.value;
                      }
                      const visibleHours = HEATMAP_HOURS.filter(h => h >= 7 && h <= 23);
                      return (
                        <div className="overflow-x-auto">
                          <div
                            className="grid gap-0.5"
                            style={{
                              gridTemplateColumns: `36px repeat(${visibleHours.length}, minmax(0, 1fr))`,
                            }}
                          >
                            {/* Header row: hour labels */}
                            <div />
                            {visibleHours.map(h => (
                              <div key={h} className="text-center text-[9px] font-bold text-slate-400 pb-1">
                                {h}h
                              </div>
                            ))}
                            {/* Data rows: one per day */}
                            {HEATMAP_DAYS.map((dayLabel, dayIdx) => (
                              <React.Fragment key={dayLabel}>
                                <div className="text-[10px] font-bold text-slate-500 flex items-center pr-1">
                                  {dayLabel}
                                </div>
                                {visibleHours.map(hour => {
                                  const val = heatLookup.get(`${dayIdx}_${hour}`) ?? 0;
                                  const intensity = maxVal > 0 ? val / maxVal : 0;
                                  const bg = intensity === 0
                                    ? "bg-slate-100"
                                    : intensity < 0.25
                                    ? "bg-indigo-100"
                                    : intensity < 0.5
                                    ? "bg-indigo-300"
                                    : intensity < 0.75
                                    ? "bg-indigo-500"
                                    : "bg-indigo-700";
                                  return (
                                    <ShadcnTooltip key={`${dayIdx}_${hour}`}>
                                      <TooltipTrigger asChild>
                                        <div
                                          className={`h-5 rounded-sm cursor-default ${bg}`}
                                          aria-label={`${dayLabel} ${hour}h: ${val} cliques`}
                                        />
                                      </TooltipTrigger>
                                      <TooltipContent className="text-[11px] bg-slate-900 border-slate-800 text-white">
                                        {dayLabel} {hour}h — {val.toLocaleString("pt-BR")} cliques
                                      </TooltipContent>
                                    </ShadcnTooltip>
                                  );
                                })}
                              </React.Fragment>
                            ))}
                          </div>
                          {/* Legend */}
                          <div className="flex items-center justify-end gap-2 mt-3">
                            <span className="text-[10px] text-slate-400">Menos</span>
                            {["bg-slate-100", "bg-indigo-100", "bg-indigo-300", "bg-indigo-500", "bg-indigo-700"].map(c => (
                              <div key={c} className={`h-3 w-5 rounded-sm ${c}`} />
                            ))}
                            <span className="text-[10px] text-slate-400">Mais</span>
                          </div>
                        </div>
                      );
                    })()}
                  </CardContent>
                </Card>
              </div>

            </div>
          )}
        </div>

        </div>
        </TabsContent> {/* fim aba anúncios */}

        {/* ── ABA: ORGÂNICO ── */}
        <TabsContent value="organico" className="space-y-8 mt-6">
          <OrganicTabContent organic={organic} />
        </TabsContent>

        {/* ── ABA: ATENDIMENTO ── */}
        <TabsContent value="atendimento" className="mt-6">
          <ConversationKpiDashboard
            totals={conversationKpis.totals}
            trend={conversationKpis.trend}
            byCampaign={conversationKpis.byCampaign}
            bySource={conversationKpis.bySource}
            byAgent={conversationKpis.byAgent}
            isLoading={conversationKpis.isLoading}
            hasData={conversationKpis.hasData}
            theme="light"
          />
        </TabsContent>
        </Tabs>

    </div>
    </TooltipProvider>
  );
}

// ── Sub-components ──

function truncatePostText(str: string | null | undefined, len: number): string {
  if (!str) return "Publicação sem legenda";
  return str.length > len ? str.slice(0, len) + "…" : str;
}

function OrganicTabContent({ organic }: { organic: ReturnType<typeof useOrganicInsights> }) {
  const { daily, totals, posts, isLoading, isLoadingPosts, hasData } = organic;
  const fmtInt = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

  // Top 5 publicações por alcance
  const topPosts: OrganicPost[] = [...posts]
    .sort((a, b) => b.reach - a.reach)
    .slice(0, 5);

  const organicMetrics: { label: string; icon: React.ReactNode; value: string | null; highlight?: boolean }[] = [
    { label: "Alcance",           icon: <Eye                className="h-5 w-5 text-[#2D8CC7]" />, value: hasData ? fmtInt(totals.alcance) : null },
    { label: "Impressões",        icon: <BarChart3          className="h-5 w-5 text-blue-400" />, value: hasData ? fmtInt(totals.impressoes) : null },
    { label: "Cliques no Perfil", icon: <MousePointerClick  className="h-5 w-5 text-emerald-400" />, value: hasData ? fmtInt(totals.cliques_perfil) : null },
    { label: "Interações",        icon: <Heart              className="h-5 w-5 text-rose-400" />, value: hasData ? fmtInt(totals.interacoes) : null },
    { label: "Mensagens",         icon: <MessageCircle      className="h-5 w-5 text-white" />, value: hasData ? fmtInt(totals.mensagens) : null, highlight: true },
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
    <div className="space-y-8">

      {/* ── Banner: ainda sem dados orgânicos no período ── */}
      {!hasData && !isLoading && (
        <div className="flex items-start gap-3 rounded-xl border border-[#2D8CC7]/30 bg-[#2D8CC7]/10 px-4 py-3">
          <Info className="h-4 w-4 text-[#2D8CC7] shrink-0 mt-0.5" />
          <p className="text-sm text-slate-600">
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
          {organicMetrics.map(m => (
            <MetricCard
              key={m.label}
              label={m.label}
              value={m.value ?? "—"}
              icon={m.icon}
              info={`${m.label} — total do período, somando Facebook e Instagram.`}
              highlight={m.highlight ?? false}
            />
          ))}
        </div>
      )}

      {/* ── 2. EVOLUÇÃO DIÁRIA + TOP PUBLICAÇÕES ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        <Card className="lg:col-span-2 border-none shadow-sm ring-1 ring-slate-200 h-full flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between shrink-0">
            <div>
              <CardTitle className="text-base font-bold text-slate-800">Evolução Diária</CardTitle>
              <p className="text-xs text-slate-500 mt-1">Alcance vs Interações vs Seguidores</p>
            </div>
            <InfoTooltip text="Acompanhe dia a dia a evolução do alcance, interações e novos seguidores." />
          </CardHeader>
          <CardContent className="flex-1 pt-2">
            {daily.length > 0 ? (
              <ResponsiveContainer width="100%" height={420}>
                <AreaChart data={daily}>
                  <defs>
                    <linearGradient id="gAlcance" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2D8CC7" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#2D8CC7" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gInteracoes" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gSeguidores" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#a855f7" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 11 }}
                    tickFormatter={s => format(new Date(String(s)), "dd/MM")} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px", boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }} itemStyle={{ color: "#1e293b", fontSize: "12px", fontWeight: "bold" }} labelStyle={{ color: "#64748b", fontSize: "11px" }} formatter={(v: number) => v.toLocaleString("pt-BR")} />
                  <Legend verticalAlign="top" align="right" height={36} iconType="circle" />
                  <Area type="monotone" dataKey="alcance" name="Alcance" stroke="#2D8CC7" fill="url(#gAlcance)" strokeWidth={2} />
                  <Area type="monotone" dataKey="interacoes" name="Interações" stroke="#10b981" fill="url(#gInteracoes)" strokeWidth={2} />
                  <Area type="monotone" dataKey="seguidores" name="Seguidores" stroke="#a855f7" fill="url(#gSeguidores)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[420px] flex flex-col items-center justify-center gap-3 text-slate-400">
                <TrendingUp className="h-10 w-10 opacity-20" />
                <p className="text-sm text-center">Sem dados diários para o período selecionado.</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ── Top Publicações ── */}
        <Card className="border-none shadow-sm ring-1 ring-slate-200 overflow-hidden h-full flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between shrink-0">
            <CardTitle className="text-base font-bold text-slate-800">Top Publicações</CardTitle>
            <InfoTooltip text="Ranking das publicações orgânicas com maior alcance no período." />
          </CardHeader>
          <CardContent className="flex-1 pt-2">
            {isLoadingPosts ? (
              <div className="h-full flex items-center justify-center">
                <div className="h-6 w-6 animate-spin rounded-full border-4 border-[#2D8CC7] border-t-transparent" />
              </div>
            ) : topPosts.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-400 py-8">
                <Target className="h-10 w-10 opacity-20" />
                <p className="text-sm text-center">Nenhuma publicação encontrada no período selecionado.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {topPosts.map((post, idx) => (
                  <OrganicTopPostCard key={post.id} post={post} rank={idx + 1} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── 3. INDICADORES DE NEGÓCIO ── */}
      <Card className="border-none shadow-sm ring-1 ring-slate-200">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-[#2D8CC7]" />Indicadores de Negócio
          </CardTitle>
          <InfoTooltip text="Indicadores-chave de negócio provenientes das métricas orgânicas." />
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {businessMetrics.map(m => (
              <Card key={m.label} className="border border-slate-100 bg-slate-50/60 p-5">
                <div className="flex items-start justify-between">
                  <div className="h-8 w-8 rounded-lg flex items-center justify-center bg-slate-100">
                    {m.icon}
                  </div>
                  <InfoTooltip text={m.info} />
                </div>
                <p className="text-[10px] uppercase font-black tracking-widest text-slate-500 mt-3">{m.label}</p>
                <p className={cn("text-2xl font-black mt-1", m.value === null ? "text-slate-300" : "text-slate-900")}>{m.value ?? "—"}</p>
              </Card>
            ))}
          </div>
        </CardContent>
      </Card>

    </div>
  );
}

function OrganicTopPostCard({ post, rank }: { post: OrganicPost; rank: number }) {
  const isFacebook = post.platform === "facebook";
  const preview = truncatePostText(post.message, 60);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-slate-400 w-4 shrink-0">#{rank}</span>
          <Badge
            variant="outline"
            className={cn(
              "text-[10px] font-semibold shrink-0",
              isFacebook
                ? "border-blue-500/40 text-blue-600 bg-blue-500/10"
                : "border-pink-500/40 text-pink-600 bg-pink-500/10"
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
            className="shrink-0 text-slate-400 hover:text-slate-600 transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
      <p className="text-xs text-slate-600 leading-snug">{preview}</p>
      <div className="grid grid-cols-5 gap-1 pt-1">
        <OrganicPostStat label="Alcance" value={post.reach} />
        <OrganicPostStat label="Curtidas" value={post.likes} />
        <OrganicPostStat label="Coment." value={post.comments} />
        <OrganicPostStat label="Compart." value={post.shares} />
        <OrganicPostStat label="Eng. %" value={`${(post.engagement_rate * 100).toFixed(2)}%`} />
      </div>
    </div>
  );
}

function OrganicPostStat({ label, value }: { label: string; value: number | string }) {
  const display = typeof value === "number"
    ? value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })
    : value;
  return (
    <div className="text-center">
      <p className="text-[10px] text-slate-500 leading-none">{label}</p>
      <p className="text-xs font-bold text-slate-700 mt-0.5">{display}</p>
    </div>
  );
}

function SectionTitle({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2">
      {icon}
      <h2 className="text-xs font-black uppercase tracking-widest text-violet-600">{label}</h2>
    </div>
  );
}

function MetricCard({ label, value, icon, info, highlight = false }: {
  label: string; value: React.ReactNode; icon: React.ReactNode; info: string; highlight?: boolean;
}) {
  return (
    <Card className={cn(
      "border-none shadow-sm ring-1 ring-slate-200 relative overflow-hidden transition-all hover:ring-violet-200",
      highlight ? "bg-[#a855f7] ring-[#a855f7]/40" : "bg-white"
    )}>
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className={cn("p-2 rounded-lg", highlight ? "bg-white/20" : "bg-slate-50")}>
            {icon}
          </div>
          <InfoTooltip text={info} />
        </div>
        <div>
          <p className={cn("text-[9px] uppercase font-black tracking-widest", highlight ? "text-white/70" : "text-slate-500")}>
            {label}
          </p>
          <p className={cn("text-xl font-black mt-1 leading-none", highlight ? "text-white" : "text-slate-900")}>
            {value}
          </p>
        </div>
      </div>
    </Card>
  );
}

function InfoTooltip({ text }: { text: string }) {
  return (
    <ShadcnTooltip>
      <TooltipTrigger asChild>
        <button className="rounded-full p-1 transition-colors hover:bg-slate-100 text-purple-400/60 hover:text-purple-400">
          <Info className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-[220px] text-[11px] bg-slate-900 border-slate-800 text-white shadow-xl leading-relaxed">
        {text}
      </TooltipContent>
    </ShadcnTooltip>
  );
}


