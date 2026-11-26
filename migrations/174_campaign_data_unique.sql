-- ── Migration 174: UNIQUE constraint em campaign_data ────────────────────────
-- Garante idempotência no upsert por (client_id, date, platform, campaign_id).
-- Remove duplicatas existentes antes de criar a constraint.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'campaign_data_unique_per_day'
  ) THEN
    -- Remove duplicatas mantendo o registro mais recente
    DELETE FROM public.campaign_data a
    USING public.campaign_data b
    WHERE a.created_at < b.created_at
      AND a.client_id  = b.client_id
      AND a.date       = b.date
      AND a.platform   = b.platform
      AND COALESCE(a.campaign_id, '') = COALESCE(b.campaign_id, '');

    ALTER TABLE public.campaign_data
      ADD CONSTRAINT campaign_data_unique_per_day
      UNIQUE (client_id, date, platform, campaign_id);
  END IF;
END $$;

INSERT INTO public.schema_migrations (version)
VALUES ('174_campaign_data_unique')
ON CONFLICT (version) DO NOTHING;
