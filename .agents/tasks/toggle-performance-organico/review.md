# Review: Toggle Performance Orgânico

**Commit:** e83d694 — `feat: add toggle for Performance Organico module`
**Build evidence (from commit message):** `tsc --noEmit` — zero errors; `vite build` — completed in 1m 15s, `PerformanceOrganicoPage` chunk generated.

---

## Migration (179_performance_organico_enabled.sql)

- Number 179 follows the previous highest numbered migration (178). ✓
- Targets `public.crm_client_plans` on Banco A via `UPDATE … WHERE NOT (modules_config ? 'performance_organico_enabled')`. Idempotent — the `WHERE` clause is a natural guard against double application. ✓
- Version marker uses `ON CONFLICT (version) DO NOTHING`. ✓
- No `bank_b` references. ✓
- No new column is needed; `modules_config` is already a JSONB column (migration 042). The backfill approach is consistent with how other JSONB keys have been added.

## TypeScript interfaces

- `ClientAuthContext.tsx` → `ModulesConfig`: `performance_organico_enabled?: boolean` added. ✓
- `useC8Tenants.ts` → `C8Tenant.modules_config` inline type: same field added. ✓
- Both match the exact field name used in the migration and in all runtime reads.

## Settings screen (C8TenantDetail.tsx)

- `initialModules` includes `performance_organico_enabled: mc?.performance_organico_enabled ?? false`. ✓
- `handleSaveModules` payload includes `performance_organico_enabled: modules.performance_organico_enabled`. ✓
- The UI Switch is added in the existing "Dashboards" section, rendered via the same `([…]).map(…)` pattern used by all other dashboard toggles. ✓
- Label: "Performance Orgânico", desc: "Página de insights orgânicos do Facebook e Instagram". ✓

## Sidebar gating (PublicDashboardSidebar.tsx)

- `performanceOrganicoEnabled` declared as `modules?.performance_organico_enabled === true` — same `=== true` pattern used for `crmEnabled`, `agendaEnabled`, etc. ✓
- "Performance Orgânico" `SidebarMenuItem` rendered only when `performanceOrganicoEnabled` is true. ✓
- "Performance Anúncios" and "Atendimento" remain unconditional (unchanged behaviour). ✓

## Route guard (PublicDashboardLayout.tsx)

- `isPerformanceOrganicoRoute` checks `routeSuffix === "/performance-organico"`. ✓
- Redirects to `/${slug}` when `!auth?.modules_config?.performance_organico_enabled`. ✓
- Guard is placed after the existing `isAgendaRoute` guard, before the ROUTE_ROLE_MAP check — same structural position as the agenda guard. ✓

## Pattern conformance

All four surfaces (migration, interface, settings UI, sidebar, route guard) mirror the existing module toggle pattern precisely. No new patterns, no unrequested features.

## Findings

None.
