/**
 * DemographicsSection
 *
 * Seção de Audiência Demográfica compartilhada entre as páginas de
 * Performance Anúncios e Performance Orgânico. Consome o hook
 * useCampaignDemographics (tabela campaign_demographics do Banco A).
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  BarChart, Bar, PieChart as RePieChart, Pie, Cell,
  CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from "recharts";
import { Globe } from "lucide-react";
import { useCampaignDemographics } from "@/hooks/useCampaignDemographics";

const DONUT_COLORS = ["#2D8CC7", "#10b981", "#f59e0b", "#a855f7", "#f43f5e", "#06b6d4"];

// Heatmap de eficiência por hora × dia da semana
const DAYS_PT = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

function HeatmapChart({ data }: { data: { day: number; hour: number; value: number }[] }) {
  if (!data.length) return null;

  // Monta mapa day→hour→value
  const map: Record<number, Record<number, number>> = {};
  let maxVal = 0;
  for (const d of data) {
    if (!map[d.day]) map[d.day] = {};
    map[d.day][d.hour] = d.value;
    if (d.value > maxVal) maxVal = d.value;
  }

  // Descobre quais horas têm dados
  const activeHours = HOURS.filter(h => data.some(d => d.hour === h));
  if (!activeHours.length) return null;

  function getColor(val: number): string {
    if (maxVal === 0) return "bg-slate-800";
    const ratio = val / maxVal;
    if (ratio === 0)   return "bg-slate-800/40";
    if (ratio < 0.25)  return "bg-[#2D8CC7]/20";
    if (ratio < 0.5)   return "bg-[#2D8CC7]/50";
    if (ratio < 0.75)  return "bg-[#2D8CC7]/75";
    return "bg-[#2D8CC7]";
  }

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[480px]">
        {/* Header: horas */}
        <div className="flex gap-0.5 mb-1 pl-8">
          {activeHours.map(h => (
            <div key={h} className="w-6 text-center text-[9px] text-slate-500 shrink-0">
              {h === 0 ? "00" : h < 10 ? `0${h}` : h}
            </div>
          ))}
        </div>
        {/* Linhas: dias */}
        {DAYS_PT.map((day, dayIdx) => (
          <div key={dayIdx} className="flex items-center gap-0.5 mb-0.5">
            <div className="w-7 text-[10px] text-slate-400 font-medium shrink-0">{day}</div>
            {activeHours.map(h => {
              const val = map[dayIdx]?.[h] ?? 0;
              return (
                <div
                  key={h}
                  className={`w-6 h-5 rounded-sm shrink-0 ${getColor(val)} transition-colors`}
                  title={`${day} ${h}h: ${val.toLocaleString("pt-BR")} cliques`}
                />
              );
            })}
          </div>
        ))}
        {/* Legenda */}
        <div className="flex items-center gap-2 mt-3 pl-8">
          <span className="text-[10px] text-slate-500">Menos</span>
          {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
            const bg = r === 0 ? "bg-slate-800/40"
              : r < 0.25 ? "bg-[#2D8CC7]/20"
              : r < 0.5  ? "bg-[#2D8CC7]/50"
              : r < 0.75 ? "bg-[#2D8CC7]/75"
              : "bg-[#2D8CC7]";
            return <div key={i} className={`w-4 h-4 rounded-sm ${bg}`} />;
          })}
          <span className="text-[10px] text-slate-500">Mais</span>
        </div>
      </div>
    </div>
  );
}

export function DemographicsSection({
  organizationId,
  clientId,
  range,
  title = "Audiência",
  subtitle = "Dados demográficos das campanhas",
  emptyHint = "Os dados são enviados pelo n8n via Meta Ads e Google Ads.",
}: {
  organizationId: string | undefined;
  clientId: string | undefined;
  range: { from: string; to: string };
  title?: string;
  subtitle?: string;
  emptyHint?: string;
}) {
  const { aggregated: demo, isLoading: demoLoading, hasData: demoHasData } =
    useCampaignDemographics(organizationId, clientId, range);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 border-b border-border/40 pb-3">
        <Globe className="h-5 w-5 text-[#2D8CC7]" />
        <h2 className="text-lg font-bold text-foreground">{title}</h2>
        <span className="text-xs text-muted-foreground ml-1">{subtitle}</span>
      </div>

      {demoLoading ? (
        <div className="flex justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#2D8CC7] border-t-transparent" />
        </div>
      ) : !demoHasData ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
          <Globe className="h-10 w-10 text-muted-foreground/30" />
          <p className="text-muted-foreground text-sm">
            Nenhum dado demográfico disponível para o período selecionado.
          </p>
          <p className="text-xs text-muted-foreground/60">{emptyHint}</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Linha 1: Gênero + Dispositivo */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Gênero */}
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">Distribuição por Gênero</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={200}>
                  <RePieChart>
                    <Pie data={demo.byGender} dataKey="value" nameKey="label" cx="50%" cy="50%" outerRadius={70} label={({ label, percent }) => `${label} ${(percent * 100).toFixed(0)}%`}>
                      {demo.byGender.map((_, i) => <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v: number) => v.toLocaleString("pt-BR")} />
                  </RePieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            {/* Dispositivo */}
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">Distribuição por Dispositivo</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={200}>
                  <RePieChart>
                    <Pie data={demo.byDevice} dataKey="value" nameKey="label" cx="50%" cy="50%" outerRadius={70} label={({ label, percent }) => `${label} ${(percent * 100).toFixed(0)}%`}>
                      {demo.byDevice.map((_, i) => <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v: number) => v.toLocaleString("pt-BR")} />
                  </RePieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* Linha 2: Faixa etária */}
          {demo.byAge.length > 0 && (
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">Distribuição por Faixa Etária</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={demo.byAge} layout="vertical" margin={{ left: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <YAxis type="category" dataKey="label" width={70} tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <Tooltip contentStyle={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 8 }} labelStyle={{ color: "#f1f5f9" }} formatter={(v: number) => v.toLocaleString("pt-BR")} />
                    <Bar dataKey="impressions" name="Impressões" fill="#2D8CC7" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="clicks" name="Cliques" fill="#10b981" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {/* Linha 3: Plataforma */}
          {demo.byPlatform.length > 0 && (
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">Performance por Plataforma</CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={demo.byPlatform}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <Tooltip contentStyle={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 8 }} formatter={(v: number) => v.toLocaleString("pt-BR")} />
                    <Bar dataKey="impressions" name="Impressões" fill="#2D8CC7" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="clicks" name="Cliques" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {/* Linha 4: Top cidades */}
          {demo.byLocation.length > 0 && (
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
                      {demo.byLocation.slice(0, 15).map((loc, i) => (
                        <tr key={i} className="hover:bg-slate-800/40 transition-colors">
                          <td className="py-2 font-medium text-slate-200">{loc.city || "—"}</td>
                          <td className="py-2 text-slate-400">{loc.state || "—"}</td>
                          <td className="py-2 text-right text-slate-300">{loc.clicks.toLocaleString("pt-BR")}</td>
                          <td className="py-2 text-right font-bold text-emerald-400">{loc.conversions.toLocaleString("pt-BR")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Linha 5: Heatmap Eficiência Hora × Dia */}
          {demo.heatmap.length > 0 && (
            <Card className="bg-[#1E293B] border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-slate-100">
                  Eficiência por Hora × Dia da Semana
                  {!demo.hasHourData && (
                    <span className="ml-2 text-[10px] font-normal text-slate-500">
                      (distribuição estimada — dados por hora não disponíveis)
                    </span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <HeatmapChart data={demo.heatmap} />
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
