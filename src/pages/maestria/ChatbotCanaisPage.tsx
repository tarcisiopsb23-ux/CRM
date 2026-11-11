/**
 * ChatbotCanaisPage
 *
 * Gerencia contas Meta da agência (client_id IS NULL) via conexão manual.
 * Sem OAuth — apenas criação manual de conexões.
 */

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "@/hooks/useOrganization";
import { useMetaConnections, type MetaProvider, type MetaConnectionSafe } from "@/hooks/useMetaConnections";
import { supabase } from "@/lib/supabase";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Plus, Settings, Trash2, Wifi } from "lucide-react";
import type { ConnectionMethod } from "@/hooks/useMetaConnections";

// ── Helpers ────────────────────────────────────────────────────────────────────

const PROVIDER_LABELS: Record<MetaProvider, string> = {
  whatsapp:   "WhatsApp",
  instagram:  "Instagram",
  facebook:   "Facebook",
  meta_multi: "Meta Multi",
};

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  active:                   "default",
  inactive:                 "secondary",
  expired:                  "destructive",
  error:                    "destructive",
  revoked:                  "destructive",
  needs_reauthentication:   "destructive",
};

// ── Form state ─────────────────────────────────────────────────────────────────

interface FormState {
  provider: MetaProvider;
  display_name: string;
  use_agency_token: boolean;
  access_token: string;
  // WhatsApp
  waba_id: string;
  whatsapp_phone_number_id: string;
  whatsapp_display_phone_number: string;
  // Instagram
  instagram_account_id: string;
  instagram_username: string;
  // Facebook
  facebook_page_id: string;
  facebook_page_name: string;
}

const EMPTY_FORM: FormState = {
  provider:                      "whatsapp",
  display_name:                  "",
  use_agency_token:              true,
  access_token:                  "",
  waba_id:                       "",
  whatsapp_phone_number_id:      "",
  whatsapp_display_phone_number: "",
  instagram_account_id:          "",
  instagram_username:            "",
  facebook_page_id:              "",
  facebook_page_name:            "",
};

// ── Componente ─────────────────────────────────────────────────────────────────

