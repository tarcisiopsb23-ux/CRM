-- Migration 178: backfill dashboard_users para tenants provisionados via Banco B
-- Idempotente: ON CONFLICT DO NOTHING, envolvido em blocos DO $$ ... END $$

-- Passo 1: inserir linhas em dashboard_users para tenants ativos sem linha válida
INSERT INTO public.dashboard_users (
  client_id,
  real_email,
  full_name,
  client_slug,
  organization_id,
  login_key,
  role,
  is_primary,
  active,
  is_support,
  invite_pending,
  auth_user_id
)
SELECT
  p.client_id,
  p.primary_user_email,
  COALESCE(c.company_name, c.name, p.primary_user_email),
  c.slug,
  c.organization_id,
  p.primary_user_email || '::' || c.slug,
  'admin',
  true,
  true,
  false,
  true,
  NULL
FROM public.crm_client_plans p
JOIN public.clients c ON c.id = p.client_id
WHERE
  p.primary_user_email IS NOT NULL
  AND p.subscription_status != 'cancelado'
  AND NOT EXISTS (
    SELECT 1
    FROM public.dashboard_users du
    WHERE du.client_id = p.client_id
      AND du.is_support = false
      AND du.auth_user_id IS NOT NULL
  )
ON CONFLICT (login_key) DO NOTHING;

-- Passo 2: backfill de last_seen_at a partir de auth.users
DO $$
BEGIN
  UPDATE public.dashboard_users du
  SET last_seen_at = au.last_sign_in_at
  FROM auth.users au
  WHERE du.auth_user_id = au.id
    AND du.last_seen_at IS NULL
    AND au.last_sign_in_at IS NOT NULL;
EXCEPTION WHEN OTHERS THEN
  -- Silencia se auth.users não estiver acessível
  NULL;
END $$;
