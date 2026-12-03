# Implementation Plan — Audiência & Demográficos Section

## File to modify
`c:\automacoes\CRM\src\components\clients\ClientPerformanceTab.tsx`

---

## 1. Recharts imports to add

**Current import block (lines 7-10):**
```tsx
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  CartesianGrid, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, Cell,
} from "recharts";
```

**What to change:** `PieChart` and `Pie` are missing. `Cell` is already imported — do NOT add it again.

**Replace with:**
```tsx
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  CartesianGrid, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, Cell,
  PieChart, Pie,
} from "recharts";
```

**TypeScript collision note:** `PieChart` from lucide-react (icon) is imported on line 16 as the unaliased name `PieChart`. The recharts `PieChart` being added to the recharts import will cause a name collision. Resolution: alias the lucide icon.

**Current lucide-react import (lines 11-16):**
```tsx
import {
  Activity, ArrowDown, ArrowUp, BarChart3, Briefcase, Calendar,
  CheckCircle2, DollarSign, Info, MessageCircle,
  MousePointer2, PieChart, Target, TrendingUp, Users, Zap,
} from "lucide-react";
```

**Replace with (alias the lucide icon):**
```tsx
import {
  Activity, ArrowDown, ArrowUp, BarChart3, Briefcase, Calendar,
  CheckCircle2, DollarSign, Info, MessageCircle,
  MousePointer2, PieChart as PieChartIcon, Target, TrendingUp, Users, Zap,
} from "lucide-react";
```

Then update the **one** usage of the lucide `PieChart` icon in the JSX (line ~484 in the MetricCard for ROAS):
```tsx
// Before
icon={<PieChart className="h-5 w-5 text-orange-500" />}
// After
icon={<PieChartIcon className="h-5 w-5 text-orange-500" />}
```

---

## 2. Hook call to insert

**Where:** After line 371 (`const isLoading = dailyMetricsQuery.isLoading;`) and before line 373 (`if (isLoading) return (`).

**Add import at top of file** (after the existing hook imports, around line 40):
```tsx
import { useCampaignDemographics } from "@/hooks/useCampaignDemographics";
```

**Add hook call at line 372** (between `const isLoading` and `if (isLoading) return`):
```tsx
const { aggregated: demographics, isLoading: demographicsLoading, hasData: hasDemographicsData } =
  useCampaignDemographics(organizationId, clientId, dateRange);
```

No dependency on `isLoading` guard — the section will render independently with its own loading/empty states.

---

## 3. JSX structure — the full new section

**Where to insert:** Immediately before line 897 (`        </div>`), which is the closing `</div>` of the `{activeTab === "performance" && (<div className="space-y-8">` block.

**Anchor text to find (the last existing content before the closing `</div>`):**
```tsx
        )}

        </div>
        )} {/* fim activeTab === "performance" */}
```

Insert the new section between the `)}` and `</div>` lines, i.e. between lines 895 and 897.

### Color palette constant (add near the top of the file, next to `KPI_COLORS` on line ~200):
```tsx
const DEMO_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#f43f5e", "#2D8CC7", "#a855f7"];
```

The day/hour label arrays for the heatmap should be declared as `const` outside the component (near `KPI_COLORS`):
```tsx
const HEATMAP_DAYS  = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const HEATMAP_HOURS = Array.from({ length: 24 }, (_, i) => i);
```

### Full JSX to insert (between lines 895 and 897):

```tsx
        {/* ── AUDIÊNCIA & DEMOGRÁFICOS ── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <SectionTitle icon={<Users className="h-4 w-4 text-indigo-500" />} label="Audiência & Demográficos" />
            <InfoTooltip text="Dados demográficos agregados das campanhas: faixa etária, gênero, dispositivo, localização e mapa de calor de engajamento por dia/hora." />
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
                  </CardContent>
                </Card>

                {/* Gender donut */}
                <Card className="border-none shadow-sm ring-1 ring-slate-200">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-bold text-slate-700">Gênero</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col items-center">
                    <ResponsiveContainer width="100%" height={160}>
                      <PieChart>
                        <Pie
                          data={demographics.byGender}
                          dataKey="value"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          innerRadius={45}
                          outerRadius={70}
                          paddingAngle={3}
                        >
                          {demographics.byGender.map((_, idx) => (
                            <Cell key={idx} fill={DEMO_COLORS[idx % DEMO_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px" }}
                          itemStyle={{ color: "#1e293b", fontSize: "12px", fontWeight: "bold" }}
                          formatter={(value: number) => [value.toLocaleString("pt-BR"), "Impressões"]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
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
                    <ResponsiveContainer width="100%" height={160}>
                      <PieChart>
                        <Pie
                          data={demographics.byDevice}
                          dataKey="value"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          innerRadius={45}
                          outerRadius={70}
                          paddingAngle={3}
                        >
                          {demographics.byDevice.map((_, idx) => (
                            <Cell key={idx} fill={DEMO_COLORS[idx % DEMO_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px" }}
                          itemStyle={{ color: "#1e293b", fontSize: "12px", fontWeight: "bold" }}
                          formatter={(value: number) => [value.toLocaleString("pt-BR"), "Impressões"]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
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
                    <CardTitle className="text-sm font-bold text-slate-700">Top Localidades</CardTitle>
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
                        <span className="text-[10px] text-slate-400 italic">estimado por dia</span>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    {(() => {
                      // Build lookup map for fast O(1) cell access
                      const heatLookup = new Map<string, number>();
                      let maxVal = 0;
                      for (const cell of demographics.heatmap) {
                        const key = `${cell.day}_${cell.hour}`;
                        heatLookup.set(key, cell.value);
                        if (cell.value > maxVal) maxVal = cell.value;
                      }
                      // Render only hours 7-23 to keep the grid compact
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
                              <>
                                <div key={`label-${dayIdx}`} className="text-[10px] font-bold text-slate-500 flex items-center pr-1">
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
                              </>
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
```

