# Pipeline & Stage Limits — Investigation Report

**Date:** 2025  
**Scope:** Read-only investigation of pipeline/stage tables, plan config, and limit enforcement in the C8 Control / CRM modules.

---

## Summary (answers first)

1. **Pipeline and stage tables exist in Banco A.** Tables: `client_crm_pipelines` and `client_crm_pipeline_stages`. No `conversion_stage` column exists yet — it must be added.

2. **`crm_client_plans` has no pipeline or stage limit fields.** The plan-level catalog (`c8_plans`) also lacks these fields. Both need new columns (`max_pipelines`, `max_stages`).

3. **Per-client overrides belong in C8TenantDetail → Configurações tab → new "CRM" sub-tab.** The existing sub-tabs are: Módulos, Dashboard, Integrações, Gerador de Links. A "CRM" sub-tab is the right place for per-client limit overrides.

4. **Pipeline creation calls `manage_crm_pipeline` RPC (action: 'create'). No default stages are seeded automatically — must be added as new logic.** The old seed function `seed_crm_pipeline_stages` seeds 5 legacy stages into the stageless pre-081 schema; it does not create a pipeline or use the new 6-stage names.

5. **Limits are purely hardcoded.** `MAX_STAGES = 12` appears as a frontend constant in 3 files. The DB enforces it in `check_crm_stage_limit()` trigger with `>= 12`. Neither reads from the plan or any config table.

6. **No existing default-stages logic matches the 6 required names.** The old `seed_crm_pipeline_stages` function seeds 5 different names (Leads, Qualificados, Proposta, Negociação, Ganhos) and does not attach them to a pipeline. The 6 required names (Lead, Contato, Negociação, Proposta, Contrato, Sem Sucesso) must be introduced as new logic inside `manage_crm_pipeline` on `action = 'create'`.

---

## Q1 — Pipeline and Stage Tables

### `public.client_crm_pipelines`
Defined in **migration `081_crm_leads_pipeline_custom_fields.sql`**.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `client_id` | UUID FK → clients | multi-tenant isolation |
| `organization_id` | UUID FK → organizations | |
| `name` | TEXT NOT NULL | |
| `description` | TEXT | |
| `is_default` | BOOLEAN NOT NULL DEFAULT false | enforced single-default by trigger `trg_crm_pipeline_single_default` |
| `created_at` | TIMESTAMPTZ | |
| `updated_at` | TIMESTAMPTZ | |

**Missing column:** `conversion_stage_id UUID REFERENCES client_crm_pipeline_stages(id)` — does not exist.

### `public.client_crm_pipeline_stages`
Originally created in **migration `065_bank_b_to_bank_a_migration.sql`**, then extended in **migration `081`** to add `pipeline_id`.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `client_id` | UUID FK → clients | |
| `organization_id` | UUID FK → organizations | |
| `name` | TEXT NOT NULL | |
| `"order"` | INTEGER NOT NULL DEFAULT 0 | |
| `color` | TEXT NOT NULL DEFAULT '#6366f1' | |
| `pipeline_id` | UUID FK → client_crm_pipelines | added by migration 081 |
| `bank_b_id` | UUID | legacy migration field |
| `created_at` | TIMESTAMPTZ | |

**Trigger enforcing limit:** `trg_crm_stage_limit` → `check_crm_stage_limit()` — raises exception when COUNT of stages per `pipeline_id` reaches `>= 12`. This trigger must be replaced with a dynamic limit read from the client's plan config.

**Compat views (from migration 077):**
- `public.crm_pipelines` → `SELECT * FROM public.client_crm_pipelines`
- `public.crm_pipeline_stages` → `SELECT * FROM public.client_crm_pipeline_stages`

---

## Q2 — Plan Table Structure

### `public.crm_client_plans` (original: `supabase/migrations/00118_crm_client_plans.sql`)
This is the per-client record (one row per client). Columns accumulated across migrations:

