-- ============================================================
-- Migration 163: Agency Quick Replies
-- Respostas rápidas da própria agência (não por cliente).
-- Idempotente — pode ser re-executado sem erro.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.agency_quick_replies (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  shortcut        TEXT        NOT NULL,
  content         TEXT        NOT NULL,
  category        TEXT,
  active          BOOLEAN     DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now(),

  CONSTRAINT agency_quick_replies_org_shortcut_unique UNIQUE (organization_id, shortcut)
);

-- ── RLS ───────────────────────────────────────────────────────────────────────

ALTER TABLE public.agency_quick_replies ENABLE ROW LEVEL SECURITY;

DO $rls$
BEGIN
  BEGIN
    CREATE POLICY agency_quick_replies_select ON public.agency_quick_replies
      FOR SELECT TO authenticated
      USING (organization_id = get_user_organization_id());
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;

  BEGIN
    CREATE POLICY agency_quick_replies_insert ON public.agency_quick_replies
      FOR INSERT TO authenticated
      WITH CHECK (organization_id = get_user_organization_id());
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;

  BEGIN
    CREATE POLICY agency_quick_replies_update ON public.agency_quick_replies
      FOR UPDATE TO authenticated
      USING (organization_id = get_user_organization_id())
      WITH CHECK (organization_id = get_user_organization_id());
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;

  BEGIN
    CREATE POLICY agency_quick_replies_delete ON public.agency_quick_replies
      FOR DELETE TO authenticated
      USING (organization_id = get_user_organization_id());
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $rls$;

-- ── GRANTs ────────────────────────────────────────────────────────────────────

GRANT ALL ON public.agency_quick_replies TO authenticated, service_role;

-- ── Índice ────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_agency_quick_replies_org
  ON public.agency_quick_replies (organization_id);

-- ── Versão ────────────────────────────────────────────────────────────────────

INSERT INTO public.schema_migrations (version)
VALUES ('163_agency_quick_replies')
ON CONFLICT (version) DO NOTHING;
