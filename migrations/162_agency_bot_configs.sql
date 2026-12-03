-- ============================================================
-- Migration 162: Agency Bot Configs
-- Tabelas de configuração do bot de atendimento da própria agência
-- (canais da agência: WhatsApp, Instagram, Facebook)
-- Idempotente — pode ser re-executado sem erro
-- ============================================================

-- ── 1. agency_bot_configs — configuração base do bot da agência ───────────────

CREATE TABLE IF NOT EXISTS public.agency_bot_configs (
  id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id             UUID        NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  -- Identidade do agente
  agent_name                  TEXT,
  agent_role                  TEXT,
  agent_description           TEXT,
  -- Personalidade
  tone                        TEXT,
  formality                   TEXT,
  use_emojis                  BOOLEAN     DEFAULT false,
  response_length             TEXT,
  -- Objetivo e instruções
  objective                   TEXT,
  instructions                TEXT,
  -- Comportamento
  behavior_use_knowledge      BOOLEAN     DEFAULT true,
  behavior_collect_data       BOOLEAN     DEFAULT false,
  behavior_handoff            BOOLEAN     DEFAULT true,
  handoff_keywords            TEXT[],
  handoff_after_mins          INTEGER     DEFAULT 5,
  -- Operação
  is_active                   BOOLEAN     DEFAULT true,
  auto_assign                 BOOLEAN     DEFAULT false,
  fallback_assign_after_mins  INTEGER     DEFAULT 2,
  -- Timestamps
  created_at                  TIMESTAMPTZ DEFAULT now(),
  updated_at                  TIMESTAMPTZ DEFAULT now(),

  CONSTRAINT agency_bot_configs_org_unique UNIQUE (organization_id)
);

-- ── 2. agency_channel_configs — override de configuração por canal ─────────────

CREATE TABLE IF NOT EXISTS public.agency_channel_configs (
  id                      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         UUID        NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  channel_type            TEXT        NOT NULL CHECK (channel_type IN (
                            'whatsapp','instagram_dm','instagram_comment',
                            'facebook_dm','facebook_comment'
                          )),
  -- Identidade (override por canal)
  agent_name              TEXT,
  agent_role              TEXT,
  agent_description       TEXT,
  -- Personalidade (override por canal)
  tone                    TEXT,
  formality               TEXT,
  use_emojis              BOOLEAN,
  response_length         TEXT,
  -- Objetivo e instruções (override por canal)
  objective               TEXT,
  instructions            TEXT,
  -- Comportamento (override por canal)
  behavior_use_knowledge  BOOLEAN,
  behavior_collect_data   BOOLEAN,
  behavior_handoff        BOOLEAN,
  handoff_keywords        TEXT[],
  handoff_after_mins      INTEGER,
  -- Controle
  is_enabled              BOOLEAN     DEFAULT true,
  -- Timestamps
  created_at              TIMESTAMPTZ DEFAULT now(),
  updated_at              TIMESTAMPTZ DEFAULT now(),

  CONSTRAINT agency_channel_configs_org_channel_unique UNIQUE (organization_id, channel_type)
);

-- ── 3. agency_knowledge_faqs — base de conhecimento: perguntas e respostas ────