| Column | Type | Source migration |
|---|---|---|
| `id` | UUID PK | 00118 |
| `organization_id` | UUID FK | 00118 |
| `client_id` | UUID FK UNIQUE | 00118 |
| `plan_value` | NUMERIC(10,2) | 00118 |
| `modules` | TEXT[] | 00118 |
| `max_users` | INTEGER | 00118 |
| `due_day` | INTEGER (1–28) | 00118 |
| `subscription_status` | TEXT CHECK | 00118 |
| `modules_config` | JSONB NOT NULL DEFAULT '{}' | 042 |
| `c8_activation_status` | TEXT CHECK | 047 |
| `c8_activated_at` | TIMESTAMPTZ | 047 |
| `c8_activation_error` | TEXT | 047 |
| `c8_included` | BOOLEAN | 047 |
| `c8_included_contract_id` | UUID FK → contracts | 047 |
| `c8_free_access` | BOOLEAN | 048 |
| `free_access_until` | DATE | 048 |
| `free_access_reason` | TEXT | 048 |
| `plan_name` | TEXT | (present in `useC8Tenants.ts` select — added in a migration not numbered in `/migrations/`) |
| `c8_schema_updated_at` | TIMESTAMPTZ | (present in `useC8Tenants.ts` select) |
| `contract_start`, `contract_end` | DATE | (present in `useC8Tenants.ts` select) |
| `primary_user_email` | TEXT | (present in `useC8Tenants.ts` select) |
| `notes` | TEXT | (present in `useC8Tenants.ts` select) |
| `suspended_at` | TIMESTAMPTZ | (present in `useC8Tenants.ts` select) |
| `blocked_reason` | TEXT | (present in `useC8Tenants.ts` select) |

**Missing CRM limit columns:** `max_pipelines INTEGER`, `max_stages INTEGER` — neither exists.

### `public.c8_plans` (plan catalog — `supabase/migrations/00135_c8_plans_catalog.sql`)
This is the agency-level plan template. Columns:

| Column | Type |
|---|---|
| `id` | UUID PK |
| `organization_id` | UUID FK |
| `name` | TEXT NOT NULL UNIQUE(org) |
| `max_users` | INTEGER NOT NULL DEFAULT 1 |
| `monthly_value` | NUMERIC(10,2) |
| `billing_cycle` | TEXT CHECK (mensal/trimestral/semestral/anual) |
| `is_active` | BOOLEAN |

**Missing:** `max_pipelines INTEGER DEFAULT 3` and `max_stages INTEGER DEFAULT 12` — neither exists. These would serve as plan-level defaults, with per-client overrides stored in `crm_client_plans`.

---

## Q3 — Where Per-Client Overrides Are Set in C8 Control UI

**File:** `c:\automacoes\C8 Control\src\components\c8control\C8TenantDetail.tsx`

The modal has a top-level tab structure (`Tabs value={activeTab}`):
- `plano` — billing info, status, user counters, actions
- `usuarios` — user list
- `pagamentos` — payment history
- `notas-fiscais` — invoices (conditional on fiscal permission)
- `contratos` — contracts
- `configuracoes` — sub-tabs:
  - `modulos` — toggle switches for dashboard modules and feature flags (crm_enabled, agenda_enabled, etc.) + max_contacts, max_users
  - `bancodb` — dashboard slug config and UTM builder
  - `integracoes` — Meta/Ad integrations (C8AdIntegrationsTab)
  - `utm` — UTM link generator

**Recommended placement:** Add a new **`crm`** sub-tab inside `configuracoes`, alongside the existing sub-tabs. This sub-tab would show:
- `max_pipelines` (input field, per-client override, falls back to plan default)
- `max_stages` (input field, per-client override, falls back to plan default)
- `conversion_stage` designation (future: visible once per-pipeline config is richer)

