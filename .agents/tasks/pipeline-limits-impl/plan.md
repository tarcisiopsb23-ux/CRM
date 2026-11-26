# Implementation Plan — Pipeline & Stage Limits

**Task:** Add configurable pipeline and stage limits, default stage seeding, and conversion stage designation to C8 Control / CRM.  
**Migration number in C8 Control:** 177  
**Mirror migration in CRM repo:** 175 (highest numbered file is `174_custom_flow_per_channel.sql`)

---

## Steps

- [ ] 1. **Read migration 081 in full before writing any SQL**  
      The file `c:\automacoes\C8 Control\migrations\081_crm_leads_pipeline_custom_fields.sql` defines the current signatures for `manage_crm_pipeline`, `get_crm_data`, and `check_crm_stage_limit`. Read sections 6, 11, and 14 completely before writing the replacement bodies in step 2. The file is large; read with offset 780 to get the remainder if the first read truncates.  
      Files to read: `c:\automacoes\C8 Control\migrations\081_crm_leads_pipeline_custom_fields.sql`  
      Verify: No code produced in this step — read only.

- [ ] 2. **Create `c:\automacoes\C8 Control\migrations\177_crm_pipeline_limits.sql`**  
      Write the entire migration as a single file. All DDL must be idempotent. Sections in order:

      **A — Column additions on `c8_plans`:**
      ```sql
      ALTER TABLE public.c8_plans
        ADD COLUMN IF NOT EXISTS max_pipelines INTEGER NOT NULL DEFAULT 3
          CHECK (max_pipelines >= 1 AND max_pipelines <= 50),
        ADD COLUMN IF NOT EXISTS max_stages INTEGER NOT NULL DEFAULT 12
          CHECK (max_stages >= 1 AND max_stages <= 50);
      ```

      **B — Column additions on `crm_client_plans`:**
      ```sql
      ALTER TABLE public.crm_client_plans
        ADD COLUMN IF NOT EXISTS max_pipelines INTEGER DEFAULT NULL
          CHECK (max_pipelines IS NULL OR (max_pipelines >= 1 AND max_pipelines <= 50)),
        ADD COLUMN IF NOT EXISTS max_stages INTEGER DEFAULT NULL
          CHECK (max_stages IS NULL OR (max_stages >= 1 AND max_stages <= 50));
      ```

      **C — Column addition on `client_crm_pipelines`:**
      ```sql
      ALTER TABLE public.client_crm_pipelines
        ADD COLUMN IF NOT EXISTS conversion_stage_id UUID
          REFERENCES public.client_crm_pipeline_stages(id) ON DELETE SET NULL;
      ```

      **D — New helper RPC `get_crm_effective_limits`:**
      ```sql
      CREATE OR REPLACE FUNCTION public.get_crm_effective_limits(p_client_id UUID)
      RETURNS TABLE(eff_max_pipelines INTEGER, eff_max_stages INTEGER)
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public
      AS $$
      DECLARE
        v_override_pipelines INTEGER;
        v_override_stages    INTEGER;
        v_plan_pipelines     INTEGER;
        v_plan_stages        INTEGER;
      BEGIN
        -- Per-client overrides
        SELECT ccp.max_pipelines, ccp.max_stages
          INTO v_override_pipelines, v_override_stages
          FROM public.crm_client_plans ccp
         WHERE ccp.client_id = p_client_id;

        -- Plan-level defaults via plan_name join
        SELECT p.max_pipelines, p.max_stages
          INTO v_plan_pipelines, v_plan_stages
          FROM public.crm_client_plans ccp
          JOIN public.c8_plans p
            ON p.name = ccp.plan_name
           AND p.organization_id = ccp.organization_id
         WHERE ccp.client_id = p_client_id;

        RETURN QUERY SELECT
          COALESCE(v_override_pipelines, v_plan_pipelines, 3)::INTEGER,
          COALESCE(v_override_stages,    v_plan_stages,    12)::INTEGER;
      END;
      $$;

      GRANT EXECUTE ON FUNCTION public.get_crm_effective_limits(UUID)
        TO authenticated, anon, service_role;
      ```

      **E — Replace `check_crm_stage_limit` with dynamic limit lookup:**  
      Write `CREATE OR REPLACE FUNCTION public.check_crm_stage_limit()` that calls `get_crm_effective_limits(NEW.client_id)` to obtain `eff_max_stages`, then raises an exception when the existing stage count for `NEW.pipeline_id` (excluding the row being inserted via `id <> COALESCE(NEW.id, gen_random_uuid())`) is `>= eff_max_stages`. The error message must be: `'stage_limit_reached: limite de ' || eff_max_stages || ' etapas por funil atingido'`. Then drop and recreate the trigger:
      ```sql
      DROP TRIGGER IF EXISTS trg_crm_stage_limit ON public.client_crm_pipeline_stages;
      CREATE TRIGGER trg_crm_stage_limit
        BEFORE INSERT ON public.client_crm_pipeline_stages
        FOR EACH ROW EXECUTE FUNCTION public.check_crm_stage_limit();
      ```

      **F — Full replacement of `manage_crm_pipeline`:**  
      Add parameter `p_conversion_stage_id UUID DEFAULT NULL` to the existing parameter list. Keep all existing parameters and their DEFAULT values exactly as in migration 081 section 14. The new function signature is:
      ```sql
      CREATE OR REPLACE FUNCTION public.manage_crm_pipeline(
        p_client_id           UUID,
        p_action              TEXT,
        p_pipeline_id         UUID    DEFAULT NULL,
        p_name                TEXT    DEFAULT NULL,
        p_description         TEXT    DEFAULT NULL,
        p_is_default          BOOLEAN DEFAULT NULL,
        p_conversion_stage_id UUID    DEFAULT NULL
      )
      ```

      In the `'create'` branch, after the name-empty guard, before the INSERT:
      1. Call `SELECT eff_max_pipelines INTO v_max_pipelines FROM get_crm_effective_limits(p_client_id)`.
      2. Count existing pipelines: `SELECT COUNT(*) INTO v_count FROM public.client_crm_pipelines WHERE client_id = p_client_id`.
      3. If `v_count >= v_max_pipelines` then `RETURN jsonb_build_object('success', false, 'error', 'pipeline_limit_reached: limite de ' || v_max_pipelines || ' funis atingido')`.
      4. Do the pipeline INSERT (unchanged from 081).
      5. After getting `v_id` from RETURNING, INSERT 6 default stages in a VALUES list:
         ```sql
         INSERT INTO public.client_crm_pipeline_stages
           (client_id, organization_id, pipeline_id, name, color, "order")
         VALUES
           (p_client_id, v_org_id, v_id, 'Lead',        '#6366f1', 0),
           (p_client_id, v_org_id, v_id, 'Contato',     '#3b82f6', 1),
           (p_client_id, v_org_id, v_id, 'Negociação',  '#f59e0b', 2),
           (p_client_id, v_org_id, v_id, 'Proposta',    '#ec4899', 3),
           (p_client_id, v_org_id, v_id, 'Contrato',    '#10b981', 4),
           (p_client_id, v_org_id, v_id, 'Sem Sucesso', '#64748b', 5);
         ```
         Collect the inserted stage IDs: use `RETURNING id` into an array variable `v_stage_ids UUID[]` (accumulate with `ARRAY_AGG` or loop — a single INSERT ... RETURNING with `ARRAY(SELECT id FROM ...)` is cleanest).
      6. Return: `jsonb_build_object('success', true, 'pipeline_id', v_id, 'stage_ids', v_stage_ids)`.

      In the `'update'` branch, after the existing UPDATE of name/description/is_default, add:
      ```sql
      IF p_conversion_stage_id IS NOT NULL THEN
        UPDATE public.client_crm_pipelines
           SET conversion_stage_id = p_conversion_stage_id
         WHERE id = p_pipeline_id AND client_id = p_client_id;
      END IF;
      ```

      Keep the `'delete'` branch exactly as in 081.

      Declare the following additional local variables at the top of the DECLARE block:
      `v_max_pipelines INTEGER; v_stage_ids UUID[];`

      GRANT at the end:
      ```sql
      GRANT EXECUTE ON FUNCTION public.manage_crm_pipeline(UUID,TEXT,UUID,TEXT,TEXT,BOOLEAN,UUID)
        TO authenticated, anon, service_role;
      ```

      **G — Full replacement of `get_crm_data`:**  
      Keep the pipelines, stages, and custom-fields queries unchanged, but make these additions:
      1. At the top of DECLARE, add:
         ```sql
         v_eff_max_pipelines INTEGER;
         v_eff_max_stages    INTEGER;
         v_pipeline_count    INTEGER;
         ```
      2. Before building the final RETURN, call:
         ```sql
         SELECT eff_max_pipelines, eff_max_stages
           INTO v_eff_max_pipelines, v_eff_max_stages
           FROM get_crm_effective_limits(p_client_id);
         SELECT COUNT(*) INTO v_pipeline_count
           FROM public.client_crm_pipelines WHERE client_id = p_client_id;
         ```
      3. In the pipelines aggregation query, add `'conversion_stage_id', conversion_stage_id` to the `jsonb_build_object` call (alongside `id`, `name`, `description`, `is_default`, `created_at`).
      4. Add `'max_pipelines', v_eff_max_pipelines, 'max_stages', v_eff_max_stages, 'pipeline_count', v_pipeline_count` to the top-level `jsonb_build_object` returned at the end (alongside `'pipelines'`, `'stages'`, `'custom_fields'`).

      GRANT:
      ```sql
      GRANT EXECUTE ON FUNCTION public.get_crm_data(UUID)
        TO authenticated, anon, service_role;
      ```

      **H — Schema migration record:**
      ```sql
      INSERT INTO public.schema_migrations (version)
      VALUES ('177_crm_pipeline_limits')
      ON CONFLICT (version) DO NOTHING;
      ```

      Files: `c:\automacoes\C8 Control\migrations\177_crm_pipeline_limits.sql`  
      Verify: File is syntactically valid SQL. Run `Select-String -Path 'c:\automacoes\C8 Control\migrations\177_crm_pipeline_limits.sql' -Pattern 'IF NOT EXISTS|OR REPLACE|ON CONFLICT'` and confirm all DDL statements use idempotent forms.