---

## 4. Exact edit locations (ordered by dependency)

### Edit 1 — Recharts import (line 7-9)
**Find:**
```
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  CartesianGrid, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, Cell,
} from "recharts";
```
**Replace with:**
```
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  CartesianGrid, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, Cell,
  PieChart, Pie,
} from "recharts";
```

### Edit 2 — Lucide-react PieChart alias (lines 11-16)
**Find:**
```
  MousePointer2, PieChart, Target, TrendingUp, Users, Zap,
```
**Replace with:**
```
  MousePointer2, PieChart as PieChartIcon, Target, TrendingUp, Users, Zap,
```

### Edit 3 — Lucide PieChart usage in JSX (~line 484 in the ROAS MetricCard)
**Find:**
```tsx
icon={<PieChart className="h-5 w-5 text-orange-500" />}
```
**Replace with:**
```tsx
icon={<PieChartIcon className="h-5 w-5 text-orange-500" />}
```

### Edit 4 — useCampaignDemographics import (after existing hook imports, ~line 40)
**Find:**
```tsx
import { supabase } from "@/lib/supabase";
```
**Replace with:**
```tsx
import { supabase } from "@/lib/supabase";
import { useCampaignDemographics } from "@/hooks/useCampaignDemographics";
```

### Edit 5 — DEMO_COLORS and HEATMAP constants (after the `KPI_COLORS` line, ~line 200)
**Find:**
```tsx
const KPI_COLORS = ["#10b981","#2D8CC7","#f59e0b","#a855f7","#f43f5e","#06b6d4","#e879f9","#34d399"];
```
**Replace with:**
```tsx
const KPI_COLORS  = ["#10b981","#2D8CC7","#f59e0b","#a855f7","#f43f5e","#06b6d4","#e879f9","#34d399"];
const DEMO_COLORS = ["#6366f1","#10b981","#f59e0b","#f43f5e","#2D8CC7","#a855f7"];
const HEATMAP_DAYS  = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const HEATMAP_HOURS = Array.from({ length: 24 }, (_, i) => i);
```

### Edit 6 — Hook call (line 371-372, between `const isLoading` and `if (isLoading)`)
**Find:**
```tsx
  const isLoading = dailyMetricsQuery.isLoading;

  if (isLoading) return (
```
**Replace with:**
```tsx
  const isLoading = dailyMetricsQuery.isLoading;

  const { aggregated: demographics, hasData: hasDemographicsData } =
    useCampaignDemographics(organizationId, clientId, dateRange);

  if (isLoading) return (
```

### Edit 7 — New JSX section (line 895-897, between `)}` and `</div>\n)} {/* fim`)
**Find (exact anchor):**
```tsx
        )}

        </div>
        )} {/* fim activeTab === "performance" */}
```
**Replace with:**
```tsx
        )}

        {/* ── AUDIÊNCIA & DEMOGRÁFICOS ── */}
        ... (full JSX from section 3 above) ...

        </div>
        )} {/* fim activeTab === "performance" */}
```

---

## 5. TypeScript concerns

| Concern | Resolution |
|---|---|
| `PieChart` name collision between recharts and lucide-react | Alias lucide import to `PieChartIcon` (Edit 2 + Edit 3) |
| Recharts `Tooltip` already imported from recharts; shadcn `Tooltip` already aliased as `ShadcnTooltip` | No change needed — shadcn alias already in place (line 20), recharts `Tooltip` stays as-is |
| `Cell` already imported from recharts | Do NOT add it again in Edit 1 |
| `demographics.heatmap` iterator inside JSX using `<>` fragments | React Fragment inside `.map()` requires explicit `key` on the fragment or a wrapper element. Use `React.Fragment key={...}` or a `<div>` wrapper for the day rows, since `<>` does not accept `key`. Wrap each day row group in `<React.Fragment key={dayLabel}>` instead of bare `<>`. |
| `heatLookup` Map built inside an IIFE inside JSX | Acceptable for readability; alternatively extract as a `useMemo` inside the component. The IIFE approach is fine since it only runs when `hasDemographicsData` is true and re-renders are already throttled by `useCampaignDemographics`'s `staleTime: 5min`. |
| `ShadcnTooltip` / `TooltipTrigger` / `TooltipContent` used inside the heatmap | These are already imported; `TooltipProvider` wraps the entire component return, so they will work without additional providers. |

---

## 6. Verification

After implementing, run:
```bash
cd c:\automacoes\CRM
npm run build
```
Expected: build completes with no TypeScript errors. Watch specifically for:
- `TS2300`: duplicate identifier `PieChart` (resolved by Edit 2)
- `TS2305`: Module has no exported member `PieChart` from recharts (would mean recharts version doesn't export it — unlikely, but verify)
- JSX key warnings for the React Fragment in the heatmap grid