The `modules_config` JSONB in `crm_client_plans` is already used to store per-client flags and limit overrides (e.g. `max_contacts`, `max_users` are stored there). The CRM limits could follow the same pattern — stored as `modules_config.max_pipelines` and `modules_config.max_stages` — OR stored as dedicated columns on `crm_client_plans`. **Dedicated columns are strongly preferred** for type safety, DB-side enforcement, and RPC readability.

---

## Q4 — Pipeline Creation Flow

### Client-side (dashboard)

The client creates pipelines from two entry points that share the same RPC:

**Entry point 1:** `c:\automacoes\CRM\src\components\crm\CrmSettingsPanel.tsx` (line 347)  
**Entry point 2:** `c:\automacoes\CRM\src\components\crm\PipelineSettingsModal.tsx` (line 213)  
**Entry point 3:** `c:\automacoes\C8 Control\src\pages\public-dashboard\components\CrmSettingsPanel.tsx` (line 417) — public dashboard version using `dc` (dashboard client)

All three call:
```ts
supabase.rpc("manage_crm_pipeline", {
  p_client_id: clientId,
  p_action: "create",
  p_name: name,
  p_is_default: isFirst,   // true only if no pipelines exist yet
})
```

### RPC: `manage_crm_pipeline` (defined in migration 081)

`action = 'create'`:
1. Validates `p_name` is not empty
2. Gets `organization_id` from `clients` table
3. `INSERT INTO client_crm_pipelines (client_id, organization_id, name, description, is_default)`
4. Returns `{ success: true, pipeline_id: UUID }`

**Currently does NOT:**
- Seed any default stages
- Check a pipeline count limit
- Create a `conversion_stage`

### After creation

The UI refreshes by calling `get_crm_data(p_client_id)` (migration 081, section 11), which returns:
```json
{
  "pipelines": [...],
  "stages": [...],       // stages for ALL pipelines
  "custom_fields": [...]
}
```

Stage data is loaded for the new pipeline, but it comes back empty because no stages are seeded.

---

## Q5 — Where Limits Are Enforced Today

### Frontend (all three files have identical logic)

```ts
const MAX_STAGES = 12;              // hardcoded constant
const canAddStage = stages.length < MAX_STAGES;
```

- `c:\automacoes\CRM\src\components\crm\CrmSettingsPanel.tsx` line 339
- `c:\automacoes\CRM\src\components\crm\PipelineSettingsModal.tsx` line 205
- `c:\automacoes\C8 Control\src\pages\public-dashboard\components\CrmSettingsPanel.tsx` line 399

The UI hides the "add stage" form when `canAddStage` is false. It shows the counter as `{stages.length}/{MAX_STAGES}`.

**There is no pipeline count limit** anywhere — no `MAX_PIPELINES` constant, no DB trigger, nothing.

### Database

`trg_crm_stage_limit` → `check_crm_stage_limit()` (migration 081, section 6):
```sql
IF (SELECT COUNT(*) FROM client_crm_pipeline_stages WHERE pipeline_id = NEW.pipeline_id ...) >= 12
  THEN RAISE EXCEPTION ...
```

This hardcodes 12 at the DB trigger level.  
**There is no DB-side pipeline count check.**

### No RPC returns plan-based limits

`get_crm_data` does not return any limit configuration. The frontend never reads limits from the plan — it only uses the hardcoded constant.

---

## Q6 — Default Stages

### Existing logic (does NOT match the requirement)

**`seed_crm_pipeline_stages(p_client_id UUID)`** (migration 065, section 16):
- Seeds into `client_crm_pipeline_stages` **without a `pipeline_id`** (pre-081 schema)
- Stage names: `Leads`, `Qualificados`, `Proposta`, `Negociação`, `Ganhos` — **5 stages**, different names
- Only called by n8n during CRM activation
- Has an idempotency guard (`IF EXISTS ... THEN RETURN skipped`)
- After migration 081, these stages have `pipeline_id = NULL` and are therefore invisible to the pipeline-aware UI

