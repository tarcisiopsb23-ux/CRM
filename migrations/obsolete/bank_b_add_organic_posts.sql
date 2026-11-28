-- ── Migration: bank_b_add_organic_posts ──────────────────────────────────────
-- Adiciona a tabela organic_posts ao Banco B de cada cliente.
-- Armazena métricas por publicação (Facebook e Instagram) para a página
-- de Performance Orgânico.
-- Idempotente: pode ser reaplicada sem erro.

-- ── Tabela ───────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.organic_posts (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        TEXT         NOT NULL,
  platform         TEXT         NOT NULL CHECK (platform IN ('facebook','instagram')),
  post_id          TEXT         NOT NULL,
  post_type        TEXT,
  message          TEXT,
  permalink        TEXT,
  thumbnail_url    TEXT,
  published_at     TIMESTAMPTZ,
  period_date      DATE         NOT NULL,
  reach            INTEGER      NOT NULL DEFAULT 0,
  impressions      INTEGER      NOT NULL DEFAULT 0,
  likes            INTEGER      NOT NULL DEFAULT 0,
  comments         INTEGER      NOT NULL DEFAULT 0,
  shares           INTEGER      NOT NULL DEFAULT 0,
  saves            INTEGER      NOT NULL DEFAULT 0,
  video_views      INTEGER      NOT NULL DEFAULT 0,
  engagement_rate  NUMERIC(6,4) NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (client_id, platform, post_id, period_date)
);

CREATE INDEX IF NOT EXISTS idx_organic_posts_client_platform ON public.organic_posts(client_id, platform);
CREATE INDEX IF NOT EXISTS idx_organic_posts_period_date     ON public.organic_posts(client_id, period_date);

-- ── RLS ──────────────────────────────────────────────────────────────────────

ALTER TABLE public.organic_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_access" ON public.organic_posts;
CREATE POLICY "authenticated_access" ON public.organic_posts
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "no_anon_access" ON public.organic_posts;
CREATE POLICY "no_anon_access" ON public.organic_posts
  FOR ALL TO anon USING (false);

-- ── Trigger updated_at ───────────────────────────────────────────────────────

DROP TRIGGER IF EXISTS trg_organic_posts_updated_at ON public.organic_posts;
CREATE TRIGGER trg_organic_posts_updated_at
  BEFORE UPDATE ON public.organic_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ── Version marker ────────────────────────────────────────────────────────────

INSERT INTO public.schema_migrations (version)
VALUES ('bank_b_add_organic_posts_v1')
ON CONFLICT (version) DO NOTHING;
