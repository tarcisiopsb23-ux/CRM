-- Migration 181: Backfill de profiles ausentes
--
-- Cria profiles para usuários em auth.users que não têm registro em profiles.
-- Aplica apenas para usuários internos da agência (sem client_id nos metadados).
-- Usuários de clientes C8 (com client_id) ficam com role 'viewer'.
--
-- Idempotente: INSERT ... ON CONFLICT DO NOTHING

DO $$
DECLARE
  v_org_id UUID;
BEGIN
  -- Pega a organização da agência (single-tenant)
  SELECT id INTO v_org_id FROM public.organizations LIMIT 1;

  IF v_org_id IS NULL THEN
    RAISE NOTICE 'Nenhuma organização encontrada — backfill ignorado.';
    RETURN;
  END IF;

  -- Cria profiles para auth.users sem profile ainda
  INSERT INTO public.profiles (id, organization_id, full_name, email, role)
  SELECT
    u.id,
    v_org_id,
    COALESCE(
      u.raw_user_meta_data->>'full_name',
      u.raw_user_meta_data->>'name',
      split_part(COALESCE(u.raw_user_meta_data->>'real_email', u.email), '@', 1)
    ),
    COALESCE(u.raw_user_meta_data->>'real_email', u.email, u.id::text),
    CASE
      WHEN u.raw_user_meta_data->>'client_id' IS NOT NULL THEN 'viewer'::public.user_role
      ELSE 'member'::public.user_role
    END
  FROM auth.users u
  WHERE NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = u.id
  )
  AND u.deleted_at IS NULL;

  RAISE NOTICE 'Backfill concluído.';
END $$;

INSERT INTO public.schema_migrations (version)
VALUES ('181_backfill_profiles_missing')
ON CONFLICT (version) DO NOTHING;