- [ ] 3. **Create the CRM repo mirror migration `c:\automacoes\CRM\migrations\175_crm_pipeline_limits.sql`**  
      Copy the content of `177_crm_pipeline_limits.sql` verbatim. Only change the schema_migrations INSERT version string to `'175_crm_pipeline_limits'`.  
      Files: `c:\automacoes\CRM\migrations\175_crm_pipeline_limits.sql`  
      Verify: `(Get-Content 'c:\automacoes\CRM\migrations\175_crm_pipeline_limits.sql' -Raw) -match '175_crm_pipeline_limits'` returns True.

- [ ] 4. **Update `CrmData` and `CrmPipeline` types — both repos**  
      Both repos have an identical `types.ts` at `src/components/crm/types.ts`. Apply the same changes to both files.

      In `CrmPipeline`, add:
      ```ts
      conversion_stage_id?: string | null;
      ```
      In `CrmData`, add:
      ```ts
      max_pipelines: number;
      max_stages: number;
      pipeline_count: number;
      ```
      These additions are purely additive — no existing fields change.

      Files:
      - `c:\automacoes\CRM\src\components\crm\types.ts`
      - `c:\automacoes\C8 Control\src\components\crm\types.ts`

      Verify: `npx tsc --noEmit -p tsconfig.app.json` from both `c:\automacoes\CRM` and `c:\automacoes\C8 Control` exits without new errors.

