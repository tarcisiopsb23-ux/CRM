-- =============================================================================
-- Migration 173: Corrige handle_new_user para usuários de clientes C8 Control
--
-- Contexto:
--   O C8 Control convida usuários para o dashboard de cada cliente da agência.
--   Esses usuários são criados em auth.users do Banco A (organização da agência).
--   O trigger handle_new_user tentava criar uma nova organização para cada um,
--   disparando o guard single-tenant da migration 148.
--
-- Solução:
--   Se o novo usuário tiver 'client_id' em raw_user_meta_data (= usuário de
--   cliente C8), o trigger vincula o profile à organização EXISTENTE da agência
--   e NÃO tenta criar nova organização.
--
--   Usuários internos da agência (sem client_id) continuam funcionando
--   exatamente como antes.
--
-- Idempotente: pode rodar múltiplas vezes sem erro.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id       UUID;
  v_full_name    TEXT;
  v_role         TEXT;
  v_client_id    TEXT;
BEGIN
  -- Detecta se é usuário de cliente C8 Control (tem client_id nos metadados)
  v_client_id := NEW.raw_user_meta_data->>'client_id';

  -- Sempre usa a organização existente da agência (single-tenant)
  SELECT id INTO v_org_id FROM public.organizations LIMIT 1;

  IF v_org_id IS NULL THEN
    -- Setup inicial: cria a única organização
    INSERT INTO public.organizations (name, slug)
    VALUES ('Agência', 'agencia')
    RETURNING id INTO v_org_id;
  END IF;

  -- Nome de exibição
  v_full_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(COALESCE(NEW.raw_user_meta_data->>'real_email', NEW.email), '@', 1)
  );

  -- Usuários de clientes C8 têm role 'viewer' (sem acesso ao painel da agência)
  v_role := CASE
    WHEN v_client_id IS NOT NULL THEN 'viewer'
    ELSE COALESCE(NEW.raw_user_meta_data->>'role', 'member')
  END;

  -- Inserir profile vinculado à organização da agência
  -- Usa apenas colunas que existem em todos os schemas conhecidos
  INSERT INTO public.profiles (id, organization_id, full_name, role)
  VALUES (NEW.id, v_org_id, v_full_name, v_role)
  ON CONFLICT (id) DO UPDATE
    SET organization_id = EXCLUDED.organization_id,
        full_name       = COALESCE(EXCLUDED.full_name, profiles.full_name),
        updated_at      = now();

  RETURN NEW;

EXCEPTION WHEN OTHERS THEN
  -- Log do erro mas não bloqueia a criação do usuário
  -- (o profile pode ser criado/corrigido depois)
  RAISE WARNING '[handle_new_user] erro ao criar profile para %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

-- Recriar o trigger garantindo que aponta para a função corrigida
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

INSERT INTO public.schema_migrations (version)
VALUES ('173_fix_handle_new_user_c8_clients_v2')
ON CONFLICT (version) DO NOTHING;
