-- ============================================================
-- Migration 165: Add missing fields to agency_channel_configs
-- Campos para config independente por canal (padrão ChatbotAgentePage).
-- Idempotente (IF NOT EXISTS). Banco A (tabela da própria agência).
-- ============================================================

ALTER TABLE public.agency_channel_configs
  ADD COLUMN IF NOT EXISTS behavior_create_opportunity BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS respond_outside_hours        BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS outside_hours_message       TEXT;

INSERT INTO public.schema_migrations (version)
VALUES ('165_agency_channel_configs_add_fields')
ON CONFLICT (version) DO NOTHING;