- [ ] 5. **Update `CrmSettingsPanel.tsx` in the CRM repo — limits and conversion stage**  
      File: `c:\automacoes\CRM\src\components\crm\CrmSettingsPanel.tsx`  
      Read the full file first. Make these changes:

      A. Replace the constant on line 339:
      ```ts
      // Before:
      const MAX_STAGES = 12;
      // After:
      const MAX_STAGES = crmData?.max_stages ?? 12;
      ```

      B. Immediately after `const MAX_STAGES` line, add:
      ```ts
      const MAX_PIPELINES = crmData?.max_pipelines ?? 3;
      const canAddPipeline = (crmData?.pipelines?.length ?? 0) < MAX_PIPELINES;
      ```

      C. In the "Funis" section header row (the `<div className="flex items-center justify-between">` containing the "Novo Funil" button), wrap the button with a conditional: render it only when `canAddPipeline`, and when `!canAddPipeline` render instead:
      ```tsx
      <span className="flex items-center gap-1.5 text-xs text-amber-400">
        <AlertTriangle className="h-3.5 w-3.5" />
        Limite de {MAX_PIPELINES} funis atingido
      </span>
      ```

      D. Add a conversion stage selector inside each pipeline row in the pipeline list (the `crmData.pipelines.map(pipeline => ...)` block). After the existing action buttons, add a `<Select>` that:
      - Shows the stages of that pipeline as options (filter `crmData.stages` by `pipeline_id === pipeline.id`).
      - Is labeled visually with `title="Etapa de Conversão"` on the trigger.
      - Has current value `pipeline.conversion_stage_id ?? ""`.
      - On `onValueChange`: calls `supabase.rpc("manage_crm_pipeline", { p_client_id: clientId, p_action: "update", p_pipeline_id: pipeline.id, p_conversion_stage_id: stageId })` then calls `onRefresh()`.
      - Use a small `<Select>` with `SelectTrigger` styled similarly to the existing UI (`h-7 text-xs border-slate-600 text-slate-300 bg-slate-900`).
      - Wrap the Select in a `div` with `onClick={e => e.stopPropagation()}` to prevent selecting the pipeline row.

      E. In the stages list header where the stage count is displayed:
      ```tsx
      // Before (approximate):
      {stages.length}/{MAX_STAGES}
      // After:
      {stages.length}/{MAX_STAGES}
      ```
      No change needed here — it already uses `MAX_STAGES` which now reads from `crmData`.

      F. In the stage limit warning text, update the hardcoded "12" to `MAX_STAGES`:
      ```tsx
      // Before:
      Limite de 12 etapas atingido...
      // After:
      Limite de {MAX_STAGES} etapas atingido...
      ```

      G. In the stage that is designated as conversion stage (in `StageRow`), add a visual indicator: when `stage.id === activePipeline?.conversion_stage_id`, render a `<Star className="h-3 w-3 fill-amber-400 text-amber-400" />` icon next to the stage name in the non-editing view.

      Verify: `npx tsc --noEmit -p tsconfig.app.json` from `c:\automacoes\CRM` exits without new errors introduced by this file.

