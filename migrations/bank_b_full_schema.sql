<<<<<<< HEAD
﻿
=======
-- ============================================================
-- BANCO B — Schema Completo do Cliente
-- Arquivo único, idempotente (pode rodar múltiplas vezes sem erro)
--
-- Executar via n8n em TODOS os clientes ao modificar este arquivo,
-- ou automaticamente quando um novo cliente preencher os campos
-- client_supabase_url e client_supabase_anon_key no Banco A.
--
-- Cobertura:
--   • Controle de versão (schema_migrations)
--   • Usuários do dashboard (crm_users)
--   • CRM: contatos, produtos, pipeline, negociações
--   • WhatsApp: sessões (metadados; token fica no VPS)
--   • Conteúdo IA: eventos, promoções, sugestões, avisos
--   • IA: lembretes rápidos
--   • Cobranças do cliente (client_charges)
--   • Configurações gerais (ai_settings) — todos os campos
--   • RLS em todas as tabelas
--   • Triggers de updated_at e sincronização auth.users → crm_users
--   • RPC segura para salvar chave Asaas
--   • RPC exec_sql para provisionamento remoto via Edge Function
--   • Agency Bot Configs: tabelas e RPC do bot da agência
--   • Seed de estágios padrão do pipeline
-- ============================================================

-- ── 0. Controle de versão ─────────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version    TEXT        PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "read_migrations"  ON public.schema_migrations;
DROP POLICY IF EXISTS "write_migrations" ON public.schema_migrations;
CREATE POLICY "read_migrations"  ON public.schema_migrations FOR SELECT USING (true);
CREATE POLICY "write_migrations" ON public.schema_migrations FOR INSERT TO authenticated WITH CHECK (true);