export function ChatbotCanaisPage() {
  const navigate = useNavigate();
  const organizationId = useOrganization();
  const { create, disconnect } = useMetaConnections();

  // Busca diretamente conexões da agência (client_id IS NULL) no nível da query
  const { data: agencyConnections = [], isLoading, refetch } = useQuery<MetaConnectionSafe[]>({
    queryKey: ["meta_connections_agency", organizationId],
    queryFn: async () => {
      if (!organizationId) return [];
      const { data, error } = await supabase
        .from("meta_connections_safe")
        .select("*")
        .eq("organization_id", organizationId)
        .is("client_id", null)
        .not("status", "in", '("disconnected","revoked")')
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as MetaConnectionSafe[];
    },
    enabled: !!organizationId,
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const handleCreate = async () => {
    if (!form.display_name.trim()) {
      toast.error("Informe um nome para a conexão.");
      return;
    }
    if (!form.use_agency_token && !form.access_token.trim()) {
      toast.error("Informe o Access Token ou marque 'Usar token da agência'.");
      return;
    }

    setSaving(true);
    try {
      const connectionMethod: ConnectionMethod = "manual";

      await create.mutateAsync({
        provider:           form.provider,
        connection_method:  connectionMethod,
        display_name:       form.display_name.trim() || undefined,
        use_agency_token:   form.use_agency_token,
        access_token:       form.use_agency_token ? undefined : form.access_token.trim() || undefined,
        // campos por provider
        ...(form.provider === "whatsapp" && {
          waba_id:                       form.waba_id.trim() || undefined,
          whatsapp_phone_number_id:      form.whatsapp_phone_number_id.trim() || undefined,
          whatsapp_display_phone_number: form.whatsapp_display_phone_number.trim() || undefined,
        }),
        ...(form.provider === "instagram" && {
          instagram_account_id: form.instagram_account_id.trim() || undefined,
          instagram_username:   form.instagram_username.trim() || undefined,
        }),
        ...(form.provider === "facebook" && {
          facebook_page_id:   form.facebook_page_id.trim() || undefined,
          facebook_page_name: form.facebook_page_name.trim() || undefined,
        }),
      });

      toast.success("Conexão criada com sucesso!");
      await refetch();
      setDialogOpen(false);
      setForm(EMPTY_FORM);
    } catch (err: unknown) {
      toast.error(`Erro: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (connectionId: string) => {
    if (!window.confirm("Remover esta conexão?")) return;
    try {
      await disconnect.mutateAsync({ connection_id: connectionId, mode: "deactivate" });
      await refetch();
      toast.success("Conexão removida.");
    } catch (err: unknown) {
      toast.error(`Erro: ${(err as Error).message}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Wifi className="h-5 w-5 text-primary" />
            Canais
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Gerencie as contas Meta (WhatsApp, Instagram, Facebook) da agência.
          </p>
        </div>
        <Button onClick={() => { setForm(EMPTY_FORM); setDialogOpen(true); }} size="sm">
          <Plus className="h-4 w-4 mr-1.5" />
          Adicionar conta
        </Button>
      </div>

      {/* Lista de conexões */}
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : agencyConnections.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Wifi className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">
              Nenhuma conta Meta configurada para a agência.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => { setForm(EMPTY_FORM); setDialogOpen(true); }}
            >
              <Plus className="h-4 w-4 mr-1.5" /> Adicionar primeira conta
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {agencyConnections.map(conn => (
            <Card key={conn.id} className="relative">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-sm font-semibold truncate">
                    {conn.display_name ?? conn.id.slice(0, 8)}
                  </CardTitle>
                  <Badge
                    variant={STATUS_VARIANT[conn.status] ?? "outline"}
                    className="shrink-0 text-[10px]"
                  >
                    {conn.status}
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  {PROVIDER_LABELS[conn.provider] ?? conn.provider}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs text-muted-foreground">
                {conn.waba_id && <p>WABA: {conn.waba_id}</p>}
                {conn.whatsapp_phone_number_id && (
                  <p>Phone ID: {conn.whatsapp_phone_number_id}</p>
                )}
                {conn.whatsapp_display_phone_number && (
                  <p>{conn.whatsapp_display_phone_number}</p>
                )}
                {conn.instagram_account_id && <p>IG ID: {conn.instagram_account_id}</p>}
                {conn.instagram_username && <p>@{conn.instagram_username}</p>}
                {conn.facebook_page_id && <p>Page ID: {conn.facebook_page_id}</p>}
                {conn.facebook_page_name && <p>{conn.facebook_page_name}</p>}

                <div className="flex gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 text-xs"
                    onClick={() => navigate(`/chatbot/bot?conn=${conn.id}`)}
                  >
                    <Settings className="h-3.5 w-3.5 mr-1" />
                    Configurar Bot
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10"
                    onClick={() => handleRemove(conn.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Dialog — Criar conexão manual */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Adicionar conta Meta</DialogTitle>
            <DialogDescription>
              Configure uma conta manualmente sem OAuth.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Provider */}
            <div className="space-y-1.5">
              <Label>Canal</Label>
              <Select
                value={form.provider}
                onValueChange={v => setField("provider", v as MetaProvider)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="instagram">Instagram</SelectItem>
                  <SelectItem value="facebook">Facebook</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Nome */}
            <div className="space-y-1.5">
              <Label>Nome da conexão</Label>
              <Input
                value={form.display_name}
                onChange={e => setField("display_name", e.target.value)}
                placeholder="ex: WhatsApp Agência Principal"
              />
            </div>

            {/* Campos condicionais por provider */}
            {form.provider === "whatsapp" && (
              <>
                <div className="space-y-1.5">
                  <Label>WABA ID</Label>
                  <Input
                    value={form.waba_id}
                    onChange={e => setField("waba_id", e.target.value)}
                    placeholder="ID da conta WhatsApp Business"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone Number ID</Label>
                  <Input
                    value={form.whatsapp_phone_number_id}
                    onChange={e => setField("whatsapp_phone_number_id", e.target.value)}
                    placeholder="ID do número no WABA"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Número de exibição</Label>
                  <Input
                    value={form.whatsapp_display_phone_number}
                    onChange={e => setField("whatsapp_display_phone_number", e.target.value)}
                    placeholder="+55 11 99999-9999"
                  />
                </div>
              </>
            )}

            {form.provider === "instagram" && (
              <>
                <div className="space-y-1.5">
                  <Label>Instagram Account ID</Label>
                  <Input
                    value={form.instagram_account_id}
                    onChange={e => setField("instagram_account_id", e.target.value)}
                    placeholder="ID da conta Instagram Business"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Username</Label>
                  <Input
                    value={form.instagram_username}
                    onChange={e => setField("instagram_username", e.target.value)}
                    placeholder="@usuario"
                  />
                </div>
              </>
            )}

            {form.provider === "facebook" && (
              <>
                <div className="space-y-1.5">
                  <Label>Page ID</Label>
                  <Input
                    value={form.facebook_page_id}
                    onChange={e => setField("facebook_page_id", e.target.value)}
                    placeholder="ID da Página do Facebook"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Nome da página</Label>
                  <Input
                    value={form.facebook_page_name}
                    onChange={e => setField("facebook_page_name", e.target.value)}
                    placeholder="Nome da página"
                  />
                </div>
              </>
            )}

            {/* Token da agência */}
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <Label htmlFor="use-agency-token" className="cursor-pointer">
                  Usar token da agência
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Usa o token global configurado em Configurações → Integrações.
                </p>
              </div>
              <Switch
                id="use-agency-token"
                checked={form.use_agency_token}
                onCheckedChange={v => setField("use_agency_token", v)}
              />
            </div>

            {/* Access Token (só se não usar token da agência) */}
            {!form.use_agency_token && (
              <div className="space-y-1.5">
                <Label>Access Token</Label>
                <Input
                  type="password"
                  value={form.access_token}
                  onChange={e => setField("access_token", e.target.value)}
                  placeholder="Token de acesso Meta"
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={saving}>
              {saving ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