- [ ] 6. **Update `PipelineSettingsModal.tsx` in the CRM repo**  
      File: `c:\automacoes\CRM\src\components\crm\PipelineSettingsModal.tsx`  
      Read the full file first. Apply changes identical to step 5 A, B, C, F only (no conversion stage selector in this modal — it already has a narrower scope). Specifically:

      A. Replace `const MAX_STAGES = 12` with `const MAX_STAGES = crmData?.max_stages ?? 12`.  
      B. Add `const MAX_PIPELINES = crmData?.max_pipelines ?? 3` and `const canAddPipeline = (crmData?.pipelines?.length ?? 0) < MAX_PIPELINES` immediately after.  
      C. In the "Novo Funil" button section, hide the button when `!canAddPipeline` and show the limit warning instead (same pattern as step 5C).  
      F. Replace the hardcoded "12" in the stage limit warning text with `{MAX_STAGES}`.  
      Also replace hardcoded "12" in the max stages alert text: `Limite máximo de 12 etapas atingido` → `Limite máximo de {MAX_STAGES} etapas atingido`.

      Verify: `npx tsc --noEmit -p tsconfig.app.json` from `c:\automacoes\CRM` exits without new errors.

- [ ] 7. **Update `PipelineSettingsModal.tsx` in C8 Control (`c:\automacoes\C8 Control\src\components\crm\PipelineSettingsModal.tsx`)**  
      This file is a copy of the CRM repo version at `c:\automacoes\C8 Control\src\components\crm\PipelineSettingsModal.tsx`. Read it in full first. Apply identical changes to step 6: replace `MAX_STAGES = 12`, add `MAX_PIPELINES` / `canAddPipeline`, gate the "Novo Funil" button, replace hardcoded "12" strings in warning messages.  
      Files: `c:\automacoes\C8 Control\src\components\crm\PipelineSettingsModal.tsx`  
      Verify: `npx tsc --noEmit -p tsconfig.app.json` from `c:\automacoes\C8 Control` exits without new errors introduced by this file.

