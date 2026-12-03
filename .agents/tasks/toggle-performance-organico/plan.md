# Implementation Plan — Toggle Performance Orgânico

## Context

**Highest existing migration:** `178_add_organic_posts.sql`  
**Next migration number:** `179`

The module-toggle pattern works as follows, end-to-end:

1. **Database** — `crm_client_plans.modules_config` (JSONB column, Banco A) stores all module flags.  
   New keys are added by simply writing them into the JSON — no DDL column needed.  
   The only DB work required is a migration that sets a default value for existing rows and
   documents the new key (following the schema versioning convention).

2. **Admin UI** — `C8TenantDetail.tsx` (the C8 Control agency admin) reads `tenant.modules_config`,
   maintains a local `modules` state object, and renders a Switch per key inside the
   "Módulos" sub-tab. `handleSaveModules` persists the whole object back to
   `crm_client_plans` via `supabase.update`.

3. **Type contract** — `ModulesConfig` interface (`ClientAuthContext.tsx`) and the
   `C8Tenant.modules_config` type alias (`useC8Tenants.ts`) both declare optional boolean fields
   per module. Adding the new key to both keeps TypeScript happy across the codebase.

4. **Client runtime** — `PublicDashboardLayout.tsx` calls `get_client_by_slug` on mount,
   which returns `modules_config` from `crm_client_plans`, and writes it into `ClientAuth`.
   The sidebar and pages read `auth?.modules_config?.{key} === true`.

5. **Sidebar guard** — `PublicDashboardSidebar.tsx` already includes "Performance Orgânico"
   unconditionally in `RESULTADOS_NAV`. The item must be gated on the new flag, matching the
   pattern of `agendaEnabled` (declared as `const X = modules?.x_enabled === true;` and used
   as `{xEnabled && <SidebarMenuItem>…</SidebarMenuItem>}`).

6. **Route guard** — `PublicDashboardLayout.tsx` already has a named guard block for
   `agenda_enabled` (`isAgendaRoute`). The same pattern — check the route suffix and redirect
   to `/${slug}` if the flag is false — must be added for `performance-organico`.

---

## Items

- [ ] 1. **Create migration `179_performance_organico_enabled.sql`**

  Add a versioned migration that initialises `performance_organico_enabled` in the
  `modules_config` JSONB for all existing rows where the key is not yet set.  
  No `ALTER TABLE` is needed because `modules_config` is already a JSONB column (`migration 042`).
  The migration only backfills the new key with `false` as a default for existing records
  and inserts the version marker.

  **File to create:**  
  `migrations/179_performance_organico_enabled.sql`

  **SQL content:**
  ```sql
  -- =============================================================================
  -- Migration 179: performance_organico_enabled key in modules_config (Banco A)
  --
  -- modules_config is already a JSONB column on crm_client_plans (migration 042).
  -- This migration backfills the new key with false for every row that does not
  -- yet have it, maintaining idempotency via jsonb_set + NOT (modules_config ? key).
  -- =============================================================================

  UPDATE public.crm_client_plans
  SET modules_config = modules_config || '{"performance_organico_enabled": false}'::jsonb
  WHERE NOT (modules_config ? 'performance_organico_enabled');

  -- Version marker
  INSERT INTO public.schema_migrations (version)
  VALUES ('179_performance_organico_enabled')
  ON CONFLICT (version) DO NOTHING;
  ```

  **Verify:** Apply the migration in Supabase SQL Editor (or via the project's migration
  runner) and confirm no error. Query:
  ```sql
  SELECT count(*) FROM public.crm_client_plans
  WHERE NOT (modules_config ? 'performance_organico_enabled');
  ```
  Should return `0`.

---

- [ ] 2. **Add `performance_organico_enabled` to the TypeScript type contracts**

  Two files declare the shape of `modules_config`. Add the optional boolean field to both
  so TypeScript accepts reads and writes of the new key without `as any` casts.

  **File 1:** `src/contexts/ClientAuthContext.tsx`  
  In the `ModulesConfig` interface (around line 26), add after `content_ops_enabled?`:
  ```ts
  /** Módulo Performance Orgânico — insights orgânicos do Facebook e Instagram */
  performance_organico_enabled?: boolean;
  ```

  **File 2:** `src/hooks/useC8Tenants.ts`  
  In the `C8Tenant.modules_config` inline type (around line 36), add after
  `dashboard_atendimento_enabled?`:
  ```ts
  performance_organico_enabled?: boolean;
  ```

  **Verify:** `npx tsc --noEmit` (run from `c:\automacoes\C8 Control`) — zero errors.

---

- [ ] 3. **Add the toggle to the C8 Control admin settings panel**

  `C8TenantDetail.tsx` manages module state in `initialModules` and renders a Switch per key
  inside the "Dashboards" section of the "Módulos" sub-tab. "Performance Orgânico" belongs
  with the dashboard toggles (alongside `dashboard_performance_enabled` which gates the
  Performance Anúncios page).

  **File:** `src/components/c8control/C8TenantDetail.tsx`

  **Change A — `initialModules` object** (around line 228, after `dashboard_atendimento_enabled`):
  ```ts
  performance_organico_enabled:   mc?.performance_organico_enabled  ?? false,
  ```

  **Change B — `payload` inside `handleSaveModules`** (around line 375, after
  `dashboard_atendimento_enabled`):
  ```ts
  performance_organico_enabled: modules.performance_organico_enabled,
  ```

  **Change C — Dashboards Switch list** (around line 861, after the
  `dashboard_atendimento_enabled` entry in the array):
  ```ts
  { key: "performance_organico_enabled" as const, label: "Performance Orgânico", desc: "Página de insights orgânicos do Facebook e Instagram" },
  ```

  **Verify:** `npx tsc --noEmit` — zero errors. Then open the admin panel, navigate to a
  client → Configurações → Módulos and confirm a "Performance Orgânico" switch appears in the
  Dashboards section and can be toggled and saved.