CREATE TABLE IF NOT EXISTS public.agency_knowledge_faqs (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  question        TEXT        NOT NULL,
  answer          TEXT        NOT NULL,
  category        TEXT,
  priority        INTEGER     DEFAULT 0,
  active          BOOLEAN     DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

-- ── 4. agency_knowledge_policies — base de conhecimento: políticas ────────────

CREATE TABLE IF NOT EXISTS public.agency_knowledge_policies (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title           TEXT        NOT NULL,
  content         TEXT        NOT NULL,
  policy_type     TEXT,
  active          BOOLEAN     DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

-- ── 5. RLS ────────────────────────────────────────────────────────────────────

ALTER TABLE public.agency_bot_configs      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_channel_configs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_knowledge_faqs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_knowledge_policies ENABLE ROW LEVEL SECURITY;

DO $rls$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'agency_bot_configs',
    'agency_channel_configs',
    'agency_knowledge_faqs',
    'agency_knowledge_policies'
  ] LOOP
    -- SELECT
    BEGIN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
         USING (organization_id = get_user_organization_id())',
        t || '_select', t
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    -- INSERT
    BEGIN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
         WITH CHECK (organization_id = get_user_organization_id())',
        t || '_insert', t
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    -- UPDATE
    BEGIN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
         USING (organization_id = get_user_organization_id())
         WITH CHECK (organization_id = get_user_organization_id())',
        t || '_update', t
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    -- DELETE
    BEGIN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
         USING (organization_id = get_user_organization_id())',
        t || '_delete', t
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $rls$;

-- ── 6. GRANTs ─────────────────────────────────────────────────────────────────

GRANT ALL ON public.agency_bot_configs       TO authenticated, service_role;
GRANT ALL ON public.agency_channel_configs   TO authenticated, service_role;
GRANT ALL ON public.agency_knowledge_faqs    TO authenticated, service_role;
GRANT ALL ON public.agency_knowledge_policies TO authenticated, service_role;

-- ── 7. RPC: get_agency_bot_context ───────────────────────────────────────────
--
-- NOTE: This version (with p_organization_id parameter) has an authz gap —
-- any authenticated user can pass any org's UUID and read its bot config.
-- Migration 164 drops this function and replaces it with a no-argument version
-- that resolves the org from the caller's session. ALWAYS apply migration 164
-- immediately after this one. The DROP below ensures idempotence even if 164
-- has already been applied before a re-run of 162.
--
-- Sequencing guard: if 164 has already been applied, skip recreating the broken version.
DO $$
BEGIN
  -- Only create the (broken) parameterized version if the fixed version doesn't already exist.
  -- This prevents 162 from overwriting the correct function when migrations are re-applied.
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'get_agency_bot_context'
      AND p.pronargs = 0  -- the fixed no-argument version
  ) THEN
    -- Fixed version not present; create the parameterized version so the DB
    -- is functional until 164 runs.
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_agency_bot_context(p_organization_id UUID)
      RETURNS JSONB
      LANGUAGE plpgsql
      SECURITY DEFINER
      AS $body$
      DECLARE
        v_base     JSONB;
        v_channels JSONB;
        v_faqs     JSONB;
        v_policies JSONB;
      BEGIN
        SELECT to_jsonb(abc.*)
          INTO v_base
          FROM public.agency_bot_configs abc
         WHERE abc.organization_id = p_organization_id;

        SELECT jsonb_agg(to_jsonb(acc.*))
          INTO v_channels
          FROM public.agency_channel_configs acc
         WHERE acc.organization_id = p_organization_id;

        SELECT jsonb_agg(to_jsonb(akf.*))
          INTO v_faqs
          FROM public.agency_knowledge_faqs akf
         WHERE akf.organization_id = p_organization_id
           AND akf.active = true;

        SELECT jsonb_agg(to_jsonb(akp.*))
          INTO v_policies
          FROM public.agency_knowledge_policies akp
         WHERE akp.organization_id = p_organization_id
           AND akp.active = true;

        RETURN jsonb_build_object(
          'base_config',     COALESCE(v_base,     '{}'),
          'channel_configs', COALESCE(v_channels, '[]'),
          'faqs',            COALESCE(v_faqs,     '[]'),
          'policies',        COALESCE(v_policies, '[]')
        );
      END;
      $body$
    $fn$;

    EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_agency_bot_context(UUID) TO authenticated, service_role';
  END IF;
END $$;

-- ── 8. Versão ─────────────────────────────────────────────────────────────────

INSERT INTO public.schema_migrations (version)
VALUES ('162_agency_bot_configs')
ON CONFLICT (version) DO NOTHING;
