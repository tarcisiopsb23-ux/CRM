-- ── Migration 170: RPC resolve_meta_webhook_payload ─────────────────────────
-- Recebe o payload RAW da Meta (Instagram, Facebook, WhatsApp) diretamente
-- do webhook n8n, extrai e normaliza todos os campos relevantes, e resolve
-- a meta_connection_id pelo ID do canal (instagram_account_id, page_id,
-- waba_id / phone_number_id).
--
-- Tipos de mensagem suportados por canal:
--
--   Instagram DM (object="instagram", entry.messaging):
--     • text          — message.text
--     • image         — message.attachments[0].type = 'image'
--     • audio         — message.attachments[0].type = 'audio'
--     • video         — message.attachments[0].type = 'video'
--     • story_reply   — message.reply_to.story presente (DM respondendo a story)
--     • story_mention — message.attachments[0].type = 'story_mention'
--
--   Instagram Comment (object="instagram", entry.changes[field="comments"]):
--     • comment
--
--   Facebook DM (object="page", entry.messaging):
--     • text, image, audio, video (primeiro attachment)
--
--   Facebook Comment (object="page", entry.changes[field="feed", item="comment"]):
--     • comment
--
--   WhatsApp (object="whatsapp_business_account"):
--     • text, image, audio, video, document, sticker
--     (msg.type mapeia diretamente)
--
-- Retorno em caso de sucesso:
--   connection_id, organization_id, client_id,
--   channel, event_type, message_type,
--   sender_id, sender_name,
--   content, media_url, media_type, media_id,
--   story_url, story_id,          ← preenchidos apenas para story_reply/mention
--   external_event_id, timestamp_ms
--
-- Retorno em caso de erro:
--   { "error": "...", "channel": "...", "channel_id": "..." }
--
-- Banco A only. Sem impacto no Banco B.