<<<<<<< HEAD
=======
-- ── 1. Usuários do dashboard ──────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.crm_users (
  id           UUID        PRIMARY KEY,
  client_id    TEXT        NOT NULL,
  email        TEXT        NOT NULL,
  full_name    TEXT,
  role         TEXT        NOT NULL DEFAULT 'member'
               CHECK (role IN ('owner','admin','manager','member','viewer')),
  avatar_url   TEXT,
  active       BOOLEAN     NOT NULL DEFAULT true,
  last_seen_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_users_client_id ON public.crm_users(client_id);

<<<<<<< HEAD
=======
-- ── 2. Contatos do CRM ────────────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.crm_contacts (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  TEXT        NOT NULL,
  name       TEXT        NOT NULL,
  phone      TEXT,
  email      TEXT,
  source     TEXT,
  tags       TEXT[]      DEFAULT '{}',
  notes      TEXT,
  metadata   JSONB       DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_client_id ON public.crm_contacts(client_id);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_phone     ON public.crm_contacts(phone);

<<<<<<< HEAD
=======
-- ── 3. Produtos e serviços ────────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.crm_products (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   TEXT        NOT NULL,
  name        TEXT        NOT NULL,
  description TEXT,
  price       NUMERIC(12,2) DEFAULT 0,
  unit        TEXT        DEFAULT 'unidade',
  active      BOOLEAN     NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_products_client_id ON public.crm_products(client_id);

<<<<<<< HEAD
=======
-- ── 4. Etapas do pipeline de vendas ──────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.crm_pipeline_stages (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  TEXT        NOT NULL,
  name       TEXT        NOT NULL,
  "order"    INTEGER     NOT NULL DEFAULT 0,
  color      TEXT        NOT NULL DEFAULT '#6366f1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_pipeline_client_id ON public.crm_pipeline_stages(client_id, "order");

<<<<<<< HEAD
=======
-- ── 5. Negociações (deals) ────────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.crm_deals (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           TEXT        NOT NULL,
  contact_id          UUID        REFERENCES public.crm_contacts(id)        ON DELETE SET NULL,
  product_id          UUID        REFERENCES public.crm_products(id)        ON DELETE SET NULL,
  stage_id            UUID        REFERENCES public.crm_pipeline_stages(id) ON DELETE SET NULL,
  title               TEXT,
  value               NUMERIC(12,2) DEFAULT 0,
  status              TEXT        NOT NULL DEFAULT 'open'
                      CHECK (status IN ('open','won','lost')),
  notes               TEXT,
  expected_close_date DATE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_deals_client_id ON public.crm_deals(client_id);
CREATE INDEX IF NOT EXISTS idx_crm_deals_stage_id  ON public.crm_deals(stage_id);
CREATE INDEX IF NOT EXISTS idx_crm_deals_status    ON public.crm_deals(status);

<<<<<<< HEAD
=======
-- ── 6. Sessões WhatsApp ───────────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.crm_whatsapp_sessions (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       TEXT        NOT NULL,
  phone_number    TEXT,
  session_status  TEXT        NOT NULL DEFAULT 'disconnected'
                  CHECK (session_status IN ('connected','disconnected','connecting','qr_pending')),
  connected_at    TIMESTAMPTZ,
  disconnected_at TIMESTAMPTZ,
  last_sync_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_whatsapp_client_id ON public.crm_whatsapp_sessions(client_id);

<<<<<<< HEAD
=======
-- ── 7. Tabelas de Conteúdo IA ─────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.ai_events (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   TEXT        NOT NULL,
  title       TEXT        NOT NULL,
  description TEXT,
  rules       TEXT,
  date        DATE        NOT NULL,
  time        TEXT,
  location    TEXT,
  type        TEXT        CHECK (type IN ('musica_ao_vivo','dia_especial')),
  status      TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_events_client_id ON public.ai_events(client_id);
CREATE INDEX IF NOT EXISTS idx_ai_events_date      ON public.ai_events(date);

<<<<<<< HEAD
=======
CREATE TABLE IF NOT EXISTS public.ai_promotions (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT        NOT NULL,
  description TEXT,
  validity    TEXT,
  type        TEXT,
  rules       TEXT,
  status      TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_promotions_status ON public.ai_promotions(status);

CREATE TABLE IF NOT EXISTS public.ai_suggestions (
  id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT          NOT NULL,
  description TEXT,
  price       NUMERIC(10,2),
  image_url   TEXT,
  rules       TEXT,
  status      TEXT          NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_status ON public.ai_suggestions(status);

CREATE TABLE IF NOT EXISTS public.ai_notices (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  message     TEXT        NOT NULL,
  priority    TEXT        NOT NULL DEFAULT 'baixa' CHECK (priority IN ('alta','média','baixa')),
  validity    TEXT,
  rules       TEXT,
  status      TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_notices_status ON public.ai_notices(status);

-- ── 8. Lembretes rápidos ──────────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.ai_reminders (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  TEXT        NOT NULL,
  text       TEXT        NOT NULL,
  due_date   TIMESTAMPTZ,
  completed  BOOLEAN     NOT NULL DEFAULT false,
  created_by UUID        REFERENCES public.crm_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_reminders_client_id ON public.ai_reminders(client_id);
CREATE INDEX IF NOT EXISTS idx_ai_reminders_due_date  ON public.ai_reminders(due_date) WHERE NOT completed;

<<<<<<< HEAD
=======
-- ── 9. Cobranças do cliente ───────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.client_charges (
  id              UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       TEXT          NOT NULL,
  asaas_id        TEXT          UNIQUE,
  description     TEXT          NOT NULL DEFAULT '',
  value           NUMERIC(12,2) NOT NULL DEFAULT 0,
  due_date        DATE          NOT NULL,
  payment_date    DATE,
  billing_type    TEXT          NOT NULL DEFAULT 'PIX'
                  CHECK (billing_type IN ('PIX','BOLETO','CREDIT_CARD','UNDEFINED')),
  status          TEXT          NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN (
                    'PENDING','RECEIVED','CONFIRMED','OVERDUE',
                    'REFUNDED','REFUND_REQUESTED','CHARGEBACK_REQUESTED',
                    'CHARGEBACK_DISPUTE','AWAITING_CHARGEBACK_REVERSAL',
                    'DUNNING_REQUESTED','DUNNING_RECEIVED',
                    'AWAITING_RISK_ANALYSIS','CANCELLED'
                  )),
  invoice_url     TEXT,
  bank_slip_url   TEXT,
  pix_qr_code     TEXT,
  pix_copy_paste  TEXT,
  external_ref    TEXT,
  notes           TEXT,
  metadata        JSONB         DEFAULT '{}',
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_charges_client_id ON public.client_charges(client_id);
CREATE INDEX IF NOT EXISTS idx_client_charges_status    ON public.client_charges(status);
CREATE INDEX IF NOT EXISTS idx_client_charges_due_date  ON public.client_charges(due_date);
CREATE INDEX IF NOT EXISTS idx_client_charges_asaas_id  ON public.client_charges(asaas_id);

<<<<<<< HEAD
=======
-- ── 10. Configurações do agente (ai_settings) ────────────────────────────────

>>>>>>> maestria/main
CREATE TABLE IF NOT EXISTS public.ai_settings (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_name   TEXT,
  phone                TEXT,
  whatsapp             TEXT,
  instagram            TEXT,
  address              TEXT,
  opening_hours        TEXT,
  welcome_message      TEXT,
  google_business_url  TEXT,
  sidebar_logo_url     TEXT,
  auto_reply_24h       BOOLEAN     NOT NULL DEFAULT true,
  forward_to_human     BOOLEAN     NOT NULL DEFAULT true,
  bot_active           BOOLEAN     NOT NULL DEFAULT true,
  meta_pixel_id        TEXT,
  google_tag_id        TEXT,
  asaas_api_key        TEXT,
  asaas_api_key_set    BOOLEAN     NOT NULL DEFAULT false,
  pix_enabled          BOOLEAN     NOT NULL DEFAULT true,
  boleto_enabled       BOOLEAN     NOT NULL DEFAULT true,
  credit_card_enabled  BOOLEAN     NOT NULL DEFAULT false,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE VIEW public.ai_settings_safe WITH (security_invoker = true) AS
  SELECT id, establishment_name, phone, whatsapp, instagram, address,
    opening_hours, welcome_message, auto_reply_24h, forward_to_human,
    sidebar_logo_url, google_business_url, bot_active,
    meta_pixel_id, google_tag_id, asaas_api_key_set,
    pix_enabled, boleto_enabled, credit_card_enabled, updated_at, created_at
  FROM public.ai_settings;

<<<<<<< HEAD
=======
-- ── 11. Agency Bot Configs ────────────────────────────────────────────────────
-- Configurações do bot de atendimento da própria agência
-- (leads que chegam nos canais da agência: WhatsApp, Instagram, Facebook)

CREATE TABLE IF NOT EXISTS public.agency_bot_configs (
  id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id             UUID        NOT NULL,
  agent_name                  TEXT,
  agent_role                  TEXT,
  agent_description           TEXT,
  tone                        TEXT,
  formality                   TEXT,
  use_emojis                  BOOLEAN     DEFAULT false,
  response_length             TEXT,
  objective                   TEXT,
  instructions                TEXT,
  behavior_use_knowledge      BOOLEAN     DEFAULT true,
  behavior_collect_data       BOOLEAN     DEFAULT false,
  behavior_handoff            BOOLEAN     DEFAULT true,
  handoff_keywords            TEXT[],
  handoff_after_mins          INTEGER     DEFAULT 5,
  is_active                   BOOLEAN     DEFAULT true,
  auto_assign                 BOOLEAN     DEFAULT false,
  fallback_assign_after_mins  INTEGER     DEFAULT 2,
  created_at                  TIMESTAMPTZ DEFAULT now(),
  updated_at                  TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT agency_bot_configs_org_unique UNIQUE (organization_id)
);

CREATE TABLE IF NOT EXISTS public.agency_channel_configs (
  id                      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         UUID        NOT NULL,
  channel_type            TEXT        NOT NULL CHECK (channel_type IN (
                            'whatsapp','instagram_dm','instagram_comment',
                            'facebook_dm','facebook_comment'
                          )),
  agent_name              TEXT,
  agent_role              TEXT,
  agent_description       TEXT,
  tone                    TEXT,
  formality               TEXT,
  use_emojis              BOOLEAN,
  response_length         TEXT,
  objective               TEXT,
  instructions            TEXT,
  behavior_use_knowledge  BOOLEAN,
  behavior_collect_data   BOOLEAN,
  behavior_handoff        BOOLEAN,
  handoff_keywords        TEXT[],
  handoff_after_mins      INTEGER,
  behavior_create_opportunity  BOOLEAN DEFAULT false,
  respond_outside_hours        BOOLEAN DEFAULT false,
  outside_hours_message        TEXT,
  is_enabled              BOOLEAN     DEFAULT true,
  created_at              TIMESTAMPTZ DEFAULT now(),
  updated_at              TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT agency_channel_configs_org_channel_unique UNIQUE (organization_id, channel_type)
);

-- Campos de config independente por canal (padrão ChatbotAgentePage).
-- Idempotente: garante as colunas em bancos já provisionados com versão anterior.
ALTER TABLE public.agency_channel_configs
  ADD COLUMN IF NOT EXISTS behavior_create_opportunity BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS respond_outside_hours        BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS outside_hours_message        TEXT;

CREATE TABLE IF NOT EXISTS public.agency_knowledge_faqs (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL,
  question        TEXT        NOT NULL,
  answer          TEXT        NOT NULL,
  category        TEXT,
  priority        INTEGER     DEFAULT 0,
  active          BOOLEAN     DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.agency_knowledge_policies (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID        NOT NULL,
  title           TEXT        NOT NULL,
  content         TEXT        NOT NULL,
  policy_type     TEXT,
  active          BOOLEAN     DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

-- ── 12. RLS ───────────────────────────────────────────────────────────────────

>>>>>>> maestria/main
DO $rls$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'crm_users','crm_contacts','crm_products','crm_pipeline_stages',
    'crm_deals','crm_whatsapp_sessions','ai_reminders','ai_settings',
    'ai_events','client_charges'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "authenticated_access" ON public.%I', t);
    EXECUTE format('CREATE POLICY "authenticated_access" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t);
    EXECUTE format('DROP POLICY IF EXISTS "no_anon_access" ON public.%I', t);
    EXECUTE format('CREATE POLICY "no_anon_access" ON public.%I FOR ALL TO anon USING (false)', t);
  END LOOP;
END $rls$;

<<<<<<< HEAD
=======
-- RLS das tabelas de agency bot (sem get_user_organization_id no Banco B —
-- acesso autenticado total, mesma política das demais tabelas operacionais)
DO $rls_agency$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'agency_bot_configs',
    'agency_channel_configs',
    'agency_knowledge_faqs',
    'agency_knowledge_policies'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "authenticated_access" ON public.%I', t);
    EXECUTE format('CREATE POLICY "authenticated_access" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t);
    EXECUTE format('DROP POLICY IF EXISTS "no_anon_access" ON public.%I', t);
    EXECUTE format('CREATE POLICY "no_anon_access" ON public.%I FOR ALL TO anon USING (false)', t);
  END LOOP;
END $rls_agency$;

-- ── 13. GRANTs ────────────────────────────────────────────────────────────────

GRANT ALL ON public.agency_bot_configs        TO authenticated, service_role;
GRANT ALL ON public.agency_channel_configs    TO authenticated, service_role;
GRANT ALL ON public.agency_knowledge_faqs     TO authenticated, service_role;
GRANT ALL ON public.agency_knowledge_policies TO authenticated, service_role;

-- ── 14. Trigger updated_at ────────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

DO $trg$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'crm_users','crm_contacts','crm_products','crm_deals',
    'crm_whatsapp_sessions','ai_reminders','ai_settings',
<<<<<<< HEAD
    'ai_events','client_charges'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t, t);
  END LOOP;
END $trg$;

=======
    'ai_events','client_charges',
    'agency_bot_configs','agency_channel_configs',
    'agency_knowledge_faqs','agency_knowledge_policies'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t, t);
  END LOOP;
END $trg$;

-- ── 15. Trigger auth.users → crm_users ───────────────────────────────────────

>>>>>>> maestria/main
CREATE OR REPLACE FUNCTION public.sync_auth_user_to_crm()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_client_id TEXT; v_role TEXT; v_full_name TEXT;
BEGIN
  v_client_id := COALESCE(NEW.raw_user_meta_data->>'client_id', NEW.raw_app_meta_data->>'client_id');
  v_role      := COALESCE(NEW.raw_user_meta_data->>'role', NEW.raw_app_meta_data->>'role', 'member');
  v_full_name := COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1));
  IF v_client_id IS NULL OR v_client_id = '' THEN RETURN NEW; END IF;
  INSERT INTO public.crm_users (id, client_id, email, full_name, role, active)
  VALUES (NEW.id, v_client_id, NEW.email, v_full_name, v_role, true)
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = COALESCE(EXCLUDED.full_name, crm_users.full_name),
    updated_at = now();
  RETURN NEW;
END; $$;

DO $auth_trg1$
BEGIN
  BEGIN
    DROP TRIGGER IF EXISTS trg_sync_auth_user ON auth.users;
<<<<<<< HEAD
  EXCEPTION WHEN insufficient_privilege OR others THEN
    NULL;
=======
  EXCEPTION WHEN insufficient_privilege OR others THEN NULL;
>>>>>>> maestria/main
  END;
  BEGIN
    CREATE TRIGGER trg_sync_auth_user
      AFTER INSERT OR UPDATE OF email, raw_user_meta_data, raw_app_meta_data ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.sync_auth_user_to_crm();
<<<<<<< HEAD
  EXCEPTION WHEN duplicate_object OR insufficient_privilege OR others THEN
    NULL;
=======
  EXCEPTION WHEN duplicate_object OR insufficient_privilege OR others THEN NULL;
>>>>>>> maestria/main
  END;
END $auth_trg1$;

CREATE OR REPLACE FUNCTION public.update_crm_user_last_seen()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.last_sign_in_at IS DISTINCT FROM NEW.last_sign_in_at AND NEW.last_sign_in_at IS NOT NULL THEN
    UPDATE public.crm_users SET last_seen_at = NEW.last_sign_in_at, updated_at = now() WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END; $$;

DO $auth_trg2$
BEGIN
  BEGIN
    DROP TRIGGER IF EXISTS trg_crm_user_last_seen ON auth.users;
<<<<<<< HEAD
  EXCEPTION WHEN insufficient_privilege OR others THEN
    NULL;
=======
  EXCEPTION WHEN insufficient_privilege OR others THEN NULL;
>>>>>>> maestria/main
  END;
  BEGIN
    CREATE TRIGGER trg_crm_user_last_seen
      AFTER UPDATE OF last_sign_in_at ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.update_crm_user_last_seen();
<<<<<<< HEAD
  EXCEPTION WHEN duplicate_object OR insufficient_privilege OR others THEN
    NULL;
  END;
END $auth_trg2$;

=======
  EXCEPTION WHEN duplicate_object OR insufficient_privilege OR others THEN NULL;
  END;
END $auth_trg2$;

-- ── 16. RPC: save_asaas_settings ─────────────────────────────────────────────

>>>>>>> maestria/main
CREATE OR REPLACE FUNCTION public.save_asaas_settings(
  p_asaas_api_key TEXT DEFAULT NULL,
  p_pix_enabled BOOLEAN DEFAULT true,
  p_boleto_enabled BOOLEAN DEFAULT true,
  p_credit_card_enabled BOOLEAN DEFAULT false
) RETURNS JSONB SECURITY DEFINER LANGUAGE plpgsql AS $$
DECLARE v_id UUID;
BEGIN
  SELECT id INTO v_id FROM public.ai_settings LIMIT 1;
  IF v_id IS NOT NULL THEN
    IF p_asaas_api_key IS NOT NULL AND p_asaas_api_key <> '' THEN
      UPDATE public.ai_settings SET asaas_api_key=p_asaas_api_key, asaas_api_key_set=true,
        pix_enabled=p_pix_enabled, boleto_enabled=p_boleto_enabled,
        credit_card_enabled=p_credit_card_enabled, updated_at=now() WHERE id=v_id;
    ELSE
      UPDATE public.ai_settings SET pix_enabled=p_pix_enabled, boleto_enabled=p_boleto_enabled,
        credit_card_enabled=p_credit_card_enabled, updated_at=now() WHERE id=v_id;
    END IF;
  ELSE
    INSERT INTO public.ai_settings (asaas_api_key, asaas_api_key_set, pix_enabled, boleto_enabled, credit_card_enabled)
    VALUES (NULLIF(p_asaas_api_key,''), (p_asaas_api_key IS NOT NULL AND p_asaas_api_key<>''),
      p_pix_enabled, p_boleto_enabled, p_credit_card_enabled) RETURNING id INTO v_id;
  END IF;
  RETURN jsonb_build_object('success', true, 'asaas_api_key_set',
    (SELECT asaas_api_key_set FROM public.ai_settings WHERE id=v_id));
END; $$;

<<<<<<< HEAD
=======
-- ── 17. RPC: exec_sql ─────────────────────────────────────────────────────────

>>>>>>> maestria/main
CREATE OR REPLACE FUNCTION public.exec_sql(sql_query TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  EXECUTE sql_query;
  RETURN jsonb_build_object('success', true);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END; $$;

REVOKE ALL ON FUNCTION public.exec_sql(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.exec_sql(TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.exec_sql(TEXT) FROM authenticated;

<<<<<<< HEAD
-- ── Upgrades incrementais (aplicados em bancos legados a cada execução) ────────
-- Cada bloco é idempotente e corrige estruturas de versões anteriores do schema.

-- v3.1: ai_events — adiciona colunas novas se não existirem
ALTER TABLE public.ai_events ADD COLUMN IF NOT EXISTS client_id   TEXT;
ALTER TABLE public.ai_events ADD COLUMN IF NOT EXISTS rules       TEXT;
ALTER TABLE public.ai_events ADD COLUMN IF NOT EXISTS updated_at  TIMESTAMPTZ NOT NULL DEFAULT now();

-- v3.1: ai_events — converte coluna time de TIME para TEXT se ainda for TIME
=======
-- ── 18. RPC: get_agency_bot_context ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_agency_bot_context(p_organization_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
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
$$;

GRANT EXECUTE ON FUNCTION public.get_agency_bot_context(UUID) TO authenticated, service_role;

-- ── 19. Upgrades incrementais (idempotência para bancos legados) ──────────────

-- ai_events: adiciona colunas novas se não existirem
ALTER TABLE public.ai_events ADD COLUMN IF NOT EXISTS client_id  TEXT;
ALTER TABLE public.ai_events ADD COLUMN IF NOT EXISTS rules      TEXT;
ALTER TABLE public.ai_events ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- ai_events: converte coluna time de TIME para TEXT se ainda for TIME
>>>>>>> maestria/main
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
<<<<<<< HEAD
    WHERE table_schema = 'public'
      AND table_name   = 'ai_events'
      AND column_name  = 'time'
      AND data_type    = 'time without time zone'
  ) THEN
    ALTER TABLE public.ai_events
      ALTER COLUMN time TYPE TEXT USING to_char(time, 'HH24:MI');
  END IF;
END $$;

-- v3.1: ai_events — migra valores legados do enum type
=======
    WHERE table_schema = 'public' AND table_name = 'ai_events'
      AND column_name = 'time' AND data_type = 'time without time zone'
  ) THEN
    ALTER TABLE public.ai_events ALTER COLUMN time TYPE TEXT USING to_char(time, 'HH24:MI');
  END IF;
END $$;

-- ai_events: migra valores legados do enum type
>>>>>>> maestria/main
UPDATE public.ai_events SET type = 'musica_ao_vivo' WHERE type = 'schedule';
UPDATE public.ai_events SET type = 'dia_especial'   WHERE type = 'event';
UPDATE public.ai_events SET type = 'musica_ao_vivo'
  WHERE type IS NULL OR type NOT IN ('musica_ao_vivo','dia_especial');

<<<<<<< HEAD
-- v3.1: ai_events — remove constraint antiga e recria com novos valores
=======
-- ai_events: remove constraint antiga e recria com novos valores
>>>>>>> maestria/main
DO $$
DECLARE v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.ai_events'::regclass
    AND contype  = 'c'
    AND pg_get_constraintdef(oid) LIKE '%type%'
    AND conname <> 'ai_events_type_check';
  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.ai_events DROP CONSTRAINT %I', v_constraint);
  END IF;
END $$;

ALTER TABLE public.ai_events DROP CONSTRAINT IF EXISTS ai_events_type_check;
ALTER TABLE public.ai_events
  ADD CONSTRAINT ai_events_type_check
  CHECK (type IN ('musica_ao_vivo','dia_especial'));

<<<<<<< HEAD
-- v3.1: ai_events — recria índices que dependem de client_id
CREATE INDEX IF NOT EXISTS idx_ai_events_client_id ON public.ai_events(client_id);

-- v3.1: client_charges — garante colunas se tabela já existir sem algumas delas
=======
CREATE INDEX IF NOT EXISTS idx_ai_events_client_id ON public.ai_events(client_id);

-- client_charges: garante colunas se tabela já existir sem algumas delas
>>>>>>> maestria/main
ALTER TABLE public.client_charges ADD COLUMN IF NOT EXISTS notes        TEXT;
ALTER TABLE public.client_charges ADD COLUMN IF NOT EXISTS metadata     JSONB DEFAULT '{}';
ALTER TABLE public.client_charges ADD COLUMN IF NOT EXISTS external_ref TEXT;

<<<<<<< HEAD
-- v3.2: tabelas IA — adiciona coluna rules se não existir
=======
-- tabelas IA: adiciona coluna rules se não existir
>>>>>>> maestria/main
ALTER TABLE public.ai_promotions  ADD COLUMN IF NOT EXISTS rules TEXT;
ALTER TABLE public.ai_suggestions ADD COLUMN IF NOT EXISTS rules TEXT;
ALTER TABLE public.ai_notices     ADD COLUMN IF NOT EXISTS rules TEXT;

<<<<<<< HEAD
INSERT INTO public.schema_migrations (version)
VALUES ('bank_b_full_schema_v3')
ON CONFLICT (version) DO NOTHING;

INSERT INTO public.schema_migrations (version)
VALUES ('bank_b_upgrade_v3_1')
ON CONFLICT (version) DO NOTHING;

INSERT INTO public.schema_migrations (version)
VALUES ('bank_b_upgrade_v3_2')
ON CONFLICT (version) DO NOTHING;

-- ── v4: tabela organic_posts ──────────────────────────────────────────────────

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

ALTER TABLE public.organic_posts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "authenticated_access" ON public.organic_posts;
CREATE POLICY "authenticated_access" ON public.organic_posts
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "no_anon_access" ON public.organic_posts;
CREATE POLICY "no_anon_access" ON public.organic_posts
  FOR ALL TO anon USING (false);

DROP TRIGGER IF EXISTS trg_organic_posts_updated_at ON public.organic_posts;
CREATE TRIGGER trg_organic_posts_updated_at
  BEFORE UPDATE ON public.organic_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.schema_migrations (version)
VALUES ('bank_b_full_schema_v4')
ON CONFLICT (version) DO NOTHING;
=======
-- ── 20. Seed: estágios padrão do pipeline ─────────────────────────────────────

DO $seed$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.crm_pipeline_stages LIMIT 1) THEN
    INSERT INTO public.crm_pipeline_stages (client_id, name, "order", color) VALUES
      ('__pending__', 'Leads',        0, '#6366f1'),
      ('__pending__', 'Qualificados', 1, '#3b82f6'),
      ('__pending__', 'Proposta',     2, '#f59e0b'),
      ('__pending__', 'Negociação',   3, '#ec4899'),
      ('__pending__', 'Ganhos',       4, '#10b981');
  END IF;
END $seed$;

-- ── 21. Versões aplicadas ─────────────────────────────────────────────────────

INSERT INTO public.schema_migrations (version) VALUES ('bank_b_full_schema_v3')   ON CONFLICT (version) DO NOTHING;
INSERT INTO public.schema_migrations (version) VALUES ('bank_b_upgrade_v3_1')     ON CONFLICT (version) DO NOTHING;
INSERT INTO public.schema_migrations (version) VALUES ('bank_b_upgrade_v3_2')     ON CONFLICT (version) DO NOTHING;
INSERT INTO public.schema_migrations (version) VALUES ('bank_b_full_schema_v4')   ON CONFLICT (version) DO NOTHING;
INSERT INTO public.schema_migrations (version) VALUES ('bank_b_full_schema_v5')   ON CONFLICT (version) DO NOTHING;
>>>>>>> maestria/main
