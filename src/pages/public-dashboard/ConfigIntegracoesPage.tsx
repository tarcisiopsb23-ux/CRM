/**
 * ConfigIntegracoesPage — Integrações do dashboard público do cliente
 *
 * Seções:
 *   - Conexões Meta: pixel_id, capi_token_set, botão Configurar CAPI
 *   - Google Calendar: conectar/desconectar conta Google via OAuth2
 *   - UTM Builder: gerar links rastreáveis
 */

import { useState, useEffect } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Link2, Copy, ExternalLink, Calendar, CheckCircle2, Loader2,
<<<<<<< HEAD
  Unlink, AlertCircle, MessageCircle, Instagram, Facebook,
=======
  Unlink, AlertCircle, ShieldCheck, ShieldOff, KeyRound,
>>>>>>> maestria/main
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useClientAuth } from "@/hooks/useClientAuth";
import { useDynamicClient } from "@/hooks/useDynamicClient";
import { supabase } from "@/lib/supabase";
import { useGoogleCalendar } from "@/hooks/useGoogleCalendar";
<<<<<<< HEAD
import { OAuthIntegrations } from "@/components/integrations/OAuthIntegrations";

=======
import { useMetaConnections, type MetaConnectionSafe } from "@/hooks/useMetaConnections";
import { supabase } from "@/lib/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";
>>>>>>> maestria/main
import { PageHeader } from "./components/PageHeader";
import { CredentialsErrorState } from "./components/CredentialsErrorState";

// ── Helpers ───────────────────────────────────────────────────────────────────

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;

/**
 * Chama uma Edge Function acessível ao frontend via JWT do usuário.
 * meta-capi-update é a única edge function CAPI chamada aqui.
 */
async function callEdgeFunction<T>(
  fnName: string,
  body: Record<string, unknown>
): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error("Não autenticado");

  const res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
      "apikey": import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    },
    body: JSON.stringify(body),
  });

  const responseJson = await res.json() as Record<string, unknown>;
  if (!res.ok) {
    const msg = (responseJson.message ?? responseJson.error ?? "Erro desconhecido") as string;
    throw new Error(msg);
  }
  return responseJson as T;
}

/**
 * Atualiza apenas o pixel_id de uma conexão Meta via RPC autenticado.
 * upsert_meta_connection_capi é SECURITY DEFINER com GRANT EXECUTE TO authenticated.
 * Passar p_capi_token_enc: null preserva o token CAPI existente.
 */
async function updatePixelId(
  dc: SupabaseClient,
  connectionId: string,
  pixelId: string | null
): Promise<void> {
  const { error } = await dc.rpc("upsert_meta_connection_capi", {
    p_connection_id:   connectionId,
    p_pixel_id:        pixelId,
    p_capi_token_enc:  null,
  });
  if (error) throw new Error(error.message);
}

// ── Meta Connection Row ───────────────────────────────────────────────────────

