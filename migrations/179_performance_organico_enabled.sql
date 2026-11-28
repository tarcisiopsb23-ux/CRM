-- =============================================================================
-- Migration 179: performance_organico_enabled key in modules_config (Banco A)
--
-- modules_config is already a JSONB column on crm_client_plans (migration 042).
-- This migration backfills the new key with false for every row that does not
-- yet have it, maintaining idempotency via jsonb_set + NOT (modules_config ? key).
-- =============================================================================

UPDATE public.crm_client_plans
SET modules_config = modules_config || '{"performance_organico_enabled": false}'::jsonb
WHERE NOT (modules_config ? 'performance_organico_enabled');

-- Version marker
INSERT INTO public.schema_migrations (version)
VALUES ('179_performance_organico_enabled')
ON CONFLICT (version) DO NOTHING;
