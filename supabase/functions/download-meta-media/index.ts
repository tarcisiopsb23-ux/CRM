/**
 * download-meta-media
 *
 * Faz o download autenticado de mídia da Meta, faz upload no Storage privado
 * e retorna os bytes para processamento (transcrição/análise) + a storage_url
 * permanente para ser salva na mensagem.
 *
 * Fluxo:
 *   1. Resolve o token via meta-credential-provider
 *   2. Baixa o arquivo da Meta (lookaside.fbsbx.com etc.) com token
 *   3. Para WhatsApp: resolve a URL a partir do media_id via Graph API
 *   4. Faz upload no Supabase Storage (bucket: "inbox-media", privado)
 *   5. Gera signed URL com TTL de 7 anos
 *   6. Retorna os bytes como binário (para transcrição/análise) +
 *      storage_url, storage_path e mime_type no header X-Media-*
 *
 * POST /functions/v1/download-meta-media
 * Headers: Authorization: Bearer <service_role_key>
 * Content-Type: application/json
 *
 * Body: {
 *   connection_id:        string  -- ID da meta_connections (para resolver token)
 *   organization_id:      string  -- UUID da organização
 *   conversation_id:      string  -- UUID da conversa (para path no Storage)
 *   external_message_id:  string  -- ID externo da mensagem (para path no Storage)
 *   media_type:           string  -- "image" | "audio" | "video" | "document"
 *   media_url?:           string  -- URL da mídia (Instagram/Facebook)
 *   media_id?:            string  -- Media ID (WhatsApp — resolve URL via Graph API)
 *   channel?:             string  -- "instagram" | "facebook" | "whatsapp" (default: instagram)
 * }
 *
 * Response (200):
 *   Body:    bytes crus do arquivo (para o n8n usar em transcrição/análise)
 *   Headers:
 *     Content-Type:      mime do arquivo
 *     Content-Disposition: attachment; filename="..."
 *     X-Storage-Url:     signed URL permanente (~7 anos) no Supabase Storage
 *     X-Storage-Path:    path no bucket
 *     X-Media-Ext:       extensão do arquivo
 *     X-Media-Size:      tamanho em bytes
 *     X-Media-Filename:  nome do arquivo
 *
 * No n8n:
 *   - Configure Response Format: File → recebe os bytes em $binary.data
 *   - A storage_url fica em $response.headers['x-storage-url']
 *     (acessível via $('Baixar Audio').first().json via um Set node, ou
 *      via o truque abaixo de incluir no body como JSON quando não há binário)
 *
 * NOTA: Para acessar os headers customizados no n8n, ative
 * "Include Response Headers" nas Options do nó HTTP Request.
 * Os headers ficam em $('Baixar Audio').first().json["x-storage-url"] etc.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GRAPH          = "https://graph.facebook.com/v19.0";
const BUCKET         = "inbox-media";
const SIGNED_URL_TTL = 220_752_000; // ~7 anos

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonError(body: unknown, status = 400): Response {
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
    "video/mp4":         "mp4",
    "video/3gpp":        "3gp",
    "video/webm":        "webm",
    "image/jpeg":        "jpg",
    "image/png":         "png",
    "image/gif":         "gif",
    "image/webp":        "webp",
    "application/pdf":   "pdf",
    "application/msword":"doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  };
  return map[mime.split(";")[0].trim()] ?? "bin";
}

const DEFAULT_MIME: Record<string, string> = {
  image:    "image/jpeg",
  audio:    "audio/mp4",   // Instagram envia áudio como video/mp4
  video:    "video/mp4",
  document: "application/pdf",
};

// ── Resolve token via meta-credential-provider ────────────────────────────────
async function resolveToken(
  connectionId: string,
  orgId: string,
  supabaseUrl: string,
  serviceKey: string
): Promise<string> {
  const internalSecret = Deno.env.get("INTERNAL_SECRET");
  if (!internalSecret) throw new Error("INTERNAL_SECRET não configurado");

  const res = await fetch(`${supabaseUrl}/functions/v1/meta-credential-provider`, {
    method: "POST",
    headers: {
      "Content-Type":      "application/json",
      "Authorization":     `Bearer ${serviceKey}`,
      "X-Internal-Secret": internalSecret,
    },
    body: JSON.stringify({ connection_id: connectionId, organization_id: orgId, action: "get_token" }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`token_resolution_failed: ${err}`);
  }

  const data = await res.json() as { access_token?: string; error?: string };
  if (!data.access_token) throw new Error(data.error ?? "access_token vazio");
  return data.access_token;
}

// ── Handler ───────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST")    return jsonError({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // ── Auth ──────────────────────────────────────────────────────────────────────
  const authHeader = req.headers.get("Authorization") ?? "";
  const userToken  = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : authHeader;
  if (!userToken) return jsonError({ error: "Não autorizado" }, 401);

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

  if (!authorized) return jsonError({ error: "Não autorizado" }, 401);

  // ── Parse body ────────────────────────────────────────────────────────────────
  let body: Record<string, string | undefined>;
  try { body = await req.json(); }
  catch { return jsonError({ error: "Body inválido" }, 400); }

  const {
    connection_id,
    organization_id,
    conversation_id,
    external_message_id,
    media_type = "audio",
    media_url,
    media_id,
    channel = "instagram",
  } = body;

  if (!connection_id || !organization_id || !conversation_id || !external_message_id) {
    return jsonError({
      error:  "missing_fields",
      detail: "connection_id, organization_id, conversation_id e external_message_id são obrigatórios",
    }, 400);
  }

  if (!media_url && !media_id) {
    return jsonError({ error: "missing_fields", detail: "Informe media_url ou media_id" }, 400);
  }

  // ── Resolve token ─────────────────────────────────────────────────────────────
  let accessToken: string;
  try {
    accessToken = await resolveToken(connection_id, organization_id, supabaseUrl, serviceKey);
  } catch (e: unknown) {
    return jsonError({ error: "token_resolution_failed", detail: (e as Error).message }, 400);
  }

  // ── WhatsApp: resolve URL a partir do media_id ────────────────────────────────
  let downloadUrl = media_url ?? "";

  if (channel === "whatsapp" && media_id && !media_url) {
    try {
      const mediaInfoRes = await fetch(`${GRAPH}/${media_id}?access_token=${accessToken}`);
      if (!mediaInfoRes.ok) {
        return jsonError({ error: "whatsapp_media_url_failed", detail: await mediaInfoRes.text() }, 400);
      }
      const mediaInfo = await mediaInfoRes.json() as { url?: string };
      if (!mediaInfo.url) return jsonError({ error: "whatsapp_media_url_missing" }, 400);
      downloadUrl = mediaInfo.url;
    } catch (e: unknown) {
      return jsonError({ error: "whatsapp_media_resolve_error", detail: (e as Error).message }, 400);
    }
  }

  // ── Download autenticado ──────────────────────────────────────────────────────
  let fileBuffer: ArrayBuffer;
  let mimeType = DEFAULT_MIME[media_type] ?? "application/octet-stream";

  try {
    const mediaRes = await fetch(downloadUrl, {
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "User-Agent":    "C8Control/1.0",
      },
    });

    if (!mediaRes.ok) {
      return jsonError({
        error:  "download_failed",
        detail: `HTTP ${mediaRes.status}: ${(await mediaRes.text()).substring(0, 200)}`,
      }, 400);
    }

    const ct = mediaRes.headers.get("content-type");
    if (ct && ct.includes("/")) mimeType = ct.split(";")[0].trim();
    fileBuffer = await mediaRes.arrayBuffer();
  } catch (e: unknown) {
    return jsonError({ error: "download_error", detail: (e as Error).message }, 400);
  }

  const ext      = mimeToExt(mimeType);
  const filename = `${external_message_id}.${ext}`;

  // ── Upload no Storage ─────────────────────────────────────────────────────────
  const admin       = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const storagePath = `${organization_id}/${conversation_id}/${filename}`;

  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(storagePath, fileBuffer, { contentType: mimeType, upsert: true });

  if (uploadError) {
    console.error("[download-meta-media] Storage upload error:", uploadError.message, "mime:", mimeType);
    return jsonError({ error: "storage_upload_failed", detail: uploadError.message }, 500);
  }

  // ── Signed URL (~7 anos) ──────────────────────────────────────────────────────
  const { data: signedData, error: signedError } = await admin.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, SIGNED_URL_TTL);

  if (signedError || !signedData?.signedUrl) {
    await admin.storage.from(BUCKET).remove([storagePath]).catch(() => {});
    return jsonError({ error: "signed_url_failed", detail: signedError?.message }, 500);
  }

  const storageUrl = signedData.signedUrl;

  // ── Retorna bytes para transcrição/análise + metadados nos headers ────────────
  return new Response(fileBuffer, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type":        mimeType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      // Metadados do Storage nos headers — acessíveis no n8n via "Include Response Headers"
      "X-Storage-Url":       storageUrl,
      "X-Storage-Path":      storagePath,
      "X-Media-Ext":         ext,
      "X-Media-Size":        String(fileBuffer.byteLength),
      "X-Media-Filename":    filename,
      "X-Media-Type":        media_type,
      "X-Mime-Type":         mimeType,
    },
  });
});