function MetaConnectionRow({
  connection,
  organizationId,
  dc,
  onRefresh,
}: {
  connection: MetaConnectionSafe;
  organizationId: string;
  dc: SupabaseClient;
  onRefresh: () => void;
}) {
  const [pixelId, setPixelId]       = useState(connection.pixel_id ?? "");
  const [savingPixel, setSavingPixel] = useState(false);
  const [capiModalOpen, setCapiModalOpen] = useState(false);
  const [capiToken, setCapiToken]     = useState("");
  const [savingCapi, setSavingCapi]   = useState(false);

  const handleSavePixelId = async () => {
    setSavingPixel(true);
    try {
      // Chama RPC diretamente via useDynamicClient — GRANT EXECUTE TO authenticated.
      // p_capi_token_enc: null preserva o token CAPI existente.
      await updatePixelId(dc, connection.id, pixelId.trim() || null);
      toast.success("Pixel ID salvo.");
      onRefresh();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erro ao salvar Pixel ID.");
    } finally {
      setSavingPixel(false);
    }
  };

  const handleSaveCapi = async () => {
    if (!capiToken.trim()) {
      toast.error("Informe o token CAPI.");
      return;
    }
    if (!(pixelId.trim())) {
      toast.error("Informe o Pixel ID antes de configurar o token CAPI.");
      return;
    }
    setSavingCapi(true);
    try {
      // meta-capi-update é frontend-acessível via JWT e faz proxy para
      // meta-credential-provider com X-Internal-Secret (criptografia AES-GCM).
      await callEdgeFunction("meta-capi-update", {
        connection_id: connection.id,
        organization_id: organizationId,
        action: "store_capi_token",
        pixel_id: pixelId.trim(),
        capi_token: capiToken,
      });
      toast.success("Token CAPI salvo com segurança.");
      setCapiModalOpen(false);
      setCapiToken("");
      onRefresh();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erro ao salvar token CAPI.");
    } finally {
      setSavingCapi(false);
    }
  };

  const displayName = connection.display_name ?? connection.provider;

  return (
    <div className="rounded-lg border border-border/60 bg-muted/10 p-4 space-y-4">
      {/* Nome da conexão */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-foreground">{displayName}</p>
        <Badge variant="outline" className="text-[10px]">
          {connection.status}
        </Badge>
      </div>

      {/* Pixel ID */}
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Pixel ID</Label>
        <div className="flex gap-2">
          <Input
            value={pixelId}
            onChange={e => setPixelId(e.target.value)}
            placeholder="Ex: 1234567890"
            className="text-sm"
          />
          <Button
            size="sm"
            variant="outline"
            onClick={handleSavePixelId}
            disabled={savingPixel}
            className="shrink-0"
          >
            {savingPixel ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar"}
          </Button>
        </div>
      </div>

      {/* CAPI status + botão */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          {connection.capi_token_set ? (
            <Badge className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 gap-1.5">
              <ShieldCheck className="h-3 w-3" /> CAPI Configurado
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground gap-1.5">
              <ShieldOff className="h-3 w-3" /> CAPI não configurado
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 text-xs"
          onClick={() => { setCapiToken(""); setCapiModalOpen(true); }}
        >
          <KeyRound className="h-3.5 w-3.5" />
          {connection.capi_token_set ? "Atualizar CAPI" : "Configurar CAPI"}
        </Button>
      </div>

      {/* Modal CAPI */}
      <Dialog open={capiModalOpen} onOpenChange={v => { if (!v) { setCapiModalOpen(false); setCapiToken(""); } }}>
        <DialogContent className="border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-muted-foreground" /> Configurar Token CAPI
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Informe o token de acesso para a Meta Conversions API (CAPI).
              O token será armazenado de forma criptografada e nunca exibido novamente.
            </p>
            <div className="space-y-1.5">
              <Label>Token CAPI</Label>
              <Input
                type="password"
                value={capiToken}
                onChange={e => setCapiToken(e.target.value)}
                placeholder="Cole o token aqui"
                autoComplete="off"
              />
            </div>
            <p className="text-xs text-amber-400 flex items-start gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              O token nunca será exibido após salvo. Para alterá-lo, basta informar um novo valor.
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setCapiModalOpen(false); setCapiToken(""); }}>
              Cancelar
            </Button>
            <Button
              onClick={handleSaveCapi}
              disabled={savingCapi || !capiToken.trim()}
              className="bg-gradient-ember text-primary-foreground shadow-glow"
            >
              {savingCapi && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Salvar Token
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Página principal ──────────────────────────────────────────────────────────

export function ConfigIntegracoesPage() {
  const dc = useDynamicClient();
  const { auth, slug } = useClientAuth();
  const agendaEnabled = auth?.modules_config?.agenda_enabled === true;
  const crmEnabled    = auth?.modules_config?.crm_enabled    === true;
  const clientId      = auth?.user?.client_id ?? null;

  // ── Meta Connections ─────────────────────────────────────────────────────────
  const { connections: metaConnections, isLoading: metaLoading, refetch: metaRefetch } =
    useMetaConnections(undefined, clientId);

  // ── Google Calendar OAuth2 ───────────────────────────────────────────────────
  const {
    status: gcStatus,
    isLoading: gcLoading,
    oauthPending,
    connect,
    disconnect,
  } = useGoogleCalendar();

  // ── UTM Builder ─────────────────────────────────────────────────────────────
  const [utmBase, setUtmBase]         = useState("");
  const [utmSource, setUtmSource]     = useState("");
  const [utmMedium, setUtmMedium]     = useState("");
  const [utmCampaign, setUtmCampaign] = useState("");
  const [utmContent, setUtmContent]   = useState("");
  const [utmCopied, setUtmCopied]     = useState(false);

  // ── Meta connections ────────────────────────────────────────────────────────
  const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
  const ANON_KEY     = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

  interface MetaConn {
    id: string;
    provider: string;
    status: string;
    whatsapp_display_phone_number: string | null;
    whatsapp_phone_number_id: string | null;
    instagram_username: string | null;
    instagram_account_id: string | null;
    facebook_page_name: string | null;
    facebook_page_id: string | null;
    waba_id: string | null;
  }

  const [metaConns,   setMetaConns]   = useState<MetaConn[]>([]);
  const [metaLoading, setMetaLoading] = useState(true);

  useEffect(() => {
    if (!auth?.organization_id) { setMetaLoading(false); return; }
    (async () => {
      try {
        // Usa o token da sessão do cliente (sessionStorage), não do supabase.auth
        const raw = sessionStorage.getItem(`client_auth_v2_${slug}`);
        const clientSession = raw ? JSON.parse(raw) : null;
        const token = clientSession?.session?.access_token ?? ANON_KEY;
        const res = await fetch(`${SUPABASE_URL}/functions/v1/get-meta-connections`, {
          method:  "POST",
          headers: {
            "Content-Type":  "application/json",
            "Authorization": `Bearer ${token}`,
            "apikey":        ANON_KEY,
          },
          body: JSON.stringify({
            organization_id: auth.organization_id,
            client_id:       auth.id,
          }),
        });
        const json = await res.json() as { connections?: MetaConn[]; error?: string };
        setMetaConns(json.connections ?? []);
      } catch (e) {
        console.error("[ConfigIntegracoesPage] meta load:", e);
      } finally {
        setMetaLoading(false);
      }
    })();
  }, [auth?.organization_id, auth?.id]);

  const waConn = metaConns.find(c =>
    c.status === "active" &&
    (c.whatsapp_phone_number_id || c.waba_id ||
     c.provider === "whatsapp" || c.provider === "meta_multi")
  ) ?? null;

  const igConn = metaConns.find(c =>
    c.status === "active" &&
    (c.instagram_account_id ||
     c.provider === "instagram" || c.provider === "meta_multi")
  ) ?? null;

  const fbConn = metaConns.find(c =>
    c.status === "active" &&
    (c.facebook_page_id ||
     c.provider === "facebook" || c.provider === "meta_multi")
  ) ?? null;

  if (!dc) return <CredentialsErrorState />;

<<<<<<< HEAD
=======
  const organizationId = auth?.organization_id ?? "";
>>>>>>> maestria/main

  const utmUrl = (() => {
    if (!utmBase.trim()) return "";
    try {
      const base = utmBase.trim().startsWith("http")
        ? utmBase.trim()
        : `https://${utmBase.trim()}`;
      const url = new URL(base);
      if (utmSource)   url.searchParams.set("utm_source",   utmSource);
      if (utmMedium)   url.searchParams.set("utm_medium",   utmMedium);
      if (utmCampaign) url.searchParams.set("utm_campaign", utmCampaign);
      if (utmContent)  url.searchParams.set("utm_content",  utmContent);
      return url.toString();
    } catch { return ""; }
  })();

  const copyUtm = () => {
    if (!utmUrl) return;
    navigator.clipboard.writeText(utmUrl);
    setUtmCopied(true);
    toast.success("Link UTM copiado!");
    setTimeout(() => setUtmCopied(false), 2000);
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <PageHeader
        title="Integrações"
        description="Autorize o acesso às suas ferramentas externas."
      />

      {/* ── Conexões Meta ── */}
      {crmEnabled && (
        <Card className="card-surface">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              {/* Ícone Meta */}
              <svg className="h-4 w-4 text-[#1877F2]" viewBox="0 0 24 24" fill="currentColor">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
              </svg>
              Conexões Meta
            </CardTitle>
            <CardDescription>
              Configure o Pixel ID e o token CAPI (Conversions API) para cada conexão Meta ativa.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {metaLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Carregando conexões...
              </div>
            ) : metaConnections.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma conexão Meta configurada. Configure as conexões Meta em{" "}
                <span className="text-foreground font-medium">Configurações → Integrações</span>.
              </p>
            ) : (
              metaConnections.map(conn => (
                <MetaConnectionRow
                  key={conn.id}
                  connection={conn}
                  organizationId={organizationId}
                  dc={dc}
                  onRefresh={metaRefetch}
                />
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Google Calendar ── */}
      {agendaEnabled && (
        <Card className="card-surface">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Calendar className="h-4 w-4 text-primary" />
              Google Calendar
            </CardTitle>
            <CardDescription>
              Autorize o acesso à sua conta Google para sincronizar agendamentos
              automaticamente com o Google Calendar.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {gcLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Verificando conexão...
              </div>
            ) : gcStatus.connected ? (
              /* ── Conectado ── */
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold text-foreground">
                      Conta Google autorizada
                    </p>
                    {gcStatus.calendar_name && (
                      <p className="text-xs text-muted-foreground truncate">
                        Calendário: <strong className="text-foreground">
                          {gcStatus.calendar_name}
                        </strong>
                      </p>
                    )}
                    {gcStatus.connected_at && (
                      <p className="text-xs text-muted-foreground">
                        Autorizado em{" "}
                        {format(parseISO(gcStatus.connected_at), "dd/MM/yyyy 'às' HH:mm", {
                          locale: ptBR,
                        })}
                      </p>
                    )}
                  </div>
                  <Badge
                    variant="outline"
                    className="text-emerald-400 border-emerald-500/30 text-[10px] shrink-0"
                  >
                    Ativo
                  </Badge>
                </div>

                {/* Aviso de expiração do watch channel */}
                {gcStatus.watch_expiry && (() => {
                  const expiresAt  = new Date(gcStatus.watch_expiry);
                  const hoursLeft  = (expiresAt.getTime() - Date.now()) / (1000 * 60 * 60);
                  if (hoursLeft > 24) return null;
                  return (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3">
                      <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
                      <p className="text-xs text-amber-400">
                        A sincronização automática expira em breve. A renovação é feita
                        automaticamente pela agência — nenhuma ação necessária.
                      </p>
                    </div>
                  );
                })()}

                <Button
                  variant="outline"
                  size="sm"
                  className="border-destructive/30 text-destructive hover:bg-destructive/10 gap-2"
                  disabled={disconnect.isPending}
                  onClick={async () => {
                    try {
                      await disconnect.mutateAsync();
                      toast.success("Google Calendar desconectado.");
                    } catch {
                      toast.error("Erro ao desconectar. Tente novamente.");
                    }
                  }}
                >
                  {disconnect.isPending
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : <Unlink className="h-4 w-4" />
                  }
                  Revogar autorização
                </Button>
              </div>
            ) : (
              /* ── Não conectado ── */
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Nenhuma conta Google autorizada. Clique em conectar e faça login
                  com a conta Google do calendário que deseja sincronizar.
                </p>

                <Button
                  onClick={connect}
                  disabled={oauthPending}
                  className="bg-white text-gray-800 hover:bg-gray-50 border border-gray-300 gap-2.5 font-medium"
                >
                  {oauthPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Aguardando autorização...
                    </>
                  ) : (
                    <>
                      {/* Ícone Google */}
                      <svg className="h-4 w-4" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                      </svg>
                      Conectar com Google
                    </>
                  )}
                </Button>

                <p className="text-xs text-muted-foreground">
                  Uma janela de autorização será aberta. Permita popups para este site
                  se necessário. A sincronização é gerenciada pela agência — você só
                  precisa autorizar o acesso uma vez.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Canais Meta ── */}
      <Card className="card-surface">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Instagram className="h-4 w-4 text-primary" />
            Canais Meta
          </CardTitle>
          <CardDescription>
            Status das conexões Meta para WhatsApp, Instagram e Facebook.
            A agência configura as conexões no painel administrativo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {metaLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Verificando conexões...
            </div>
          ) : (
            <div className="space-y-3">
              {/* WhatsApp Business */}
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-4 py-3">
                <div className="flex items-center gap-3">
                  <MessageCircle className="h-5 w-5 text-emerald-500" />
                  <div>
                    <p className="text-sm font-medium">WhatsApp Business</p>
                    {waConn?.whatsapp_display_phone_number && (
                      <p className="text-xs text-muted-foreground">{waConn.whatsapp_display_phone_number}</p>
                    )}
                  </div>
                </div>
                {waConn ? (
                  <Badge variant="outline" className="text-xs text-emerald-400 border-emerald-500/30">
                    <CheckCircle2 className="h-3 w-3 mr-1" /> Conectado
                  </Badge>
                ) : (
                  <span className="text-xs text-muted-foreground">A agência configura a conexão no painel administrativo</span>
                )}
              </div>

              {/* Instagram */}
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Instagram className="h-5 w-5 text-pink-500" />
                  <div>
                    <p className="text-sm font-medium">Instagram</p>
                    {igConn?.instagram_username && (
                      <p className="text-xs text-muted-foreground">@{igConn.instagram_username}</p>
                    )}
                  </div>
                </div>
                {igConn ? (
                  <Badge variant="outline" className="text-xs text-emerald-400 border-emerald-500/30">
                    <CheckCircle2 className="h-3 w-3 mr-1" /> Conectado
                  </Badge>
                ) : (
                  <span className="text-xs text-muted-foreground">A agência configura a conexão no painel administrativo</span>
                )}
              </div>

              {/* Facebook Page */}
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Facebook className="h-5 w-5 text-blue-500" />
                  <div>
                    <p className="text-sm font-medium">Facebook Page</p>
                    {fbConn?.facebook_page_name && (
                      <p className="text-xs text-muted-foreground">{fbConn.facebook_page_name}</p>
                    )}
                  </div>
                </div>
                {fbConn ? (
                  <Badge variant="outline" className="text-xs text-emerald-400 border-emerald-500/30">
                    <CheckCircle2 className="h-3 w-3 mr-1" /> Conectado
                  </Badge>
                ) : (
                  <span className="text-xs text-muted-foreground">A agência configura a conexão no painel administrativo</span>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Automações e Métricas de Campanhas ── */}
      <Card className="card-surface">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Link2 className="h-4 w-4 text-primary" />
            Automações e Métricas de Campanhas
          </CardTitle>
          <CardDescription>
            Conecte suas contas de anúncios para importar métricas de campanhas
            automaticamente na aba Performance.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <OAuthIntegrations
            clientId={auth?.id ?? null}
            slug={dc.slug}
          />
        </CardContent>
      </Card>

      {/* ── UTM Builder ── */}
      <Card className="card-surface">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Link2 className="h-4 w-4 text-primary" /> UTM Builder
          </CardTitle>
          <CardDescription>
            Gere links com parâmetros UTM para rastrear origens de tráfego.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label>URL Base <span className="text-destructive">*</span></Label>
            <Input
              value={utmBase}
              onChange={e => setUtmBase(e.target.value)}
              placeholder="https://seusite.com/pagina"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: "Source (utm_source)",     value: utmSource,   set: setUtmSource,   placeholder: "google, instagram, email" },
              { label: "Medium (utm_medium)",     value: utmMedium,   set: setUtmMedium,   placeholder: "cpc, organic, email" },
              { label: "Campaign (utm_campaign)", value: utmCampaign, set: setUtmCampaign, placeholder: "nome-da-campanha" },
              { label: "Content (utm_content)",   value: utmContent,  set: setUtmContent,  placeholder: "banner-topo" },
            ].map(({ label, value, set, placeholder }) => (
              <div key={label} className="grid gap-2">
                <Label className="text-xs">{label}</Label>
                <Input
                  value={value}
                  onChange={e => set(e.target.value)}
                  placeholder={placeholder}
                  className="text-sm"
                />
              </div>
            ))}
          </div>
          {utmUrl && (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Link gerado</Label>
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-3 py-2 min-w-0 overflow-hidden">
                <span className="text-xs font-mono flex-1 break-all text-foreground">
                  {utmUrl}
                </span>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm" variant="outline"
                  onClick={copyUtm}
                  className="border-border gap-2"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {utmCopied ? "Copiado!" : "Copiar"}
                </Button>
                <Button
                  size="sm" variant="outline"
                  onClick={() => window.open(utmUrl, "_blank", "noopener")}
                  className="border-border gap-2"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Testar
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