### Required behavior (new)

When `manage_crm_pipeline` creates a new pipeline, it must immediately seed **6 default stages** into `client_crm_pipeline_stages` with `pipeline_id = <new pipeline id>`:

| Order | Name | Suggested Color |
|---|---|---|
| 0 | Lead | `#6366f1` (indigo) |
| 1 | Contato | `#3b82f6` (blue) |
| 2 | Negociação | `#f59e0b` (amber) |
| 3 | Proposta | `#ec4899` (pink) |
| 4 | Contrato | `#10b981` (emerald) |
| 5 | Sem Sucesso | `#64748b` (slate) |

The client can alter or delete these after creation — no special protection needed beyond the existing leads-block guard.

---

## Minimum Change List

### Database changes

#### 1. `c8_plans` table — add limit columns (plan-level defaults)
```sql
ALTER TABLE public.c8_plans
  ADD COLUMN IF NOT EXISTS max_pipelines INTEGER NOT NULL DEFAULT 3
    CHECK (max_pipelines >= 1 AND max_pipelines <= 50),
  ADD COLUMN IF NOT EXISTS max_stages INTEGER NOT NULL DEFAULT 12
    CHECK (max_stages >= 1 AND max_stages <= 50);
```
Migration file: `migrations/177_crm_pipeline_limits.sql`

#### 2. `crm_client_plans` table — add per-client override columns
```sql
ALTER TABLE public.crm_client_plans
  ADD COLUMN IF NOT EXISTS max_pipelines INTEGER DEFAULT NULL,  -- NULL = use plan default
  ADD COLUMN IF NOT EXISTS max_stages INTEGER DEFAULT NULL;     -- NULL = use plan default
```
Migration file: same `177_crm_pipeline_limits.sql`

#### 3. `client_crm_pipelines` table — add conversion_stage_id column
```sql
ALTER TABLE public.client_crm_pipelines
  ADD COLUMN IF NOT EXISTS conversion_stage_id UUID
    REFERENCES public.client_crm_pipeline_stages(id) ON DELETE SET NULL;
```
Migration file: same `177_crm_pipeline_limits.sql`

#### 4. RPC `manage_crm_pipeline` — update `action = 'create'` to:
  a. Read the client's effective limits (`max_pipelines` from `crm_client_plans` override OR from `c8_plans` default OR fallback to 3)
  b. Reject creation if `COUNT(pipelines for this client) >= effective_max_pipelines`
  c. After INSERT, seed the 6 default stages (Lead, Contato, Negociação, Proposta, Contrato, Sem Sucesso) linked to the new `pipeline_id`
  d. Return the stage IDs in the response so the frontend can refresh immediately

#### 5. RPC `manage_crm_pipeline` — update `action = 'update'` to accept `p_conversion_stage_id UUID`
  - Allows the client to designate the conversion stage for a pipeline

