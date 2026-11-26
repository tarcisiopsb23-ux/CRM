-- ── Migration 176: tabela organic_insights ───────────────────────────────────
-- Armazena métricas orgânicas de Facebook Pages e Instagram Business Accounts.
-- Modelo longo (metric_name/value) para acomodar o grande número de métricas
-- da Graph API sem proliferação de colunas.
-- Banco A only. Sem impacto no Banco B.

CREATE TABLE IF NOT EXISTS public.organic_insights (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_id       UUID        NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  -- 'facebook' | 'instagram'
  platform        TEXT        NOT NULL CHECK (platform IN ('facebook', 'instagram')),
  -- ID do ativo (page_id ou instagram_account_id)
  asset_id        TEXT        NOT NULL,
  -- Data do período
  period_date     DATE        NOT NULL,
  -- 'day' | 'week' | 'days_28' | 'month'
  period_type     TEXT        NOT NULL DEFAULT 'day',
  -- Nome da métrica (ex: page_impressions, reach, follower_count, profile_views)
  metric_name     TEXT        NOT NULL,
  -- Valor numérico
  metric_value    NUMERIC     NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT organic_insights_unique
    UNIQUE (client_id, platform, asset_id, period_date, period_type, metric_name)
);

CREATE INDEX IF NOT EXISTS idx_organic_insights_client
  ON public.organic_insights (client_id, platform, period_date);

CREATE INDEX IF NOT EXISTS idx_organic_insights_org
  ON public.organic_insights (organization_id, period_date);

-- Trigger updated_at
DROP TRIGGER IF EXISTS trg_organic_insights_updated_at ON public.organic_insights;
CREATE TRIGGER trg_organic_insights_updated_at
  BEFORE UPDATE ON public.organic_insights
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- RLS
ALTER TABLE public.organic_insights ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "organic_insights_auth" ON public.organic_insights;
CREATE POLICY "organic_insights_auth" ON public.organic_insights
  FOR ALL TO authenticated
  USING (organization_id = get_user_organization_id())
  WITH CHECK (organization_id = get_user_organization_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organic_insights
  TO authenticated, service_role;

-- ── RPC upsert_organic_insights_batch ────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.upsert_organic_insights_batch(
  p_records JSONB
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inserted INT := 0;
  v_updated  INT := 0;
  v_record   JSONB;
  v_exists   BOOLEAN;
BEGIN
  FOR v_record IN SELECT * FROM jsonb_array_elements(p_records)
  LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.organic_insights
      WHERE client_id   = (v_record->>'client_id')::UUID
        AND platform    = v_record->>'platform'
        AND asset_id    = v_record->>'asset_id'
        AND period_date = (v_record->>'period_date')::DATE
        AND period_type = v_record->>'period_type'
        AND metric_name = v_record->>'metric_name'
    ) INTO v_exists;

    INSERT INTO public.organic_insights (
      organization_id, client_id, platform, asset_id,
      period_date, period_type, metric_name, metric_value
    ) VALUES (
      (v_record->>'organization_id')::UUID,
      (v_record->>'client_id')::UUID,
      v_record->>'platform',
      v_record->>'asset_id',
      (v_record->>'period_date')::DATE,
      COALESCE(v_record->>'period_type', 'day'),
      v_record->>'metric_name',
      COALESCE((v_record->>'metric_value')::NUMERIC, 0)
    )
    ON CONFLICT (client_id, platform, asset_id, period_date, period_type, metric_name)
    DO UPDATE SET
      metric_value = EXCLUDED.metric_value,
      updated_at   = now();

    IF v_exists THEN v_updated := v_updated + 1;
    ELSE             v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'updated',  v_updated,
    'total',    v_inserted + v_updated
  );
END; $$;

GRANT EXECUTE ON FUNCTION public.upsert_organic_insights_batch(JSONB)
  TO service_role, authenticated;

-- ── RPC upsert_campaign_demographics ─────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.upsert_campaign_demographics_batch(
  p_records JSONB
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inserted INT := 0;
  v_updated  INT := 0;
  v_record   JSONB;
  v_exists   BOOLEAN;
BEGIN
  FOR v_record IN SELECT * FROM jsonb_array_elements(p_records)
  LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.campaign_demographics
      WHERE organization_id = (v_record->>'organization_id')::UUID
        AND client_id       = (v_record->>'client_id')::UUID
        AND period_date     = (v_record->>'period_date')::DATE
        AND platform        = v_record->>'platform'
        AND COALESCE(campaign_id, '') = COALESCE(v_record->>'campaign_id', '')
        AND COALESCE(age_range, '')   = COALESCE(v_record->>'age_range', '')
        AND COALESCE(gender, '')      = COALESCE(v_record->>'gender', '')
        AND COALESCE(device, '')      = COALESCE(v_record->>'device', '')
        AND COALESCE(city, '')        = COALESCE(v_record->>'city', '')
    ) INTO v_exists;

    INSERT INTO public.campaign_demographics (
      organization_id, client_id, period_date, platform,
      campaign_id, campaign_name,
      age_range, gender, device, country, state, city,
      impressions, clicks, spend, conversions
    ) VALUES (
      (v_record->>'organization_id')::UUID,
      (v_record->>'client_id')::UUID,
      (v_record->>'period_date')::DATE,
      v_record->>'platform',
      NULLIF(v_record->>'campaign_id', ''),
      v_record->>'campaign_name',
      v_record->>'age_range',
      COALESCE(v_record->>'gender', 'unknown'),
      COALESCE(v_record->>'device', 'unknown'),
      v_record->>'country',
      v_record->>'state',
      v_record->>'city',
      COALESCE((v_record->>'impressions')::BIGINT, 0),
      COALESCE((v_record->>'clicks')::BIGINT, 0),
      COALESCE((v_record->>'spend')::NUMERIC, 0),
      COALESCE((v_record->>'conversions')::BIGINT, 0)
    )
    ON CONFLICT (organization_id, client_id, period_date, platform, campaign_id,
                 age_range, gender, device, city)
    DO UPDATE SET
      impressions  = EXCLUDED.impressions,
      clicks       = EXCLUDED.clicks,
      spend        = EXCLUDED.spend,
      conversions  = EXCLUDED.conversions,
      updated_at   = now();

    IF v_exists THEN v_updated := v_updated + 1;
    ELSE             v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'updated',  v_updated,
    'total',    v_inserted + v_updated
  );
END; $$;

GRANT EXECUTE ON FUNCTION public.upsert_campaign_demographics_batch(JSONB)
  TO service_role, authenticated;

-- ── Version marker ────────────────────────────────────────────────────────────
INSERT INTO public.schema_migrations (version)
VALUES ('176_organic_insights')
ON CONFLICT (version) DO NOTHING;
