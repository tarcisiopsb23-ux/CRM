-- ============================================================
-- Migration 164: Maestr.IA Fixes
--
-- 1. Fix get_agency_bot_context authz: remove the p_organization_id
--    parameter and resolve the org from the caller's session via
--    get_user_organization_id(), preventing cross-org data access.
--
-- 2. Add BEFORE UPDATE triggers so updated_at is refreshed on
--    agency_knowledge_faqs and agency_knowledge_policies.
--
-- Idempotente — pode ser re-executado sem erro.
-- ============================================================

-- ── 1. Fix RPC: get_agency_bot_context (authz hardening) ─────────────────────
--
-- Old signature: get_agency_bot_context(p_organization_id UUID)
-- New signature: get_agency_bot_context()  — org resolved from session
--
-- We first drop the old function (different signature), then recreate.

DROP FUNCTION IF EXISTS public.get_agency_bot_context(UUID);

CREATE OR REPLACE FUNCTION public.get_agency_bot_context()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_org_id   UUID;
  v_base     JSONB;
  v_channels JSONB;
  v_faqs     JSONB;
  v_policies JSONB;
BEGIN
  -- Resolve the organization from the authenticated caller's profile.
  -- get_user_organization_id() is already defined in the database and used
  -- throughout RLS policies, so this cannot be spoofed by a caller.
  v_org_id := get_user_organization_id();

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Usuário não pertence a nenhuma organização';
  END IF;

  SELECT to_jsonb(abc.*)
    INTO v_base
    FROM public.agency_bot_configs abc
   WHERE abc.organization_id = v_org_id;

  SELECT jsonb_agg(to_jsonb(acc.*))
    INTO v_channels
    FROM public.agency_channel_configs acc
   WHERE acc.organization_id = v_org_id;

  SELECT jsonb_agg(to_jsonb(akf.*))
    INTO v_faqs
    FROM public.agency_knowledge_faqs akf
   WHERE akf.organization_id = v_org_id
     AND akf.active = true;

  SELECT jsonb_agg(to_jsonb(akp.*))
    INTO v_policies
    FROM public.agency_knowledge_policies akp
   WHERE akp.organization_id = v_org_id
     AND akp.active = true;

  RETURN jsonb_build_object(
    'base_config',     COALESCE(v_base,     '{}'),
    'channel_configs', COALESCE(v_channels, '[]'),
    'faqs',            COALESCE(v_faqs,     '[]'),
    'policies',        COALESCE(v_policies, '[]')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_agency_bot_context() TO authenticated, service_role;

-- ── 2. updated_at triggers for knowledge tables ───────────────────────────────
--
-- Reuses public.set_updated_at() already defined in earlier migrations.

DO $$
BEGIN
  -- agency_knowledge_faqs
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'trg_agency_knowledge_faqs_updated_at'
       AND tgrelid = 'public.agency_knowledge_faqs'::regclass
  ) THEN
    CREATE TRIGGER trg_agency_knowledge_faqs_updated_at
      BEFORE UPDATE ON public.agency_knowledge_faqs
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;

  -- agency_knowledge_policies
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'trg_agency_knowledge_policies_updated_at'
       AND tgrelid = 'public.agency_knowledge_policies'::regclass
  ) THEN
    CREATE TRIGGER trg_agency_knowledge_policies_updated_at
      BEFORE UPDATE ON public.agency_knowledge_policies
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;

  -- agency_bot_configs
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'trg_agency_bot_configs_updated_at'
       AND tgrelid = 'public.agency_bot_configs'::regclass
  ) THEN
    CREATE TRIGGER trg_agency_bot_configs_updated_at
      BEFORE UPDATE ON public.agency_bot_configs
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;

  -- agency_channel_configs
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'trg_agency_channel_configs_updated_at'
       AND tgrelid = 'public.agency_channel_configs'::regclass
  ) THEN
    CREATE TRIGGER trg_agency_channel_configs_updated_at
      BEFORE UPDATE ON public.agency_channel_configs
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- ── 3. Versão ─────────────────────────────────────────────────────────────────

INSERT INTO public.schema_migrations (version)
VALUES ('164_maestria_fixes_v2')
ON CONFLICT (version) DO NOTHING;