CREATE OR REPLACE FUNCTION public.resolve_meta_webhook_payload(
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_object            TEXT;
  v_entry             JSONB;

  -- Identificadores do canal (para lookup na meta_connections)
  v_channel           TEXT;
  v_channel_id        TEXT;   -- instagram_account_id | page_id | waba_id
  v_phone_number_id   TEXT;   -- whatsapp only

  -- Campos do evento normalizados
  v_event_type        TEXT;
  v_message_type      TEXT;
  v_sender_id         TEXT;
  v_sender_name       TEXT;
  v_content           TEXT;   -- texto da mensagem
  v_media_url         TEXT;   -- URL pública do arquivo (quando disponível)
  v_media_type        TEXT;   -- image | audio | video | document | sticker
  v_media_id          TEXT;   -- ID no servidor da Meta (para download via API)
  v_story_url         TEXT;   -- URL do story (story_reply / story_mention)
  v_story_id          TEXT;   -- ID do story
  v_external_event_id TEXT;
  v_timestamp_ms      BIGINT;

  -- Auxiliares
  v_msg               JSONB;
  v_attachment        JSONB;
  v_reply_to          JSONB;
  v_chg_value         JSONB;

  -- Resultado do lookup
  v_conn              RECORD;
BEGIN
  v_object := p_payload->>'object';
  v_entry  := p_payload->'entry'->0;

  -- ════════════════════════════════════════════════════════════════════════════
  -- INSTAGRAM  (object = "instagram")
  -- ════════════════════════════════════════════════════════════════════════════
  IF v_object = 'instagram' THEN
    v_channel    := 'instagram';
    v_channel_id := v_entry->>'id';   -- instagram_account_id

    -- ── DM (entry.messaging[0].message presente) ────────────────────────────
    v_msg := v_entry->'messaging'->0;
    IF v_msg IS NOT NULL AND v_msg->'message' IS NOT NULL THEN

      -- Ignora echoes (mensagens enviadas pela própria conta business)
      IF (v_msg->'message'->>'is_echo')::BOOLEAN IS TRUE THEN
        RETURN jsonb_build_object(
          'error',  'no_message',
          'detail', 'Echo message — mensagem enviada pela própria conta, ignorar',
          'channel', 'instagram'
        );
      END IF;

      v_event_type        := 'instagram_dm';
      v_sender_id         := v_msg->'sender'->>'id';
      v_external_event_id := v_msg->'message'->>'mid';
      -- IG/FB timestamps já vêm em milissegundos (ex: 1793849877466)
      v_timestamp_ms      := (v_msg->>'timestamp')::BIGINT;
      v_content           := v_msg->'message'->>'text';

      -- reply_to.story → story_reply (é uma DM respondendo a um story)
      v_reply_to := v_msg->'message'->'reply_to';
      IF v_reply_to->'story' IS NOT NULL THEN
        v_event_type  := 'instagram_dm';   -- trafega como DM
        v_message_type := 'story_reply';
        v_story_url   := v_reply_to->'story'->>'url';
        v_story_id    := v_reply_to->'story'->>'id';
        -- content pode ser o texto enviado junto ao reply (pode ser null)

      -- attachments (image / audio / video / story_mention)
      ELSIF v_msg->'message'->'attachments' IS NOT NULL THEN
        v_attachment := v_msg->'message'->'attachments'->0;
        v_media_type := v_attachment->>'type';   -- 'image','audio','video','story_mention'

        IF v_media_type = 'story_mention' THEN
          v_message_type := 'story_mention';
          v_story_url    := v_attachment->'payload'->>'url';
          v_story_id     := v_attachment->'payload'->>'sticker_id';
        ELSE
          v_message_type := v_media_type;   -- 'image' | 'audio' | 'video'
          v_media_url    := v_attachment->'payload'->>'url';
          v_media_id     := v_attachment->'payload'->>'id';
        END IF;

      -- texto simples
      ELSE
        v_message_type := 'text';
      END IF;

    -- ── Comentário (entry.changes[field="comments"]) ─────────────────────────
    ELSE
      v_chg_value := v_entry->'changes'->0->'value';
      IF v_chg_value IS NOT NULL THEN
        v_event_type        := 'instagram_comment'
        ;
        v_message_type      := 'comment';
        v_sender_id         := v_chg_value->'from'->>'id';
        v_sender_name       := v_chg_value->'from'->>'username';
        v_content           := v_chg_value->>'text';
        v_external_event_id := v_chg_value->>'id';
        -- comentários IG: timestamp em segundos → converter para ms
        v_timestamp_ms      := (v_chg_value->>'timestamp')::BIGINT * 1000;
      END IF;
    END IF;

  -- ════════════════════════════════════════════════════════════════════════════
  -- FACEBOOK  (object = "page")
  -- ════════════════════════════════════════════════════════════════════════════
  ELSIF v_object = 'page' THEN
    v_channel    := 'facebook';
    v_channel_id := v_entry->>'id';   -- page_id

    -- ── DM (entry.messaging[0].message presente) ────────────────────────────
    v_msg := v_entry->'messaging'->0;
    IF v_msg IS NOT NULL AND v_msg->'message' IS NOT NULL THEN

      -- Ignora echoes (mensagens enviadas pela própria conta business)
      IF (v_msg->'message'->>'is_echo')::BOOLEAN IS TRUE THEN
        RETURN jsonb_build_object(
          'error',  'no_message',
          'detail', 'Echo message — mensagem enviada pela própria conta, ignorar',
          'channel', 'facebook'
        );
      END IF;

      v_event_type        := 'facebook_dm';
      v_sender_id         := v_msg->'sender'->>'id';
      v_external_event_id := v_msg->'message'->>'mid';
      v_timestamp_ms      := (v_msg->>'timestamp')::BIGINT;
      v_content           := v_msg->'message'->>'text';

      -- attachments (image / audio / video / document)
      IF v_msg->'message'->'attachments' IS NOT NULL THEN
        v_attachment   := v_msg->'message'->'attachments'->0;
        v_media_type   := v_attachment->>'type';
        v_message_type := v_media_type;
        v_media_url    := v_attachment->'payload'->>'url';
        v_media_id     := v_attachment->'payload'->>'id';
      ELSE
        v_message_type := 'text';
      END IF;

    -- ── Comentário (entry.changes[field="feed", item="comment"]) ─────────────
    ELSE
      v_chg_value := v_entry->'changes'->0->'value';
      IF v_chg_value IS NOT NULL AND v_chg_value->>'item' = 'comment' THEN
        v_event_type        := 'facebook_comment';
        v_message_type      := 'comment';
        v_sender_id         := v_chg_value->'from'->>'id';
        v_sender_name       := v_chg_value->'from'->>'name';
        v_content           := v_chg_value->>'message';
        v_external_event_id := v_chg_value->>'comment_id';
        v_timestamp_ms      := (v_chg_value->>'created_time')::BIGINT * 1000;
      END IF;
    END IF;

  -- ════════════════════════════════════════════════════════════════════════════
  -- WHATSAPP  (object = "whatsapp_business_account")
  -- ════════════════════════════════════════════════════════════════════════════
  ELSIF v_object = 'whatsapp_business_account' THEN
    v_channel         := 'whatsapp';
    v_channel_id      := v_entry->>'id';   -- waba_id
    v_chg_value       := v_entry->'changes'->0->'value';
    v_phone_number_id := v_chg_value->'metadata'->>'phone_number_id';
    v_msg             := v_chg_value->'messages'->0;

    IF v_msg IS NULL THEN
      -- Pode ser um status callback (delivered/read) — ignorar silenciosamente
      RETURN jsonb_build_object(
        'error',   'no_message',
        'detail',  'WhatsApp status callback or empty messages array — not an inbound message',
        'channel', 'whatsapp'
      );
    END IF;

    v_event_type        := 'whatsapp_message';
    v_sender_id         := v_msg->>'from';
    v_external_event_id := v_msg->>'id';
    v_timestamp_ms      := (v_msg->>'timestamp')::BIGINT * 1000;  -- WA envia em segundos

    -- Nome do contato (vem no array contacts[], não no msg)
    SELECT c->>'name'
    INTO v_sender_name
    FROM jsonb_array_elements(COALESCE(v_chg_value->'contacts', '[]'::jsonb)) AS c
    WHERE c->>'wa_id' = v_sender_id
    LIMIT 1;

    v_message_type := COALESCE(v_msg->>'type', 'text');

    CASE v_message_type
      WHEN 'text' THEN
        v_content := v_msg->'text'->>'body';

      WHEN 'image' THEN
        v_media_id   := v_msg->'image'->>'id';
        v_media_type := 'image';
        v_content    := v_msg->'image'->>'caption';
        -- URL não vem direto no webhook; precisa chamar a Media API com o id

      WHEN 'audio' THEN
        v_media_id   := v_msg->'audio'->>'id';
        v_media_type := 'audio';
        -- voice note tem voice: true
        IF (v_msg->'audio'->>'voice')::BOOLEAN THEN
          v_message_type := 'audio';  -- mesmo tipo, voice flag está no media_id
        END IF;

      WHEN 'video' THEN
        v_media_id   := v_msg->'video'->>'id';
        v_media_type := 'video';
        v_content    := v_msg->'video'->>'caption';

      WHEN 'document' THEN
        v_media_id   := v_msg->'document'->>'id';
        v_media_type := 'document';
        v_content    := v_msg->'document'->>'filename';

      WHEN 'sticker' THEN
        v_media_id   := v_msg->'sticker'->>'id';
        v_media_type := 'sticker';

      ELSE
        -- tipos não tratados (location, reaction, interactive, etc.)
        -- retorna o type e o conteúdo raw via content=null; não falha
        NULL;
    END CASE;

  -- ── Objeto não reconhecido ────────────────────────────────────────────────
  ELSE
    RETURN jsonb_build_object(
      'error',  'unsupported_object',
      'object', v_object
    );
  END IF;

  -- ── Valida que extraímos o mínimo necessário ──────────────────────────────
  IF v_event_type IS NULL OR v_sender_id IS NULL THEN
    RETURN jsonb_build_object(
      'error',   'parse_failed',
      'detail',  'Could not extract event_type or sender_id from payload',
      'channel', v_channel,
      'object',  v_object
    );
  END IF;

  -- ════════════════════════════════════════════════════════════════════════════
  -- RESOLVE meta_connection pelo ID do canal
  -- ════════════════════════════════════════════════════════════════════════════
  SELECT id, organization_id, client_id
  INTO v_conn
  FROM public.meta_connections
  WHERE status = 'active'
    AND CASE v_channel
          WHEN 'instagram' THEN instagram_account_id      = v_channel_id
          WHEN 'facebook'  THEN facebook_page_id          = v_channel_id
          WHEN 'whatsapp'  THEN (
                                   waba_id                    = v_channel_id
                                OR whatsapp_phone_number_id   = v_phone_number_id
                                )
          ELSE false
        END
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'error',      'connection_not_found',
      'channel',    v_channel,
      'channel_id', v_channel_id
    );
  END IF;

  -- ════════════════════════════════════════════════════════════════════════════
  -- RETORNO NORMALIZADO
  -- ════════════════════════════════════════════════════════════════════════════
  RETURN jsonb_build_object(
    -- Conexão resolvida
    'connection_id',      v_conn.id,
    'organization_id',    v_conn.organization_id,
    'client_id',          v_conn.client_id,

    -- Identificação do canal e evento
    'channel',            v_channel,
    'event_type',         v_event_type,
    'message_type',       v_message_type,

    -- Remetente
    'sender_id',          v_sender_id,
    'sender_name',        v_sender_name,

    -- Conteúdo
    'content',            v_content,

    -- Mídia (null quando não há)
    'media_url',          v_media_url,
    'media_type',         v_media_type,
    'media_id',           v_media_id,

    -- Story (null quando não é story_reply nem story_mention)
    'story_url',          v_story_url,
    'story_id',           v_story_id,

    -- Metadados
    'external_event_id',  v_external_event_id,
    'timestamp_ms',       v_timestamp_ms
  );
END; $$;

GRANT EXECUTE ON FUNCTION public.resolve_meta_webhook_payload(JSONB)
  TO authenticated, anon, service_role;

-- ── Version marker ────────────────────────────────────────────────────────────
INSERT INTO public.schema_migrations (version)
VALUES ('170_resolve_meta_webhook_payload')
ON CONFLICT (version) DO NOTHING;
