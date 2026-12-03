-- =============================================================================
-- Migration 177: CRM Pipeline & Stage Limits, Default Stage Seeding, Conversion Stage
--
-- Adds:
--   A. max_pipelines, max_stages columns on c8_plans
--   B. max_pipelines, max_stages override columns on crm_client_plans
--   C. conversion_stage_id column on client_crm_pipelines
--   D. New helper RPC get_crm_effective_limits
--   E. Updated check_crm_stage_limit (dynamic limit from plan/override)
--   F. Updated manage_crm_pipeline (pipeline limit guard, 6 default stages, conversion stage)
--   G. Updated get_crm_data (includes max_pipelines, max_stages, pipeline_count, conversion_stage_id)
--   H. Schema migration record
-- =============================================================================

-- â”€â”€â”€ A. Column additions on c8_plans â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

ALTER TABLE public.c8_plans
  ADD COLUMN IF NOT EXISTS max_pipelines INTEGER NOT NULL DEFAULT 3
    CHECK (max_pipelines >= 1 AND max_pipelines <= 50),
  ADD COLUMN IF NOT EXISTS max_stages INTEGER NOT NULL DEFAULT 12
    CHECK (max_stages >= 1 AND max_stages <= 50);

-- â”€â”€â”€ B. Column additions on crm_client_plans â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

ALTER TABLE public.crm_client_plans
  ADD COLUMN IF NOT EXISTS max_pipelines INTEGER DEFAULT NULL
    CHECK (max_pipelines IS NULL OR (max_pipelines >= 1 AND max_pipelines <= 50)),
  ADD COLUMN IF NOT EXISTS max_stages INTEGER DEFAULT NULL
    CHECK (max_stages IS NULL OR (max_stages >= 1 AND max_stages <= 50));

-- â”€â”€â”€ C. Column addition on client_crm_pipelines â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

ALTER TABLE public.client_crm_pipelines
  ADD COLUMN IF NOT EXISTS conversion_stage_id UUID
    REFERENCES public.client_crm_pipeline_stages(id) ON DELETE SET NULL;

-- â”€â”€â”€ D. Helper RPC: get_crm_effective_limits â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

-- â”€â”€â”€ E. Updated check_crm_stage_limit (dynamic limit) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

CREATE OR REPLACE FUNCTION public.check_crm_stage_limit()
RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  v_eff_max_stages INTEGER;
BEGIN
  IF NEW.pipeline_id IS NOT NULL THEN
    SELECT eff_max_stages INTO v_eff_max_stages
      FROM public.get_crm_effective_limits(NEW.client_id);

    v_eff_max_stages := COALESCE(v_eff_max_stages, 12);

    IF (
      SELECT COUNT(*)
        FROM public.client_crm_pipeline_stages
       WHERE pipeline_id = NEW.pipeline_id
         AND id <> COALESCE(NEW.id, gen_random_uuid())
    ) >= v_eff_max_stages THEN
      RAISE EXCEPTION 'stage_limit_reached: limite de % etapas por funil atingido', v_eff_max_stages;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_stage_limit ON public.client_crm_pipeline_stages;
CREATE TRIGGER trg_crm_stage_limit
  BEFORE INSERT ON public.client_crm_pipeline_stages
  FOR EACH ROW EXECUTE FUNCTION public.check_crm_stage_limit();

-- â”€â”€â”€ F. Updated manage_crm_pipeline â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