- [ ] 8. **Update the public-dashboard `CrmSettingsPanel.tsx` in C8 Control**  
      File: `c:\automacoes\C8 Control\src\pages\public-dashboard\components\CrmSettingsPanel.tsx`  
      Read the full file first (the existing read shows it has inline type definitions; `CrmPipeline` and `CrmData` are defined locally rather than imported from `types.ts`).

      A. Find the local `CrmPipeline` interface (around the type definitions block near the top of the file) and add `conversion_stage_id?: string | null`.  
      B. Find the local `CrmData` interface (or the `crmData` prop type) and add `max_pipelines?: number; max_stages?: number; pipeline_count?: number`.  
      C. Replace `const MAX_STAGES = 12` (at the line equivalent to the original line 399) with `const MAX_STAGES = crmData?.max_stages ?? 12`.  
      D. Add immediately after: `const MAX_PIPELINES = crmData?.max_pipelines ?? 3` and `const canAddPipeline = (crmData?.pipelines?.length ?? 0) < MAX_PIPELINES`.  
      E. Gate the "Novo Funil" button: when `!canAddPipeline`, hide the button and show `<span className="flex items-center gap-1.5 text-xs text-amber-400"><AlertTriangle className="h-3.5 w-3.5" />Limite de {MAX_PIPELINES} funis atingido</span>`.  
      F. Replace hardcoded "12" strings in limit warning messages with `{MAX_STAGES}`.  
      G. Add conversion stage selector per pipeline with the same pattern as step 5D, but using `dc.rpc(...)` instead of `supabase.rpc(...)` (this file uses `dc` — the dashboard client obtained from `useDynamicClient`).  
      H. In the `StageRow` sub-component (or the stage list render), show the star indicator on the conversion stage as in step 5G. The `activePipeline` object is available in scope; pass `conversion_stage_id` down to `StageRow` via a prop if needed, or reference `activePipeline.conversion_stage_id` directly in the parent render.

      Verify: `npx tsc --noEmit -p tsconfig.app.json` from `c:\automacoes\C8 Control` exits without new errors introduced by this file.

- [ ] 9. **Update `useC8Plans.ts` — add limit fields to the `C8Plan` interface**  
      File: `c:\automacoes\C8 Control\src\hooks\useC8Plans.ts`  
      In the `C8Plan` interface, add after `max_users: number`:
      ```ts
      max_pipelines: number;
      max_stages: number;
      ```
      No other changes to this file.  
      Files: `c:\automacoes\C8 Control\src\hooks\useC8Plans.ts`  
      Verify: No TypeScript errors from this file after the change.

- [ ] 10. **Update `C8PlansManager.tsx` — add limit fields to plan form**  
       File: `c:\automacoes\C8 Control\src\components\c8control\C8PlansManager.tsx`  
       Read the full file first.

       A. In `emptyForm()`, add:
       ```ts
       max_pipelines: "3",
       max_stages: "12",
       ```

       B. In `openEdit(plan)`, add to the form state initialization:
       ```ts
       max_pipelines: String(plan.max_pipelines ?? 3),
       max_stages: String(plan.max_stages ?? 12),
       ```

       C. In `handleSave()`, add parsing and validation:
       ```ts
       const maxPipelines = parseInt(form.max_pipelines);
       const maxStages = parseInt(form.max_stages);
       if (isNaN(maxPipelines) || maxPipelines < 1 || maxPipelines > 50) {
         toast.error("Máx. funis deve ser entre 1 e 50."); return;
       }
       if (isNaN(maxStages) || maxStages < 1 || maxStages > 50) {
         toast.error("Máx. etapas deve ser entre 1 e 50."); return;
       }
       ```
       Add `max_pipelines: maxPipelines` and `max_stages: maxStages` to the `upsert.mutateAsync(...)` payload object.

       D. In the table header row, add `<TableHead>Funis / Etapas</TableHead>` after the `Máx. Usuários` column.  
       In the table body rows, add `<TableCell>{p.max_pipelines ?? 3} / {p.max_stages ?? 12}</TableCell>` after the `max_users` cell.

       E. In the create/edit dialog form, add two numeric inputs inside the existing `grid grid-cols-2 gap-4` div (or add a new grid row below it):
       ```tsx
       <div className="grid grid-cols-2 gap-4">
         <div className="space-y-1">
           <Label className="text-xs">Máx. Funis (1–50)</Label>
           <Input type="number" min={1} max={50}
             value={form.max_pipelines}
             onChange={(e) => setForm(f => ({ ...f, max_pipelines: e.target.value }))} />
         </div>
         <div className="space-y-1">
           <Label className="text-xs">Máx. Etapas (1–50)</Label>
           <Input type="number" min={1} max={50}
             value={form.max_stages}
             onChange={(e) => setForm(f => ({ ...f, max_stages: e.target.value }))} />
         </div>
       </div>
       ```

       Files: `c:\automacoes\C8 Control\src\components\c8control\C8PlansManager.tsx`  
       Verify: No TypeScript errors introduced. The form state type infers correctly.

