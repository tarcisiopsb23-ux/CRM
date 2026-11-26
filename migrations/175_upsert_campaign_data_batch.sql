-- ── Migration 175: RPC upsert_campaign_data_batch ────────────────────────────
-- Recebe array JSONB de registros de campaign_data e faz upsert em lote.
-- Usado pela edge function get-ads-metrics quando persist=true.
-- v2: inclui objective, objective_metric_label, objective_metric_value

CREATE OR REPLACE FUNCTION public.upsert_campaign_data_batch(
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
      SELECT 1 FROM public.campaign_data
      WHERE client_id   = (v_record->>'client_id')::UUID
        AND date        = (v_record->>'date')::DATE
        AND platform    = v_record->>'platform'
        AND COALESCE(campaign_id, '') = COALESCE(v_record->>'campaign_id', '')
    ) INTO v_exists;

    INSERT INTO public.campaign_data (
      client_id, organization_id, date, platform,
      campaign_id, campaign_name, objective,
      objective_metric_label, objective_metric_value,
      spend, clicks, impressions, reach, leads, sales, revenue
    ) VALUES (
      (v_record->>'client_id')::UUID,
      (v_record->>'organization_id')::UUID,
      (v_record->>'date')::DATE,
      v_record->>'platform',
      NULLIF(v_record->>'campaign_id', ''),
      v_record->>'campaign_name',
      v_record->>'objective',
      v_record->>'objective_metric_label',
      COALESCE((v_record->>'objective_metric_value')::INTEGER, 0),
      COALESCE((v_record->>'spend')::NUMERIC, 0),
      COALESCE((v_record->>'clicks')::INT, 0),
      COALESCE((v_record->>'impressions')::INT, 0),
      COALESCE((v_record->>'reach')::INT, 0),
      COALESCE((v_record->>'leads')::INT, 0),
      COALESCE((v_record->>'sales')::INT, 0),
      COALESCE((v_record->>'revenue')::NUMERIC, 0)
    )
    ON CONFLICT (client_id, date, platform, campaign_id)
    DO UPDATE SET
      campaign_name          = EXCLUDED.campaign_name,
      objective              = COALESCE(EXCLUDED.objective, campaign_data.objective),
      objective_metric_label = COALESCE(EXCLUDED.objective_metric_label, campaign_data.objective_metric_label),
      objective_metric_value = COALESCE(EXCLUDED.objective_metric_value, campaign_data.objective_metric_value),
      spend                  = EXCLUDED.spend,
      clicks                 = EXCLUDED.clicks,
      impressions            = EXCLUDED.impressions,
      reach                  = EXCLUDED.reach,
      leads                  = EXCLUDED.leads,
      sales                  = EXCLUDED.sales,
      revenue                = EXCLUDED.revenue;

    IF v_exists THEN
      v_updated := v_updated + 1;
    ELSE
      v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'updated',  v_updated,
    'total',    v_inserted + v_updated
  );
END; $$;

GRANT EXECUTE ON FUNCTION public.upsert_campaign_data_batch(JSONB)
  TO service_role, authenticated;

INSERT INTO public.schema_migrations (version)
VALUES ('175_upsert_campaign_data_batch')
ON CONFLICT (version) DO NOTHING;
