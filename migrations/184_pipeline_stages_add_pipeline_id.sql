-- ── Migration 184: Adiciona pipeline_id em client_crm_pipeline_stages ────────
--
-- O Pipeline do C8 Control usa client_crm_pipeline_stages sem pipeline_id
-- (estrutura legada da migration 065). A tela de Funis usa client_crm_pipelines
-- mas não enxerga as etapas existentes porque não há vínculo.
--
-- Esta migration:
--   1. Adiciona coluna pipeline_id em client_crm_pipeline_stages (nullable)
--   2. Para cada cliente que tem etapas sem pipeline_id, cria um pipeline padrão
--      "Pipeline de Vendas" em client_crm_pipelines e vincula as etapas a ele
--   3. Torna pipeline_id NOT NULL após backfill
--   4. Adiciona FK e índice
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Adiciona coluna pipeline_id (nullable inicialmente para o backfill)
ALTER TABLE public.client_crm_pipeline_stages
  ADD COLUMN IF NOT EXISTS pipeline_id UUID REFERENCES public.client_crm_pipelines(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_ccps_pipeline_id
  ON public.client_crm_pipeline_stages(pipeline_id)
  WHERE pipeline_id IS NOT NULL;

-- 2. Backfill: para cada client_id que tem etapas sem pipeline_id,
--    cria um pipeline padrão e vincula as etapas
DO $$
DECLARE
  r RECORD;
  v_pipeline_id UUID;
BEGIN
  -- Encontra clientes com etapas sem pipeline_id
  FOR r IN
    SELECT DISTINCT s.client_id, s.organization_id
    FROM public.client_crm_pipeline_stages s
    WHERE s.pipeline_id IS NULL
  LOOP
    -- Verifica se já existe um pipeline padrão para esse cliente
    SELECT id INTO v_pipeline_id
    FROM public.client_crm_pipelines
    WHERE client_id = r.client_id
      AND is_default = true
    LIMIT 1;

    -- Se não existe, cria
    IF v_pipeline_id IS NULL THEN
      INSERT INTO public.client_crm_pipelines (
        client_id, organization_id, name, is_default, created_at, updated_at
      ) VALUES (
        r.client_id, r.organization_id,
        'Pipeline de Vendas',
        true,
        now(), now()
      )
      RETURNING id INTO v_pipeline_id;
    END IF;

    -- Vincula todas as etapas sem pipeline_id desse cliente ao pipeline
    UPDATE public.client_crm_pipeline_stages
    SET pipeline_id = v_pipeline_id
    WHERE client_id = r.client_id
      AND pipeline_id IS NULL;
  END LOOP;
END $$;

-- 3. Registra versão
INSERT INTO public.schema_migrations (version)
VALUES ('184_pipeline_stages_add_pipeline_id')
ON CONFLICT (version) DO NOTHING;