- [ ] 11. **Add "CRM" sub-tab to `C8TenantDetail.tsx` in C8 Control**  
       File: `c:\automacoes\C8 Control\src\components\c8control\C8TenantDetail.tsx`  
       Read the file around lines 806–975 (the `<TabsContent value="configuracoes">` block) before editing.

       A. In the `<TabsList>`, add a new trigger after the existing four triggers:
       ```tsx
       <TabsTrigger value="crm">CRM</TabsTrigger>
       ```

       B. Add state variables for the CRM limits sub-tab near the other state declarations (around line 242):
       ```ts
       const [crmMaxPipelines, setCrmMaxPipelines] = useState<string>("");
       const [crmMaxStages, setCrmMaxStages]       = useState<string>("");
       const [isSavingCrmLimits, setIsSavingCrmLimits] = useState(false);
       const [crmLimitsLoaded, setCrmLimitsLoaded] = useState(false);
       ```

       C. Add a `useEffect` that loads the current override values when the CRM sub-tab becomes active. Place it near the other effects:
       ```ts
       useEffect(() => {
         if (activeSubTab !== "crm" || crmLimitsLoaded) return;
         (async () => {
           const { data } = await supabase
             .from("crm_client_plans")
             .select("max_pipelines, max_stages")
             .eq("client_id", tenant.client_id)
             .maybeSingle();
           setCrmMaxPipelines(data?.max_pipelines != null ? String(data.max_pipelines) : "");
           setCrmMaxStages(data?.max_stages != null ? String(data.max_stages) : "");
           setCrmLimitsLoaded(true);
         })();
       }, [activeSubTab, crmLimitsLoaded, tenant.client_id]);
       ```

       D. Add the save handler near the other handlers (after `handleSaveModules`):
       ```ts
       const handleSaveCrmLimits = async () => {
         setIsSavingCrmLimits(true);
         try {
           const max_pipelines = crmMaxPipelines !== "" ? parseInt(crmMaxPipelines) : null;
           const max_stages    = crmMaxStages    !== "" ? parseInt(crmMaxStages)    : null;
           const { error } = await supabase
             .from("crm_client_plans")
             .update({ max_pipelines, max_stages })
             .eq("client_id", tenant.client_id);
           if (error) throw error;
           toast.success("Limites de CRM salvos.");
         } catch (e: any) {
           toast.error(e.message ?? "Erro ao salvar limites de CRM.");
         } finally {
           setIsSavingCrmLimits(false);
         }
       };
       ```

       E. Add the new `<TabsContent value="crm">` block after the existing `</TabsContent>` that closes the `utm` sub-tab (before the closing `</Tabs>` tag of the sub-tab group):
       ```tsx
       {/* Sub-aba: CRM */}
       <TabsContent value="crm" className="space-y-4">
         <p className="text-xs font-black uppercase tracking-widest text-slate-500">Limites do CRM</p>
         <p className="text-xs text-muted-foreground">
           Deixe em branco para usar o padrão do plano. Preencha para sobrescrever individualmente.
         </p>
         <div className="grid grid-cols-2 gap-3">
           <div className="grid gap-1.5">
             <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
               Máx. Funis
             </label>
             <Input
               type="number" min={1} max={50}
               value={crmMaxPipelines}
               placeholder="Padrão: 3"
               onChange={e => setCrmMaxPipelines(e.target.value)}
               disabled={!canEdit}
               className="h-8 text-sm"
             />
           </div>
           <div className="grid gap-1.5">
             <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
               Máx. Etapas por Funil
             </label>
             <Input
               type="number" min={1} max={50}
               value={crmMaxStages}
               placeholder="Padrão: 12"
               onChange={e => setCrmMaxStages(e.target.value)}
               disabled={!canEdit}
               className="h-8 text-sm"
             />
           </div>
         </div>
         {canEdit && (
           <Button onClick={handleSaveCrmLimits} disabled={isSavingCrmLimits} className="w-full" size="sm">
             {isSavingCrmLimits
               ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
               : <Settings2 className="h-3.5 w-3.5 mr-1.5" />}
             Salvar Limites de CRM
           </Button>
         )}
       </TabsContent>
       ```

       Files: `c:\automacoes\C8 Control\src\components\c8control\C8TenantDetail.tsx`  
       Verify: `npx tsc --noEmit -p tsconfig.app.json` from `c:\automacoes\C8 Control` exits without new errors introduced by this file. The `useEffect` and `useState` imports are already present in the file.