---

- [ ] 4. **Gate the sidebar item on `performance_organico_enabled`**

  Currently `RESULTADOS_NAV` renders all three items unconditionally. The "Performance Orgânico"
  item must be shown only when the flag is true, matching exactly how `agendaEnabled` gates the
  Agenda group.

  **File:** `src/pages/public-dashboard/PublicDashboardSidebar.tsx`

  **Change A — declare the flag** (around line 218, after `const agendaEnabled = ...`):
  ```ts
  const performanceOrganicoEnabled = modules?.performance_organico_enabled === true;
  ```

  **Change B — replace the unconditional `RESULTADOS_NAV` map** with individual conditional
  items. The current code maps the entire `RESULTADOS_NAV` array; replace it so "Performance
  Orgânico" renders only when `performanceOrganicoEnabled` is true. The simplest pattern
  consistent with the existing code is to render "Performance Anúncios" and "Atendimento"
  unconditionally and wrap "Performance Orgânico" in a conditional:

  ```tsx
  {/* ── Resultados ── */}
  <AccordionGroup label="Resultados" collapsed={collapsed} defaultOpen={true}>
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton asChild isActive={isActive("performance")} tooltip="Performance Anúncios">
          <Link to={`/${slug}/performance`} className="flex items-center gap-3">
            <BarChart3 className="h-4 w-4" />
            <span>Performance Anúncios</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>

      {performanceOrganicoEnabled && (
        <SidebarMenuItem>
          <SidebarMenuButton asChild isActive={isActive("performance-organico")} tooltip="Performance Orgânico">
            <Link to={`/${slug}/performance-organico`} className="flex items-center gap-3">
              <Globe className="h-4 w-4" />
              <span>Performance Orgânico</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      )}

      <SidebarMenuItem>
        <SidebarMenuButton asChild isActive={isActive("atendimento")} tooltip="Atendimento">
          <Link to={`/${slug}/atendimento`} className="flex items-center gap-3">
            <MessageCircle className="h-4 w-4" />
            <span>Atendimento</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  </AccordionGroup>
  ```

  Remove the `RESULTADOS_NAV` constant from the top of the file (or leave it — it is not
  referenced elsewhere, so removing it avoids dead code but is optional).

  **Verify:** `npx tsc --noEmit` — zero errors. With a client that has
  `performance_organico_enabled: false`, the "Performance Orgânico" item must not appear in
  the sidebar. With `true`, it must appear.

---

- [ ] 5. **Add the route guard in `PublicDashboardLayout.tsx`**

  The layout already redirects to `/${slug}` for the `agenda` route when `agenda_enabled` is
  false. Add the identical pattern for `performance-organico`.

  **File:** `src/pages/public-dashboard/PublicDashboardLayout.tsx`

  **Locate** the existing agenda guard block (around line 156):
  ```ts
  const isAgendaRoute = routeSuffix === "/agenda" || routeSuffix.startsWith("/agenda/");
  if (isAgendaRoute && !auth?.modules_config?.agenda_enabled) {
    return <Navigate to={`/${slug}`} replace />;
  }
  ```

  **Add immediately after it:**
  ```ts
  const isPerformanceOrganicoRoute = routeSuffix === "/performance-organico";
  if (isPerformanceOrganicoRoute && !auth?.modules_config?.performance_organico_enabled) {
    return <Navigate to={`/${slug}`} replace />;
  }
  ```

  **Verify:** `npx tsc --noEmit` — zero errors. Navigate directly to
  `/{slug}/performance-organico` with a client whose flag is `false`; must redirect to
  `/{slug}`. With the flag `true`, must render the page.

---

## Digest

| File | Block to change | Test / verification |
|------|----------------|-------------------|
| `migrations/179_performance_organico_enabled.sql` | New file — `UPDATE crm_client_plans SET modules_config = modules_config \|\| '{"performance_organico_enabled": false}'` where key is absent; `INSERT INTO schema_migrations` | Apply in Supabase SQL Editor; query returns 0 rows without key |
| `src/contexts/ClientAuthContext.tsx` | `ModulesConfig` interface (line 26) — add `performance_organico_enabled?: boolean` | `npx tsc --noEmit` — zero errors |
| `src/hooks/useC8Tenants.ts` | `C8Tenant.modules_config` inline type (line 36) — add `performance_organico_enabled?: boolean` | `npx tsc --noEmit` — zero errors |
| `src/components/c8control/C8TenantDetail.tsx` | `initialModules` (~line 228), `payload` in `handleSaveModules` (~line 375), Dashboards Switch list (~line 861) — add `performance_organico_enabled` entry to all three | `npx tsc --noEmit` — zero errors; Switch visible and saveable in admin |
| `src/pages/public-dashboard/PublicDashboardSidebar.tsx` | Add `performanceOrganicoEnabled` const (~line 218); replace unconditional `RESULTADOS_NAV` map with conditional inline items | `npx tsc --noEmit` — zero errors; item hidden/shown per flag |
| `src/pages/public-dashboard/PublicDashboardLayout.tsx` | Add `isPerformanceOrganicoRoute` guard after the agenda guard (~line 158) | `npx tsc --noEmit` — zero errors; direct URL access redirects when flag is false |

**Build command:** `npx vite build` (from `c:\automacoes\C8 Control`)  
**Type check:** `npx tsc --noEmit` (from `c:\automacoes\C8 Control`)  
**No existing test files** cover the changed modules; all verification is via type check and manual smoke test.