CREATE OR REPLACE FUNCTION public.manage_crm_pipeline(
  p_client_id           UUID,
  p_action              TEXT,
  p_pipeline_id         UUID    DEFAULT NULL,
  p_name                TEXT    DEFAULT NULL,
  p_description         TEXT    DEFAULT NULL,
  p_is_default          BOOLEAN DEFAULT NULL,
  p_conversion_stage_id UUID    DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id             UUID;
  v_org_id         UUID;
  v_count          INTEGER;
  v_max_pipelines  INTEGER;
  v_stage_ids      UUID[];
BEGIN
  SELECT organization_id INTO v_org_id FROM public.clients WHERE id = p_client_id;

  IF p_action = 'create' THEN
    IF p_name IS NULL OR trim(p_name) = '' THEN
      RETURN jsonb_build_object('success', false, 'error', 'Nome do funil Ã© obrigatÃ³rio');
    END IF;

    -- Check pipeline limit
    SELECT eff_max_pipelines INTO v_max_pipelines
      FROM public.get_crm_effective_limits(p_client_id);
    v_max_pipelines := COALESCE(v_max_pipelines, 3);

    SELECT COUNT(*) INTO v_count
      FROM public.client_crm_pipelines
     WHERE client_id = p_client_id;

    IF v_count >= v_max_pipelines THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'pipeline_limit_reached: limite de ' || v_max_pipelines || ' funis atingido'
      );
    END IF;

    INSERT INTO public.client_crm_pipelines (client_id, organization_id, name, description, is_default)
    VALUES (p_client_id, v_org_id, trim(p_name), p_description, COALESCE(p_is_default, false))
    RETURNING id INTO v_id;

    -- Seed 6 default stages (trigger limit check runs per row; 6 <= default limit of 12)
    INSERT INTO public.client_crm_pipeline_stages
      (client_id, organization_id, pipeline_id, name, color, "order")
    VALUES
      (p_client_id, v_org_id, v_id, 'Lead',        '#6366f1', 0),
      (p_client_id, v_org_id, v_id, 'Contato',     '#3b82f6', 1),
      (p_client_id, v_org_id, v_id, 'NegociaÃ§Ã£o',  '#f59e0b', 2),
      (p_client_id, v_org_id, v_id, 'Proposta',    '#ec4899', 3),
      (p_client_id, v_org_id, v_id, 'Contrato',    '#10b981', 4),
      (p_client_id, v_org_id, v_id, 'Sem Sucesso', '#64748b', 5);

    SELECT ARRAY_AGG(id) INTO v_stage_ids
      FROM public.client_crm_pipeline_stages
     WHERE pipeline_id = v_id
       AND client_id = p_client_id;

    RETURN jsonb_build_object('success', true, 'pipeline_id', v_id, 'stage_ids', v_stage_ids);

  ELSIF p_action = 'update' THEN
    UPDATE public.client_crm_pipelines SET
      name        = COALESCE(NULLIF(trim(p_name), ''), name),
      description = COALESCE(p_description, description),
      is_default  = COALESCE(p_is_default, is_default),
      updated_at  = now()
    WHERE id = p_pipeline_id AND client_id = p_client_id
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'Funil nÃ£o encontrado');
    END IF;

    IF p_conversion_stage_id IS NOT NULL THEN
      UPDATE public.client_crm_pipelines
         SET conversion_stage_id = p_conversion_stage_id
       WHERE id = p_pipeline_id AND client_id = p_client_id;
    END IF;

    RETURN jsonb_build_object('success', true, 'pipeline_id', v_id);

  ELSIF p_action = 'delete' THEN
    -- NÃ£o permite excluir se for o Ãºnico funil
    SELECT COUNT(*) INTO v_count FROM public.client_crm_pipelines WHERE client_id = p_client_id;
    IF v_count <= 1 THEN
      RETURN jsonb_build_object('success', false, 'error', 'NÃ£o Ã© possÃ­vel excluir o Ãºnico funil. Crie outro antes.');
    END IF;
    -- NÃ£o permite excluir se houver leads vinculados
    SELECT COUNT(*) INTO v_count FROM public.client_crm_leads
    WHERE client_id = p_client_id AND pipeline_id = p_pipeline_id;
    IF v_count > 0 THEN
      RETURN jsonb_build_object('success', false, 'error',
        format('Existem %s leads neste funil. Mova-os antes de excluir.', v_count));
    END IF;
    DELETE FROM public.client_crm_pipelines WHERE id = p_pipeline_id AND client_id = p_client_id;
    RETURN jsonb_build_object('success', true);

  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'AÃ§Ã£o invÃ¡lida. Use: create, update, delete');
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.manage_crm_pipeline(UUID,TEXT,UUID,TEXT,TEXT,BOOLEAN,UUID)
  TO authenticated, anon, service_role;

-- â”€â”€â”€ G. Updated get_crm_data â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

CREATE OR REPLACE FUNCTION public.get_crm_data(p_client_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pipelines          JSONB;
  v_stages             JSONB;
  v_fields             JSONB;
  v_eff_max_pipelines  INTEGER;
  v_eff_max_stages     INTEGER;
  v_pipeline_count     INTEGER;
BEGIN
  -- Pipelines do cliente
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id',                   id,
      'name',                 name,
      'description',          description,
      'is_default',           is_default,
      'created_at',           created_at,
      'conversion_stage_id',  conversion_stage_id
    ) ORDER BY is_default DESC, created_at ASC
  ), '[]'::jsonb)
  INTO v_pipelines
  FROM public.client_crm_pipelines
  WHERE client_id = p_client_id;

  -- Stages de todos os pipelines do cliente
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id',          s.id,
      'pipeline_id', s.pipeline_id,
      'name',        s.name,
      'order',       s."order",
      'color',       s.color
    ) ORDER BY s."order" ASC
  ), '[]'::jsonb)
  INTO v_stages
  FROM public.client_crm_pipeline_stages s
  WHERE s.client_id = p_client_id
    AND s.pipeline_id IS NOT NULL;

  -- Campos personalizados ativos
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id',         id,
      'name',       name,
      'field_key',  field_key,
      'field_type', field_type,
      'options',    options,
      'required',   required,
      'order',      "order"
    ) ORDER BY "order" ASC
  ), '[]'::jsonb)
  INTO v_fields
  FROM public.client_crm_custom_fields
  WHERE client_id = p_client_id
    AND active = true;

  -- Effective limits
  SELECT eff_max_pipelines, eff_max_stages
    INTO v_eff_max_pipelines, v_eff_max_stages
    FROM public.get_crm_effective_limits(p_client_id);

  -- Pipeline count
  SELECT COUNT(*) INTO v_pipeline_count
    FROM public.client_crm_pipelines WHERE client_id = p_client_id;

  RETURN jsonb_build_object(
    'pipelines',      v_pipelines,
    'stages',         v_stages,
    'custom_fields',  v_fields,
    'max_pipelines',  COALESCE(v_eff_max_pipelines, 3),
    'max_stages',     COALESCE(v_eff_max_stages, 12),
    'pipeline_count', v_pipeline_count
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_crm_data(UUID)
  TO authenticated, anon, service_role;

-- â”€â”€â”€ H. Schema migration record â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

INSERT INTO public.schema_migrations (version)
VALUES ('175_crm_pipeline_limits')
ON CONFLICT (version) DO NOTHING;

