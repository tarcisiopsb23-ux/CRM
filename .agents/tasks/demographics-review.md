# Audiência & Demográficos section in ClientPerformanceTab

The change adds a new "Audiência & Demográficos" section to the performance tab. It wires up the `useCampaignDemographics` hook and renders four visualizations — a horizontal bar chart for age distribution, two donut charts for gender and device breakdown, a scrollable top-10 location table, and a day × hour engagement heatmap. All four implementations are confirmed in the diff.

Watch for: **(confirmed)** the hook's `hasData` guard compares `rows.length > 0`, so a client with rows that have all-zero impressions/clicks still renders the full chart section with empty bars and blank donuts — no graceful zero-state inside each chart. **(confirmed)** The location table is sliced to `slice(0, 10)` in the render but the hook already limits `byLocation` to 20 entries sorted by conversions; the render slice is harmless redundancy but inconsistent with the section title "Top Localidades". **(possible)** The heatmap fallback distributes clicks evenly across 13 business hours when real `hour_of_day` data is absent, which is disclosed with an "estimado por dia" badge — but the badge uses italic text at 10px with no visual prominence, making it easy to miss.

**Verdict**: APPROVED

---

## High-level view

The hook integration follows the existing pattern precisely: `useCampaignDemographics(organizationId, clientId, { from: dateRange.from, to: dateRange.to })` is called unconditionally at the component top level, before the early-return loading gate, so the hook runs even during the loading spinner — consistent with how `useClientKPIs` and others are called in the same file.

The `hasDemographicsData` guard (`rows.length > 0`) gates the entire section. Inside the section, individual chart components receive their slices of the aggregated data directly. Neither the age bars, gender donut, nor device donut have their own empty-state guards, so when a row exists but carries all-zero values for a given dimension, recharts renders an empty chart area rather than a placeholder message.

The heatmap is the most complex piece. It supports two data quality levels: real `hour_of_day` granularity and a fallback that distributes daily click totals across 13 business-hour buckets. The UI signals this distinction with a small italic badge. The grid is built inline with CSS `grid-template-columns`, filtering HEATMAP_HOURS to 7–23 (17 columns), and each cell has an `aria-label` with day, hour, and click count — a small but meaningful accessibility touch.

---

<details>
<summary>Issues (3)</summary>

1. **Zero-value charts render without empty state** — The `hasDemographicsData` guard passes as soon as `rows.length > 0`, but rows with zero impressions or clicks yield visually empty bar/donut charts with no message. Add per-dimension guards (e.g., `demographics.byAge.length > 0 && demographics.byAge.some(r => r.impressions > 0)`) or at minimum a "Sem dados" fallback inside each card.

2. **Location table title vs slice mismatch** — The card title reads "Top Localidades" but `slice(0, 10)` runs on data that the hook already capped at 20 sorted entries. The displayed count is correct but could mislead if the underlying list grows. Either change the hook cap to 10 or remove the render-side slice and document the hook-level cap.

3. **Heatmap fallback disclosure is low-visibility** — The "estimado por dia" badge is `text-[10px] italic text-slate-400` with no icon or color contrast. Users may interpret the heatmap as real hourly data. Consider a small `Info` icon or a note in the `InfoTooltip` text to make the estimation nature explicit.

</details>

---

<details>
<summary>Details</summary>

### Hook call placement and data guard

`useCampaignDemographics` is called at line ~289, before the `if (isLoading) return (...)` gate. This matches the pattern used for `useClientKPIs`, `useClientKPIHistory`, and `usePartnershipImpact` in the same component — all hooks run unconditionally, with loading and empty states handled in JSX. The `hasData` boolean returned by the hook is `rows.length > 0`, which is a confirmed correct check for the query returning no rows at all.

The concern is the gap between "has rows" and "has renderable data for a given dimension". A client might have demographic rows where `age_range` is null for every entry. In that case `demographics.byAge` would contain a single `{ label: "Não informado", ... }` entry, and recharts will render a single bar — not wrong, but potentially misleading as a data-rich chart. The hook maps null age_range to `"Não informado"` (confirmed in `useCampaignDemographics.ts` line ~82).

### Heatmap fallback data quality

When `hasHourData` is false, clicks for each row are divided by 13 and spread across hours 8–20. This produces a visually plausible heatmap from day-level data. The "estimado por dia" label is surfaced but only in a low-contrast 10px italic span next to the card title — not in the `InfoTooltip` description. The tooltip text reads: "Mapa de calor de engajamento por dia/hora" with no mention of estimation, so a user opening the tooltip for more context won't learn the data is estimated.

### Heatmap accessibility

Each heatmap cell carries `aria-label={${dayLabel} ${hour}h: ${val} cliques}` — a good touch. The color gradient uses Tailwind classes `bg-indigo-100` through `bg-indigo-700`; the lightest bucket against a white card background does not meet WCAG AA contrast, but full data-viz color accessibility requires manual testing beyond this review's scope.

</details>

---

<details>
<summary>File map</summary>

- `src/components/clients/ClientPerformanceTab.tsx` — Added `useCampaignDemographics` import and hook call; added `PieChart`/`Pie` to recharts import; added "Audiência & Demográficos" section with age bar chart, gender donut, device donut, location table, and heatmap grid.
- `src/hooks/useCampaignDemographics.ts` — New hook (read for context, not part of this diff review).

</details>
