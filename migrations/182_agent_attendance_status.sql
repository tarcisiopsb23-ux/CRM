-- =============================================================================
-- Migration 182: Tabela de disponibilidade de atendimento por usuário CRM
--
-- Registra o status de atendimento (online/offline) de cada usuário CRM
-- do cliente. Consultado pelo n8n no workflow de distribuição de conversas
-- para verificar se o agente pode receber novas conversas.
--
-- Diferente de client_agent_sessions (que usa client_agents.id como FK),
-- esta tabela usa client_crm_users.id diretamente, pois o frontend do
-- cliente autentica via client_crm_users.
-- =============================================================================

-- ── 1. Tabela ─────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.client_crm_user_attendance (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       UUID        NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  crm_user_id     UUID        NOT NULL REFERENCES public.client_crm_users(id) ON DELETE CASCADE,

  -- Apenas online ou offline
  status          TEXT        NOT NULL DEFAULT 'offline'
                  CHECK (status IN ('online', 'offline')),

  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (crm_user_id)  -- um registro por usuário
);

CREATE INDEX IF NOT EXISTS idx_ccua_client_online
  ON public.client_crm_user_attendance(client_id, status)
  WHERE status = 'online';

CREATE INDEX IF NOT EXISTS idx_ccua_crm_user
  ON public.client_crm_user_attendance(crm_user_id);

DROP TRIGGER IF EXISTS trg_ccua_updated_at ON public.client_crm_user_attendance;
CREATE TRIGGER trg_ccua_updated_at
  BEFORE UPDATE ON public.client_crm_user_attendance
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE public.client_crm_user_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ccua_client_access" ON public.client_crm_user_attendance;
CREATE POLICY "ccua_client_access" ON public.client_crm_user_attendance
  FOR ALL TO authenticated
  USING (
    client_id IN (
      SELECT client_id FROM public.client_crm_users
      WHERE id = auth.uid()
      UNION
      SELECT id FROM public.clients
      WHERE organization_id = get_user_organization_id()
    )
  )
  WITH CHECK (
    client_id IN (
      SELECT client_id FROM public.client_crm_users
      WHERE id = auth.uid()
      UNION
      SELECT id FROM public.clients
      WHERE organization_id = get_user_organization_id()
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_crm_user_attendance TO authenticated;

-- ── 2. RPC: set_crm_user_attendance ───────────────────────────────────────────
-- Atualiza o status online/offline do usuário CRM autenticado.
-- O n8n pode chamar com service_role sem passar crm_user_id (usa auth.uid()).

CREATE OR REPLACE FUNCTION public.set_crm_user_attendance(
  p_status      TEXT,          -- 'online' ou 'offline'
  p_crm_user_id UUID DEFAULT NULL  -- NULL = usa auth.uid()
)
RETURNS JSONB
SECURITY DEFINER
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id   UUID;
  v_client_id UUID;
  v_org_id    UUID;
BEGIN
  v_user_id := COALESCE(p_crm_user_id, auth.uid());

  IF p_status NOT IN ('online', 'offline') THEN
    RAISE EXCEPTION 'status_invalido: use online ou offline';
  END IF;

  SELECT client_id, organization_id
  INTO v_client_id, v_org_id
  FROM public.client_crm_users
  WHERE id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'usuario_nao_encontrado';
  END IF;

  INSERT INTO public.client_crm_user_attendance(
    client_id, organization_id, crm_user_id, status, updated_at
  )
  VALUES (v_client_id, v_org_id, v_user_id, p_status, now())
  ON CONFLICT (crm_user_id) DO UPDATE
    SET status     = EXCLUDED.status,
        updated_at = now();

  RETURN jsonb_build_object(
    'success',      true,
    'crm_user_id',  v_user_id,
    'status',       p_status,
    'updated_at',   now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_crm_user_attendance TO authenticated;

-- ── 3. RPC: get_crm_user_attendance ───────────────────────────────────────────
-- Retorna o status atual do usuário autenticado (ou de um usuário específico).

CREATE OR REPLACE FUNCTION public.get_crm_user_attendance(
  p_crm_user_id UUID DEFAULT NULL
)
RETURNS TEXT
SECURITY DEFINER
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id UUID;
  v_status  TEXT;
BEGIN
  v_user_id := COALESCE(p_crm_user_id, auth.uid());

  SELECT status INTO v_status
  FROM public.client_crm_user_attendance
  WHERE crm_user_id = v_user_id;

  RETURN COALESCE(v_status, 'offline');
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_crm_user_attendance TO authenticated;

-- ── 4. View para o n8n: agentes online por cliente ───────────────────────────
-- O n8n consulta esta view para saber quem pode receber conversas.

CREATE OR REPLACE VIEW public.client_online_agents AS
SELECT
  a.client_id,
  a.organization_id,
  a.id          AS crm_user_id,
  a.full_name,
  a.email,
  a.role,
  s.status,
  s.updated_at  AS status_updated_at
FROM public.client_crm_users a
JOIN public.client_crm_user_attendance s ON s.crm_user_id = a.id
WHERE s.status = 'online'
  AND a.is_active = true;

GRANT SELECT ON public.client_online_agents TO authenticated;
