-- Migration 179: corrigir RPC update_dashboard_user_last_seen para funcionar
-- mesmo quando auth_user_id ainda é NULL (usuários do backfill 178).
-- Adiciona parâmetro de e-mail como fallback e vincula auth_user_id na primeira vez.

CREATE OR REPLACE FUNCTION public.update_dashboard_user_last_seen(
  p_auth_user_id UUID,
  p_real_email   TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- 1. Atualiza pelo auth_user_id (caminho principal)
  UPDATE public.dashboard_users
  SET last_seen_at = now(),
      updated_at   = now()
  WHERE auth_user_id = p_auth_user_id;

  -- 2. Se não atualizou nenhuma linha e temos o e-mail, vincular auth_user_id
  --    e atualizar last_seen_at na mesma operação (usuários do backfill 178)
  IF NOT FOUND AND p_real_email IS NOT NULL THEN
    UPDATE public.dashboard_users
    SET auth_user_id = p_auth_user_id,
        last_seen_at = now(),
        invite_pending = false,
        updated_at   = now()
    WHERE real_email = p_real_email
      AND auth_user_id IS NULL
      AND active = true;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_dashboard_user_last_seen(UUID, TEXT)
  TO authenticated, service_role;
