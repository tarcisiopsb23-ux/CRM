-- ── Migration 185: pipeline_id NOT NULL em client_crm_pipeline_stages ────────
--
-- A migration 184 adicionou pipeline_id como nullable para permitir o backfill.
-- Esta migration aplica o NOT NULL após confirmar que não há linhas com NULL.
-- Segura executar após migration 184 ter feito o backfill completo.
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  -- Só aplica NOT NULL se não houver linhas com pipeline_id NULL
  IF NOT EXISTS (
    SELECT 1 FROM public.client_crm_pipeline_stages WHERE pipeline_id IS NULL
  ) THEN
    ALTER TABLE public.client_crm_pipeline_stages
      ALTER COLUMN pipeline_id SET NOT NULL;
  ELSE
    RAISE NOTICE 'Existem linhas com pipeline_id NULL — NOT NULL não aplicado. Execute o backfill da migration 184 primeiro.';
  END IF;
END $$;

INSERT INTO public.schema_migrations (version)
VALUES ('185_pipeline_stages_pipeline_id_not_null')
ON CONFLICT (version) DO NOTHING;