- [ ] 12. **Apply the same `C8TenantDetail.tsx` changes to the CRM repo copy**  
       File: `c:\automacoes\CRM\src\components\c8control\C8TenantDetail.tsx`  
       The CRM repo contains a copy of this component (`grep_search` confirmed it at that path). Read it first, then apply changes A through E from step 11 identically. The only expected difference is that this file uses `supabase` from `@/lib/supabase` — confirm the import before proceeding.  
       Files: `c:\automacoes\CRM\src\components\c8control\C8TenantDetail.tsx`  
       Verify: `npx tsc --noEmit -p tsconfig.app.json` from `c:\automacoes\CRM` exits without new errors.

- [ ] 13. **TypeScript compilation check and fix**  
       Run `npx tsc --noEmit -p tsconfig.app.json` from `c:\automacoes\C8 Control`. Fix any errors that are new (introduced by this feature), ignoring pre-existing errors in `ClauseEditor.tsx` and `PerformancePage.tsx`. Then run the same command from `c:\automacoes\CRM` and fix any new errors there.  
       Verify: Both `npx tsc --noEmit -p tsconfig.app.json` runs exit without new errors attributable to the feature changes.

- [ ] 14. **Commit all changes**  
       From `c:\automacoes\C8 Control`, stage and commit the migration and all frontend changes:
       ```
       git add migrations/177_crm_pipeline_limits.sql src/components/c8control/C8TenantDetail.tsx src/components/c8control/C8PlansManager.tsx src/hooks/useC8Plans.ts src/components/crm/PipelineSettingsModal.tsx src/components/crm/types.ts src/pages/public-dashboard/components/CrmSettingsPanel.tsx
       git commit -m "feat: pipeline and stage limits, default stages, conversion stage designation"
       ```
       From `c:\automacoes\CRM`, stage and commit:
       ```
       git add migrations/175_crm_pipeline_limits.sql src/components/crm/types.ts src/components/crm/CrmSettingsPanel.tsx src/components/crm/PipelineSettingsModal.tsx src/components/c8control/C8TenantDetail.tsx
       git commit -m "feat: pipeline and stage limits, default stages, conversion stage designation"
       ```
       Verify: `git log --oneline -1` in each repo shows the new commit.

---

## Digest

### Files touched

| File | Block / Symbol | Covered by |
|---|---|---|
| `c:\automacoes\C8 Control\migrations\177_crm_pipeline_limits.sql` | Entire new file: sections A–H | Manual DB execution |
| `c:\automacoes\CRM\migrations\175_crm_pipeline_limits.sql` | Identical copy of above with version string `175_crm_pipeline_limits` | Manual DB execution |
| `c:\automacoes\CRM\src\components\crm\types.ts` | `CrmPipeline` interface (+`conversion_stage_id`); `CrmData` interface (+`max_pipelines`, `max_stages`, `pipeline_count`) | `npx tsc --noEmit` from `c:\automacoes\CRM` |
| `c:\automacoes\C8 Control\src\components\crm\types.ts` | Same additions as CRM repo `types.ts` (identical file, independent copy) | `npx tsc --noEmit` from `c:\automacoes\C8 Control` |
| `c:\automacoes\CRM\src\components\crm\CrmSettingsPanel.tsx` | `MAX_STAGES` constant (line ~339); new `MAX_PIPELINES`/`canAddPipeline`; "Novo Funil" button gate; conversion stage `<Select>`; stage star indicator | `npx tsc --noEmit` from `c:\automacoes\CRM` |
| `c:\automacoes\CRM\src\components\crm\PipelineSettingsModal.tsx` | `MAX_STAGES` constant (line ~205); new `MAX_PIPELINES`/`canAddPipeline`; button gate; hardcoded "12" in warning text | `npx tsc --noEmit` from `c:\automacoes\CRM` |
| `c:\automacoes\C8 Control\src\components\crm\PipelineSettingsModal.tsx` | Same as CRM version above | `npx tsc --noEmit` from `c:\automacoes\C8 Control` |
| `c:\automacoes\C8 Control\src\pages\public-dashboard\components\CrmSettingsPanel.tsx` | Local `CrmPipeline`/`CrmData` interfaces; `MAX_STAGES` constant (line ~399); `MAX_PIPELINES`/`canAddPipeline`; button gate; conversion stage `<Select>` using `dc.rpc`; star indicator | `npx tsc --noEmit` from `c:\automacoes\C8 Control` |
| `c:\automacoes\C8 Control\src\hooks\useC8Plans.ts` | `C8Plan` interface (+`max_pipelines: number`, `max_stages: number`) | `npx tsc --noEmit` from `c:\automacoes\C8 Control` |
| `c:\automacoes\C8 Control\src\components\c8control\C8PlansManager.tsx` | `emptyForm()` (+2 fields); `openEdit()` (+2 fields); `handleSave()` (+parse/validate/upsert); table header/row; dialog form inputs | `npx tsc --noEmit` from `c:\automacoes\C8 Control` |
| `c:\automacoes\C8 Control\src\components\c8control\C8TenantDetail.tsx` | `<TabsList>` (+`crm` trigger); 4 new state vars; `useEffect` for load; `handleSaveCrmLimits`; new `<TabsContent value="crm">` block | `npx tsc --noEmit` from `c:\automacoes\C8 Control` |
| `c:\automacoes\CRM\src\components\c8control\C8TenantDetail.tsx` | Same additions as C8 Control version | `npx tsc --noEmit` from `c:\automacoes\CRM` |