#### 6. RPC `check_crm_stage_limit()` trigger — make it dynamic
  - Replace hardcoded `>= 12` with a lookup of the client's effective `max_stages`
  - Effective limit = `crm_client_plans.max_stages` (if not NULL) OR `c8_plans.max_stages` (via JOIN on client's plan) OR fallback `12`

#### 7. RPC `get_crm_data` — return effective limits in the response
  - Add `max_pipelines` and `max_stages` to the JSON payload so the frontend can read them dynamically instead of using a hardcoded constant

#### 8. New RPC `get_crm_limits(p_client_id UUID)` (optional, can be merged into get_crm_data)
  - Returns `{ max_pipelines, max_stages, pipeline_count }` for the client

### Frontend changes

#### 9. `CrmSettingsPanel.tsx` (3 copies: CRM repo + C8 Control public-dashboard + C8 Control CrmSection)
  - Replace `const MAX_STAGES = 12` with a value read from `crmData.max_stages` (returned by `get_crm_data`)
  - Add pipeline count guard: show "Limite de funis atingido" warning and hide "Novo Funil" button when `crmData.pipelines.length >= crmData.max_pipelines`

#### 10. `PipelineSettingsModal.tsx` (2 copies: CRM repo + C8 Control)
  - Same `MAX_STAGES` replacement as above

#### 11. `C8TenantDetail.tsx` — add "CRM" sub-tab inside "Configurações"
  - Two numeric inputs: "Máx. Funis" and "Máx. Etapas por Funil"
  - Both save to `crm_client_plans.max_pipelines` and `crm_client_plans.max_stages`
  - Display current plan defaults as placeholder/hint (e.g. "Padrão do plano: 3")
  - A null value in the field means "use plan default" — the UI should show an empty/cleared field to represent "sem override"

#### 12. `C8PlansManager.tsx` / `useC8Plans.ts` — add limit fields to plan form
  - Two numeric inputs: "Máx. Funis" (default 3) and "Máx. Etapas" (default 12)
  - Saved to `c8_plans.max_pipelines` and `c8_plans.max_stages`

#### 13. `types.ts` (CRM) — extend `CrmData` type
  - Add `max_pipelines: number` and `max_stages: number` fields
  - Add `conversion_stage_id?: string` to `CrmPipeline` type

### No Banco B changes
Confirmed: there is no Banco B. All tables are in Banco A (single Supabase project). No `bank_b_full_schema.sql` changes are needed.

---

## Existing default stages conflict

The old `seed_crm_pipeline_stages` RPC (migration 065) must remain untouched — it may still be called by n8n for legacy flow. It inserts stages with `pipeline_id = NULL`; those stages are invisible to the pipeline-aware UI introduced in migration 081. They do not conflict with the new 6-stage seed inside `manage_crm_pipeline`.

---

## File / Symbol Reference Table

| File | Symbol / Line | Relevance |
|---|---|---|
| `migrations/065_bank_b_to_bank_a_migration.sql` | `client_crm_pipeline_stages` CREATE TABLE | Stage schema origin |
| `migrations/081_crm_leads_pipeline_custom_fields.sql` | `client_crm_pipelines` CREATE TABLE; `manage_crm_pipeline` RPC; `check_crm_stage_limit` trigger | Pipeline schema + all CRUD RPCs |
| `migrations/00118_crm_client_plans.sql` | `crm_client_plans` CREATE TABLE | Plan record schema (original) |
| `migrations/042_crm_client_plans_modules_config.sql` | ADD COLUMN `modules_config` | JSONB config field |
| `migrations/047_c8_activation_flow.sql` | ADD COLUMN `c8_activation_status` etc. | Activation fields |
| `migrations/00135_c8_plans_catalog.sql` | `c8_plans` CREATE TABLE | Plan catalog schema |
| `CRM/src/components/crm/CrmSettingsPanel.tsx` | `MAX_STAGES = 12` line 339; `createPipeline()` line 347 | Hardcoded limit; create call |
| `CRM/src/components/crm/PipelineSettingsModal.tsx` | `MAX_STAGES = 12` line 205 | Hardcoded limit |
| `C8 Control/src/pages/public-dashboard/components/CrmSettingsPanel.tsx` | `MAX_STAGES = 12` line 399 | Hardcoded limit (public dashboard) |
| `C8 Control/src/components/c8control/C8TenantDetail.tsx` | `activeSubTab` tabs; `modules_config` save (line ~350) | Where to add CRM sub-tab |
| `C8 Control/src/components/c8control/C8PlansManager.tsx` | plan form fields | Where to add limit inputs |
| `C8 Control/src/hooks/useC8Plans.ts` | `C8Plan` interface | Needs `max_pipelines`, `max_stages` |
| `C8 Control/src/hooks/useC8Tenants.ts` | `C8Tenant` interface; select query | Needs `max_pipelines`, `max_stages` fields |
