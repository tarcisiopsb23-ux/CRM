-- Migration 178: backfill dashboard_users para tenants provisionados via Banco B
-- Idempotente: ON CONFLICT (login_key) DO UPDATE para atualizar linhas sem auth_user_id

-- Passo 1: inserir/atualizar linhas em dashboard_users para todos os tenants ativos
-- ON CONFLICT: atualiza apenas se a linha existente ainda não tem auth_user_id vinculado
INSERT INTO public.dashboard_users (
  client_id,
  real_email,
  full_name,
  client_slug,
  organization_id,
  login_key,
  role,
  active,
  is_support,
  invite_pending,
  auth_user_id
)
SELECT
  p.client_id,
  p.primary_user_email,
  COALESCE(c.company, c.name, split_part(p.primary_user_email, '@', 1)),
  c.dashboard_slug,
  c.organization_id,
  p.primary_user_email || '::' || c.dashboard_slug,
  'admin',
  true,
  false,
  true,
  NULL
FROM public.crm_client_plans p
JOIN public.clients c ON c.id = p.client_id
WHERE
  p.primary_user_email IS NOT NULL
  AND p.subscription_status IS DISTINCT FROM 'cancelado'
  AND c.dashboard_slug IS NOT NULL
ON CONFLICT (login_key) DO UPDATE
  SET
    invite_pending  = CASE WHEN dashboard_users.auth_user_id IS NULL THEN true ELSE dashboard_users.invite_pending END,
    full_name       = COALESCE(dashboard_users.full_name, EXCLUDED.full_name),
    updated_at      = now()
  WHERE dashboard_users.auth_user_id IS NULL;

-- Passo 2: backfill de last_seen_at a partir de auth.users para quem já tem auth_user_id
DO $$
BEGIN
  UPDATE public.dashboard_users du
  SET
    last_seen_at = au.last_sign_in_at,
    updated_at   = now()
  FROM auth.users au
  WHERE du.auth_user_id = au.id
    AND du.last_seen_at IS NULL
    AND au.last_sign_in_at IS NOT NULL;
EXCEPTION WHEN OTHERS THEN
  NULL; -- Silencia se auth.users não estiver acessível
END $$;