### Key facts from code read

- **Highest CRM migration number:** `174_custom_flow_per_channel.sql` → new file is `175_crm_pipeline_limits.sql`.
- **`manage_crm_pipeline` current signature** (migration 081 section 14): `(p_client_id UUID, p_action TEXT, p_pipeline_id UUID DEFAULT NULL, p_name TEXT DEFAULT NULL, p_description TEXT DEFAULT NULL, p_is_default BOOLEAN DEFAULT NULL)`. New param appended: `p_conversion_stage_id UUID DEFAULT NULL`.
- **`get_crm_data` current body** (migration 081 section 11): builds `v_pipelines`, `v_stages`, `v_fields` and returns `jsonb_build_object('pipelines', v_pipelines, 'stages', v_stages, 'custom_fields', v_fields)`. Pipeline objects include: `id, name, description, is_default, created_at`.
- **`check_crm_stage_limit` current body** (migration 081 section 6): hardcodes `>= 12` count check. The trigger is named `trg_crm_stage_limit` on `client_crm_pipeline_stages` BEFORE INSERT.
- **`crm_client_plans` save pattern** in `C8TenantDetail.tsx`: `supabase.from("crm_client_plans").update(payload).eq("client_id", tenant.client_id)` — the row already exists (guarded by `maybeSingle()` check). The same `.update()` pattern can be used for CRM limits without needing an upsert.
- **`C8TenantDetail.tsx` sub-tab structure**: `<TabsList>` with values `modulos`, `bancodb`, `integracoes`, `utm`. New `crm` tab goes after `utm`. Closing `</Tabs>` follows the UTM `</TabsContent>`.
- **Public-dashboard CrmSettingsPanel** uses `dc` (from `useDynamicClient`) for all RPC calls, not the shared `supabase` client. The conversion stage selector must use `dc.rpc(...)`.
- **CRM repo `PipelineSettingsModal`**: `const MAX_STAGES = 12` on line 205; `crmData` is passed as a prop of type `CrmData` — after step 4 adds `max_stages`/`max_pipelines` to `CrmData`, `crmData.max_stages` will be available.
- **C8 Control `PipelineSettingsModal`** (`src/components/crm/PipelineSettingsModal.tsx`): identical structure to CRM repo version; also has `const MAX_STAGES = 12` and receives `crmData: CrmData` prop. The `CrmData` type it imports is from `./types` — this file already exists at `c:\automacoes\C8 Control\src\components\crm\types.ts`. Check whether that file has the same `CrmData` interface or if it references the CRM repo types; if it has its own `CrmData`, add the same fields there.
- **`tsconfig.app.json`** in C8 Control: `strict: false`, `noImplicitAny: false` — TypeScript is lenient; type errors from new fields are unlikely unless a type assertion is violated.
- **Build/test command:** `npx tsc --noEmit -p tsconfig.app.json` (from each repo root). There is no automated test suite for these components beyond TypeScript type checking.
