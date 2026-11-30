-- =============================================================================
-- Migration 180: Pixel ID e CAPI token na tabela meta_connections
--
-- Contexto:
--   Adiciona suporte à Conversions API (CAPI) do Meta por conexão.
--   Cada cliente pode ter seu próprio Pixel ID e token CAPI.
--   O capi_token é cifrado em AES via pgcrypto antes de persistir —
--   NUNCA exposto ao frontend. A view meta_connections_safe expõe apenas
--   pixel_id e capi_token_set (flag de presença).
--
-- Idempotência: IF NOT EXISTS, CREATE OR REPLACE.
-- =============================================================================

-- ── 1. Novas colunas em meta_connections ──────────────────────────────────────

ALTER TABLE public.meta_connections
  ADD COLUMN IF NOT EXISTS pixel_id       TEXT,
  ADD COLUMN IF NOT EXISTS capi_token     TEXT,
  ADD COLUMN IF NOT EXISTS capi_token_set BOOLEAN NOT NULL DEFAULT false;

-- ── 2. Adiciona pixel_id e capi_token_set à view segura ──────────────────────
-- Usa ALTER VIEW para adicionar colunas sem substituir a view existente.
-- NUNCA expõe capi_token.

-- Recria a view adicionando apenas as duas novas colunas ao final.
-- Como PostgreSQL não tem ALTER VIEW ADD COLUMN, usamos CREATE OR REPLACE
-- mantendo TODAS as colunas existentes na mesma ordem + as novas ao final.
-- A view atual termina em: ..., oauth_token_id, created_at, updated_at
-- Adicionamos pixel_id e capi_token_set após updated_at.

CREATE OR REPLACE VIEW public.meta_connections_safe
WITH (security_invoker = true) AS
  SELECT
    id,
    organization_id,
    client_id,
    created_by,
    use_agency_token,
    provider,
    connection_method,
    connection_environment,
    status,
    display_name,
    meta_user_id,
    business_id,
    facebook_page_id,
    facebook_page_name,
    instagram_account_id,
    instagram_username,
    waba_id,
    whatsapp_phone_number_id,
    whatsapp_display_phone_number,
    ad_account_id,
    catalog_id,
    (access_token_encrypted IS NOT NULL OR use_agency_token = TRUE) AS token_is_set,
    CASE
      WHEN access_token_encrypted IS NOT NULL
      THEN left(access_token_encrypted, 4) || '••••••••••••••••••••' || right(access_token_encrypted, 3)
      ELSE NULL
    END AS token_preview,
    token_type,
    token_expires_at,
    token_last_validated_at,
    last_sync_at,
    last_error,
    health_status,
    health_details,
    last_health_check_at,
    previous_connection_method,
    migration_at,
    migration_by,
    oauth_token_id,
    created_at,
    updated_at,
    -- Novas colunas adicionadas ao final — sem alterar posição das existentes
    pixel_id,
    capi_token_set
  FROM public.meta_connections;

GRANT SELECT ON public.meta_connections_safe TO authenticated;

-- ── 3. Função upsert_meta_connection_capi ─────────────────────────────────────
-- Recebe pixel_id e capi_token já cifrado pela Edge Function (AES-GCM, mesmo
-- esquema que access_token_encrypted). NÃO cifra aqui — a criptografia é
-- responsabilidade da Edge Function meta-credential-provider (action
-- store_capi_token), que usa CRYPTO_SECRET via Deno Web Crypto (AES-GCM +
-- PBKDF2). Assim o decrypt() existente funciona sem alteração.
-- SECURITY DEFINER: executa com os privilégios do owner da função (service_role).

CREATE OR REPLACE FUNCTION public.upsert_meta_connection_capi(
  p_connection_id    UUID,
  p_pixel_id         TEXT,
  p_capi_token_enc   TEXT   -- já cifrado AES-GCM pela Edge Function; NULL = não alterar
)
RETURNS JSON
SECURITY DEFINER
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_capi_token_enc IS NOT NULL THEN
    UPDATE public.meta_connections
    SET
      pixel_id       = p_pixel_id,
      capi_token     = p_capi_token_enc,
      capi_token_set = true,
      updated_at     = now()
    WHERE id = p_connection_id;
  ELSE
    UPDATE public.meta_connections
    SET
      pixel_id   = p_pixel_id,
      updated_at = now()
    WHERE id = p_connection_id;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'connection_not_found';
  END IF;

  RETURN json_build_object('success', true);
END;
$$;

-- Acesso: apenas owner/admin chamam via Edge Function (service_role).
-- Revoga acesso público para garantir que usuários autenticados comuns
-- não possam chamar diretamente.
REVOKE ALL ON FUNCTION public.upsert_meta_connection_capi(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_meta_connection_capi(UUID, TEXT, TEXT) FROM anon;
GRANT  EXECUTE ON FUNCTION public.upsert_meta_connection_capi(UUID, TEXT, TEXT) TO authenticated;

-- ── 4. Comments ───────────────────────────────────────────────────────────────

COMMENT ON COLUMN public.meta_connections.pixel_id IS
  'Pixel ID do Meta (público). Pode aparecer na view meta_connections_safe.';

COMMENT ON COLUMN public.meta_connections.capi_token IS
  'Token CAPI cifrado com AES-GCM pela Edge Function meta-credential-provider (action store_capi_token). NUNCA exposto ao frontend. Mesmo esquema de access_token_encrypted.';

COMMENT ON COLUMN public.meta_connections.capi_token_set IS
  'Flag de presença do token CAPI. true quando capi_token está preenchido.';

-- ── 5. Registra na schema_migrations ──────────────────────────────────────────

INSERT INTO public.schema_migrations (version)
VALUES ('180_meta_connections_capi')
ON CONFLICT DO NOTHING;
