-- =============================================================================
-- Migration 183: Fix manage_crm_pipeline — allow clearing conversion_stage_id
--
-- Problem: The 'update' action in manage_crm_pipeline only sets
-- conversion_stage_id when p_conversion_stage_id IS NOT NULL, so passing
-- NULL to remove the conversion stage is silently ignored.
--
-- Fix: Add p_clear_conversion BOOLEAN DEFAULT false parameter. When TRUE, the
-- update sets conversion_stage_id = NULL regardless of p_conversion_stage_id.
-- When FALSE and p_conversion_stage_id IS NOT NULL, sets the given UUID (original
-- behaviour). When FALSE and p_conversion_stage_id IS NULL, leaves the column
-- unchanged (original behaviour for callers that don't touch it).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.manage_crm_pipeline(
  p_client_id           UUID,
  p_action              TEXT,
  p_pipeline_id         UUID    DEFAULT NULL,
  p_name                TEXT    DEFAULT NULL,
  p_description         TEXT    DEFAULT NULL,
  p_is_default          BOOLEAN DEFAULT NULL,
  p_conversion_stage_id UUID    DEFAULT NULL,
  p_clear_conversion    BOOLEAN DEFAULT false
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
      RETURN jsonb_build_object('success', false, 'error', 'Nome do funil é obrigatório');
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
    -- Seed 6 default stages
    INSERT INTO public.client_crm_pipeline_stages
      (client_id, organization_id, pipeline_id, name, color, "order")
    VALUES
      (p_client_id, v_org_id, v_id, 'Lead',        '#6366f1', 0),
      (p_client_id, v_org_id, v_id, 'Contato',     '#3b82f6', 1),
      (p_client_id, v_org_id, v_id, 'Negociação',  '#f59e0b', 2),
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
      RETURN jsonb_build_object('success', false, 'error', 'Funil não encontrado');
    END IF;
    -- Update conversion_stage_id:
    --   p_clear_conversion = true  → SET NULL (remove conversion stage)
    --   p_conversion_stage_id NOT NULL → SET to given UUID
    --   otherwise → leave unchanged
    IF p_clear_conversion = true THEN
      UPDATE public.client_crm_pipelines
         SET conversion_stage_id = NULL
       WHERE id = p_pipeline_id AND client_id = p_client_id;
    ELSIF p_conversion_stage_id IS NOT NULL THEN
      UPDATE public.client_crm_pipelines
         SET conversion_stage_id = p_conversion_stage_id
       WHERE id = p_pipeline_id AND client_id = p_client_id;
    END IF;
    RETURN jsonb_build_object('success', true, 'pipeline_id', v_id);

  ELSIF p_action = 'delete' THEN
    -- Não permite excluir se for o único funil
    SELECT COUNT(*) INTO v_count FROM public.client_crm_pipelines WHERE client_id = p_client_id;
    IF v_count <= 1 THEN
      RETURN jsonb_build_object('success', false, 'error', 'Não é possível excluir o único funil. Crie outro antes.');
    END IF;
    -- Não permite excluir se houver leads vinculados
    SELECT COUNT(*) INTO v_count FROM public.client_crm_leads
    WHERE client_id = p_client_id AND pipeline_id = p_pipeline_id;
    IF v_count > 0 THEN
      RETURN jsonb_build_object('success', false, 'error',
        format('Existem %s leads neste funil. Mova-os antes de excluir.', v_count));
    END IF;
    DELETE FROM public.client_crm_pipelines WHERE id = p_pipeline_id AND client_id = p_client_id;
    RETURN jsonb_build_object('success', true);

  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'Ação inválida. Use: create, update, delete');
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.manage_crm_pipeline(UUID,TEXT,UUID,TEXT,TEXT,BOOLEAN,UUID,BOOLEAN)
  TO authenticated, anon, service_role;

-- ─── Schema migration record ──────────────────────────────────────────────────
INSERT INTO public.schema_migrations (version)
VALUES ('183_fix_manage_crm_pipeline_clear_conversion')
ON CONFLICT (version) DO NOTHING;
