/**
 * save-inbound-media
 *
 * Recebe mídia inbound em base64 (JSON) e:
 *   1. Faz upload no Supabase Storage privado (bucket: "inbox-media")
 *   2. Gera signed URL com TTL de 7 anos
 *   3. Insere registro em client_channel_messages ou omni_messages
 *      com storage_url (permanente) + content (transcrição/descrição)
 *      no mesmo registro — áudio e transcrição no mesmo balão
 *
 * POST /functions/v1/save-inbound-media
 * Headers: Authorization: Bearer <service_role_key>
 * Content-Type: application/json
 *
 * Body (JSON):
 *   file_base64           string   -- arquivo em base64 (obrigatório)
 *   organization_id       string   -- UUID (obrigatório)
 *   conversation_id       string   -- UUID (obrigatório)
 *   channel_type          string   -- "instagram_dm" | "facebook_dm" | "whatsapp" (obrigatório)
 *   media_type            string   -- "image" | "audio" | "video" | "document" (obrigatório)
 *   external_message_id   string   -- ID externo da mensagem para idempotência (obrigatório)
 *   client_id?            string   -- UUID do cliente C8 (opcional)
 *   content?              string   -- transcrição (áudio) ou descrição (imagem) (opcional)
 *   sender_name?          string   -- nome do remetente (opcional)
 *   mime_type?            string   -- ex: "audio/ogg" (opcional, usa default se omitido)
 *   filename?             string   -- nome do arquivo (opcional)
 *
 * Response 200:
 *   { success: true, storage_url, storage_path, media_type, ext, message_id }
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BUCKET         = "inbox-media";
const SIGNED_URL_TTL = 220_752_000; // ~7 anos em segundos

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ── Mime → extensão ───────────────────────────────────────────────────────────
function mimeToExt(mime: string): string {
  const map: Record<string, string> = {
    "audio/ogg":         "ogg",
    "audio/mpeg":        "mp3",
    "audio/mp4":         "m4a",
    "audio/aac":         "aac",
    "audio/amr":         "amr",
    "audio/opus":        "opus",
    "audio/webm":        "webm",
    "image/jpeg":        "jpg",
    "image/png":         "png",
    "image/gif":         "gif",
    "image/webp":        "webp",
    "video/mp4":         "mp4",
    "video/3gpp":        "3gp",
    "video/webm":        "webm",
    "application/pdf":   "pdf",
    "application/msword":"doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  };
  return map[mime.split(";")[0].trim()] ?? "bin";
}

// ── Fallback mime por media_type quando não informado ─────────────────────────
const DEFAULT_MIME: Record<string, string> = {
  image:    "image/jpeg",
  audio:    "audio/ogg",
  video:    "video/mp4",
  document: "application/pdf",
};

// ── Handler principal ─────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST")    return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // ── Autenticação ─────────────────────────────────────────────────────────────
  const authHeader = req.headers.get("Authorization") ?? "";
  const userToken  = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : authHeader;
  if (!userToken) return json({ error: "Não autorizado" }, 401);

  let authorized = false;
  try {
    const parts = userToken.split(".");
    if (parts.length === 3) {
      const payload = JSON.parse(atob(parts[1]));
      if (payload.role === "service_role" || payload.role === "anon") authorized = true;
    }
  } catch { /* não é JWT */ }

  if (!authorized) {
    const anonKey    = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceKey;
    const anonClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${userToken}` } },
    });
    const { data: { user } } = await anonClient.auth.getUser();
    if (user) authorized = true;
  }

  if (!authorized) return json({ error: "Não autorizado" }, 401);

  // ── Parse JSON body ──────────────────────────────────────────────────────────
  let body: Record<string, unknown>;
  try { body = await req.json(); }
  catch { return json({ error: "Body inválido — esperado JSON" }, 400); }

  const organization_id      = body.organization_id     as string | undefined;
  const conversation_id      = body.conversation_id     as string | undefined;
  const channel_type         = body.channel_type        as string | undefined;
  const media_type           = body.media_type          as string | undefined;
  const external_message_id  = body.external_message_id as string | undefined;
  const client_id            = body.client_id           as string | undefined;
  const content              = body.content             as string | undefined;
  const sender_name          = body.sender_name         as string | undefined;
  const mime_type_hint       = body.mime_type           as string | undefined;
  const filename_hint        = body.filename            as string | undefined;
  const file_base64          = body.file_base64         as string | undefined;

  // ── Validação ────────────────────────────────────────────────────────────────
  if (!organization_id || !conversation_id || !channel_type || !media_type || !external_message_id) {
    return json({
      error:  "missing_required_fields",
      detail: "organization_id, conversation_id, channel_type, media_type e external_message_id são obrigatórios",
    }, 400);
  }

  if (!["image", "audio", "video", "document"].includes(media_type)) {
    return json({ error: "invalid_media_type", detail: "media_type deve ser image, audio, video ou document" }, 400);
  }

  if (!file_base64) {
    return json({ error: "missing_file", detail: "O campo 'file_base64' com o arquivo em base64 é obrigatório" }, 400);
  }

  // ── Decodifica base64 → ArrayBuffer ──────────────────────────────────────────
  let fileBuffer: ArrayBuffer;
  try {
    const binary = atob(file_base64);
    const uint8  = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) uint8[i] = binary.charCodeAt(i);
    fileBuffer = uint8.buffer;
  } catch {
    return json({ error: "invalid_base64", detail: "Falha ao decodificar o arquivo base64" }, 400);
  }

  if (fileBuffer.byteLength === 0) {
    return json({ error: "empty_file", detail: "O arquivo enviado está vazio" }, 400);
  }
  const ext          = mimeToExt(validMime);
  const filename     = filename_hint ?? fileEntry.name ?? `${external_message_id}.${ext}`;

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // ── Idempotência — verifica se já foi salvo ──────────────────────────────────
  const msgTable = client_id ? "client_channel_messages" : "omni_messages";
  const extIdCol = client_id ? "external_message_id"     : "external_id";

  const { data: existing } = await admin
    .from(msgTable)
    .select("id")
    .eq(extIdCol, external_message_id)
    .maybeSingle();

  if (existing?.id) {
    return json({ error: "duplicate", message_id: existing.id }, 409);
  }

  // ── Upload no Storage ─────────────────────────────────────────────────────────
  const storagePath = `${organization_id}/${conversation_id}/${external_message_id}.${ext}`;

  console.log("[save-inbound-media] uploading:", { storagePath, validMime, fileSize: fileBuffer.byteLength });

  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(storagePath, fileBuffer, {
      contentType: validMime,
      upsert:      true,
    });

  if (uploadError) {
    console.error("[save-inbound-media] Storage upload error:", uploadError.message);
    return json({ error: "storage_upload_failed", detail: uploadError.message }, 500);
  }

  // ── Signed URL com TTL de 7 anos (bucket privado) ────────────────────────────
  const { data: signedData, error: signedError } = await admin.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, SIGNED_URL_TTL);

  if (signedError || !signedData?.signedUrl) {
    await admin.storage.from(BUCKET).remove([storagePath]).catch(() => {});
    return json({ error: "signed_url_failed", detail: signedError?.message ?? "Falha ao gerar URL" }, 500);
  }

  const storageUrl = signedData.signedUrl;

  // ── Insert na tabela de mensagens ────────────────────────────────────────────
  // content = transcrição (áudio) ou descrição AI (imagem) — mesmo balão que a mídia
  let messageId: string | null = null;
  let insertError: { message: string } | null = null;

  if (client_id) {
    const { data: inserted, error } = await admin
      .from("client_channel_messages")
      .insert({
        client_id,
        organization_id,
        conversation_id,
        direction:           "inbound",
        sender_type:         "customer",
        channel_type,
        message_type:        media_type,
        content:             content   ?? null,
        media_url:           storageUrl,
        external_message_id,
        delivery_status:     "sent",
        sender_name:         sender_name ?? null,
      })
      .select("id")
      .single();

    insertError = error;
    messageId   = inserted?.id ?? null;
  } else {
    const { data: inserted, error } = await admin
      .from("omni_messages")
      .insert({
        organization_id,
        conversation_id,
        direction:       "inbound",
        sender_type:     "customer",
        channel_type,
        message_type:    media_type,
        content:         content ?? null,
        media_url:       storageUrl,
        external_id:     external_message_id,
        delivery_status: "sent",
      })
      .select("id")
      .single();

    insertError = error;
    messageId   = inserted?.id ?? null;
  }

  if (insertError) {
    await admin.storage.from(BUCKET).remove([storagePath]).catch(() => {});
    console.error("[save-inbound-media] Insert error:", insertError.message);
    return json({ error: "db_insert_failed", detail: insertError.message }, 500);
  }

  return json({
    success:      true,
    storage_url:  storageUrl,
    storage_path: storagePath,
    message_id:   messageId,
    media_type,
    ext,
    filename,
  });
});
