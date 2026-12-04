-- ── Migration 00224: RPC upsert_campaign_demographics_batch ──────────────────
-- Permite que a Edge Function get-ads-demographics persista dados demográficos
-- de campanhas (Meta + Google Ads) na tabela campaign_demographics.
-- Banco A — agência. Sem impacto no Banco B.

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
      hour_of_day, day_of_week,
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
      CASE WHEN v_record->>'hour_of_day' IS NOT NULL
           THEN (v_record->>'hour_of_day')::SMALLINT END,
      CASE WHEN v_record->>'day_of_week' IS NOT NULL
           THEN (v_record->>'day_of_week')::SMALLINT END,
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
      day_of_week  = COALESCE(EXCLUDED.day_of_week, campaign_demographics.day_of_week),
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

INSERT INTO public.schema_migrations (version)
VALUES ('00224_upsert_campaign_demographics_batch')
ON CONFLICT (version) DO NOTHING;
