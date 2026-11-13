import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import {
  Loader2, Trash2, RefreshCcw, AlertCircle, CheckCircle2,
  Clock, Search, Download, ChevronDown, ChevronUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { AdIntegrationDialog } from "@/components/integrations/AdIntegrationDialog";
import { useClientIntegrations, useAllClientIntegrations } from "@/hooks/useHubPerformance";
import { useMetaConnections } from "@/hooks/useMetaConnections";
import { useN8nConfig } from "@/hooks/useN8nConfig";
import { callAdsWebhook } from "@/lib/adsWebhook";
import { supabase } from "@/lib/supabase";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

// ── Helpers ───────────────────────────────────────────────────────────────────

const SUPABASE_URL       = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY  = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

async function callTriggerSync(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token ?? SUPABASE_ANON_KEY;
  const res = await fetch(`${SUPABASE_URL}/functions/v1/trigger-ads-sync`, {
    method: "POST",
    headers: {
      "Content-Type":  "application/json",
      "Authorization": `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json() as Record<string, unknown>;
  if (!res.ok) throw new Error((data.error as string) ?? "Erro ao sincronizar");
  return data;
}

// Listagem de campanhas permanece na Edge Function trigger-ads-sync (action: "list_campaigns")
// — usada apenas para popular o dialog de backfill. O sync/backfill em si vai ao webhook n8n.
async function listCampaigns(
  organizationId: string,
): Promise<Array<{ id: string; name: string; status: string; created_time: string }>> {
  const data = await callTriggerSync({ organization_id: organizationId, action: "list_campaigns" });
  const results = (data.results ?? []) as Array<{ campaigns?: unknown[] }>;
  // Não filtra por client_id — conexões no nível da organização (client_id = null) também aparecem
  return results.flatMap(r =>
    (r.campaigns ?? []) as Array<{ id: string; name: string; status: string; created_time: string }>
  );
}

/** Normaliza o platform da integração ("meta_ads"/"google_ads") para o valor esperado pelo webhook ("meta"/"google"). */
function normalizePlatform(p?: string): "meta" | "google" {
  if (p === "google" || p === "google_ads") return "google";
  return "meta";
}

// ── SyncStatusBadge ───────────────────────────────────────────────────────────

function SyncStatusBadge({ status, lastSyncAt, records, error }: {
  status?: string | null;
  lastSyncAt?: string | null;
  records?: number | null;
  error?: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!status || status === "pending")
    return <Badge className="bg-slate-100 text-slate-500 text-xs">Nunca sincronizado</Badge>;
  if (status === "syncing")
    return <Badge className="bg-blue-100 text-blue-700 text-xs flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />Sincronizando...</Badge>;
  if (status === "error")
    return (
      <div className="flex flex-col gap-0.5">
        <Badge className="bg-red-100 text-red-700 text-xs flex items-center gap-1 w-fit">
          <AlertCircle className="h-3 w-3" />Erro na sync
        </Badge>
        {error && (
          <p
            onClick={() => setExpanded(v => !v)}
            className={`text-[10px] text-red-500 cursor-pointer max-w-[260px] ${expanded ? "whitespace-normal break-words" : "truncate"}`}
          >{error}</p>
        )}
      </div>
    );
  if ((status === "success" || status === "no_data") && lastSyncAt)
    return (
      <div className="flex flex-col gap-0.5">
        <Badge className={`text-xs flex items-center gap-1 w-fit ${status === "success" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
          {status === "success" ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
          {formatDistanceToNow(new Date(lastSyncAt), { addSuffix: true, locale: ptBR })}
        </Badge>
        {records != null && records > 0 && <span className="text-[10px] text-muted-foreground">{records} registros</span>}
        {status === "no_data" && <span className="text-[10px] text-muted-foreground">Sem dados no período</span>}
      </div>
    );
  return null;
}

// ── BackfillDialog ────────────────────────────────────────────────────────────

function BackfillDialog({
  open, onOpenChange, organizationId, clientId, integrationId, accountId, platform, adsWebhookUrl,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  organizationId: string;
  clientId: string;
  integrationId: string;
  accountId: string;
  platform: "meta" | "google";
  adsWebhookUrl?: string;
}) {
  const [campaigns, setCampaigns]   = useState<Array<{ id: string; name: string; status: string; created_time: string }>>([]);
  const [selected, setSelected]     = useState<Set<string>>(new Set());
  const [loading, setLoading]       = useState(false);
  const [running, setRunning]       = useState(false);
  const [result, setResult]         = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setCampaigns([]);
    setSelected(new Set());
    setResult(null);
    // Não filtra por client_id — conexões no nível da organização (client_id = null)
    // também devem aparecer; o backfill usa integration_id e client_id para persistência.
    listCampaigns(organizationId)
      .then(cs => setCampaigns(cs))
      .catch(() => toast.error("Erro ao buscar campanhas"))
      .finally(() => setLoading(false));
  }, [open, organizationId]);

  const toggle = (id: string) =>
    setSelected(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s; });

  const toggleAll = () =>
    setSelected(prev => prev.size === campaigns.length ? new Set() : new Set(campaigns.map(c => c.id)));

  const handleRun = async () => {
    if (selected.size === 0) { toast.error("Selecione pelo menos uma campanha"); return; }
    if (!adsWebhookUrl) {
      toast.error("Configure o Webhook de Sync de Ads em Configurações → n8n.");
      return;
    }
    setRunning(true);
    setResult(null);
    try {
      await callAdsWebhook(adsWebhookUrl, {
        action: "backfill",
        organization_id: organizationId,
        client_id: clientId,
        integration_id: integrationId,
        account_id: accountId,
        platform: platform,
        campaign_ids: Array.from(selected),
      });
      setResult("Backfill disparado no n8n. A importação ocorrerá em segundo plano.");
      toast.success("Backfill disparado com sucesso!");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const statusColor = (s: string) =>
    s === "ACTIVE" ? "text-emerald-600" : s === "PAUSED" ? "text-amber-600" : "text-slate-400";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="h-4 w-4" /> Backfill de campanhas
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Selecione as campanhas para importar o histórico completo desde a criação de cada uma.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8 gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Buscando campanhas...
          </div>
        ) : campaigns.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">Nenhuma campanha encontrada.</p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            <div className="flex items-center gap-2 pb-1 border-b">
              <Checkbox
                id="select-all"
                checked={selected.size === campaigns.length && campaigns.length > 0}
                onCheckedChange={toggleAll}
              />
              <label htmlFor="select-all" className="text-xs font-semibold cursor-pointer">
                Selecionar todas ({campaigns.length})
              </label>
            </div>
            {campaigns.map(c => (
              <div key={c.id} className="flex items-center gap-2 py-1">
                <Checkbox
                  id={`camp-${c.id}`}
                  checked={selected.has(c.id)}
                  onCheckedChange={() => toggle(c.id)}
                />
                <label htmlFor={`camp-${c.id}`} className="flex-1 cursor-pointer min-w-0">
                  <p className="text-sm font-medium truncate">{c.name}</p>
                  <p className="text-[10px] text-muted-foreground">
                    <span className={statusColor(c.status)}>{c.status}</span>
                    {" · criada em "}{new Date(c.created_time).toLocaleDateString("pt-BR")}
                  </p>
                </label>
              </div>
            ))}
          </div>
        )}

        {result && (
          <p className="text-xs text-emerald-600 bg-emerald-50 rounded px-3 py-2">{result}</p>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            size="sm"
            disabled={running || loading || selected.size === 0}
            onClick={handleRun}
            className="gap-1"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {running ? "Importando..." : `Importar ${selected.size} campanha${selected.size !== 1 ? "s" : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── SyncGeralSection ──────────────────────────────────────────────────────────

function SyncGeralSection({ organizationId, adsWebhookUrl }: { organizationId: string; adsWebhookUrl?: string }) {
  const { data: allIntegrations = [], isLoading } = useAllClientIntegrations(organizationId);
  const [syncing, setSyncing]   = useState(false);
  const [expanded, setExpanded] = useState(false);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const metaIntegrations = (allIntegrations as any[]).filter(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (i: any) => i.platform === "meta_ads" || i.platform === "meta"
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const errorCount = metaIntegrations.filter((i: any) => i.sync_status === "error").length;

  const handleSyncAll = async () => {
    if (!adsWebhookUrl) {
      toast.error("Configure o Webhook de Sync de Ads em Configurações → n8n.");
      return;
    }
    setSyncing(true);
    try {
      await callAdsWebhook(adsWebhookUrl, {
        action: "sync_all",
        organization_id: organizationId,
      });
      toast.success("Sincronização geral iniciada!");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="border rounded-xl p-4 bg-slate-50 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold">Sincronização Geral</p>
          {errorCount > 0 && (
            <Badge className="bg-red-100 text-red-700 text-xs flex items-center gap-1">
              <AlertCircle className="h-3 w-3" />{errorCount} erro{errorCount > 1 ? "s" : ""}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm" variant="outline"
            className="gap-1 text-xs"
            disabled={syncing}
            onClick={handleSyncAll}
          >
            {syncing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCcw className="h-3 w-3" />}
            Sincronizar Todas
          </Button>
          <Button
            size="icon" variant="ghost"
            className="h-7 w-7"
            onClick={() => setExpanded(v => !v)}
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-1.5">
          {isLoading ? (
            <div className="flex items-center gap-2 text-muted-foreground py-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span className="text-xs">Carregando...</span>
            </div>
          ) : metaIntegrations.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma conta Meta Ads cadastrada.</p>
          ) : (
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            metaIntegrations.map((i: any) => (
              <div key={`${i.client_id ?? i.account_id}-${i.platform}`} className="flex items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate">{i.client_name ?? i.account_id}</p>
                  <p className="text-[10px] text-muted-foreground">{i.account_id}</p>
                </div>
                <SyncStatusBadge
                  status={i.sync_status}
                  lastSyncAt={i.last_sync_at}
                  records={i.last_sync_records}
                  error={i.sync_error}
                />
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// ── Tipos ─────────────────────────────────────────────────────────────────────

type ClientRow = { id: string; name: string; company: string | null };

interface C8AdIntegrationsTabProps {
  organizationId: string;
  initialClientId?: string;
}

// ── Componente principal ──────────────────────────────────────────────────────

export function C8AdIntegrationsTab({ organizationId, initialClientId }: C8AdIntegrationsTabProps) {
  const [clients, setClients]           = useState<ClientRow[]>([]);
  const [search, setSearch]             = useState("");
  const [selectedClientId, setSelectedClientId] = useState<string | null>(initialClientId ?? null);
  const [modalOpen, setModalOpen]       = useState(false);
  const [platform, setPlatform]         = useState<"meta" | "google" | null>(null);
  const [isMigratingMeta, setIsMigratingMeta] = useState(false);
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [syncingId, setSyncingId]       = useState<string | null>(null);

  const { data: integrations = [], isLoading, remove, upsert } =
    useClientIntegrations(organizationId, selectedClientId ?? undefined);

  const { connections: metaConnections } = useMetaConnections(organizationId, selectedClientId);

  const n8nConfig = useN8nConfig(organizationId);
  const adsWebhookUrl = n8nConfig?.adsWebhookUrl?.trim();

  const migrateMetaConnectionToIntegration = useCallback(async () => {
    if (!metaConnectionWithAds || !selectedClientId) return null;
    setIsMigratingMeta(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await upsert.mutateAsync({
        platform:   "meta_ads",
        account_id: metaConnectionWithAds.ad_account_id!,
        client_id:  selectedClientId,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (result as any[])?.[0] ?? null;
    } catch {
      toast.error("Erro ao registrar integração Meta Ads.");
      return null;
    } finally {
      setIsMigratingMeta(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClientId, upsert]);

  const handleSync = async (integration: { id: string; account_id?: string; platform?: string }) => {
    if (!adsWebhookUrl) {
      toast.error("Configure o Webhook de Sync de Ads em Configurações → n8n.");
      return;
    }
    setSyncingId(integration.id);
    try {
      await callAdsWebhook(adsWebhookUrl, {
        action: "sync",
        organization_id: organizationId,
        client_id: selectedClientId ?? undefined,
        integration_id: integration.id,
        account_id: integration.account_id,
        platform: normalizePlatform(integration.platform),
      });
      toast.success("Sincronização iniciada!");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSyncingId(null);
    }
  };

  useEffect(() => {
    if (initialClientId) return;
    const load = async () => {
      const { data } = await supabase
        .from("clients")
        .select("id, name, company")
        .eq("organization_id", organizationId)
        .eq("is_active", true)
        .order("company");
      setClients((data ?? []) as ClientRow[]);
    };
    load();
  }, [organizationId, initialClientId]);

  // Reset stale syncing
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const stale = (integrations as any[]).filter((i: any) => {
      if (i.sync_status !== "syncing") return false;
      if (!i.updated_at) return true;
      return new Date(i.updated_at).getTime() < Date.now() - 2 * 60 * 1000;
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    stale.forEach(async (i: any) => {
      await supabase.from("client_integrations")
        .update({ sync_status: "error", sync_error: "Sync interrompido — tente novamente." })
        .eq("id", i.id);
    });
  }, [integrations]);

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Remover integração com ${name}?`)) return;
    try { await remove.mutateAsync(id); toast.success(`Integração com ${name} removida.`); }
    catch { toast.error("Erro ao remover integração."); }
  };

  const handleOpenConnect = (p: "meta" | "google") => { setPlatform(p); setModalOpen(true); };

  const filteredClients = clients.filter(c =>
    `${c.company ?? ""} ${c.name}`.toLowerCase().includes(search.toLowerCase())
  );

  const selectedClient     = clients.find(c => c.id === selectedClientId);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const metaIntegration    = (integrations as any[]).find((i: any) => i.platform === "meta" || i.platform === "meta_ads");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const googleIntegration  = (integrations as any[]).find((i: any) => i.platform === "google" || i.platform === "google_ads");
  const metaConnectionWithAds = !metaIntegration
    ? metaConnections.find(c => c.ad_account_id && c.status === "active")
    : null;

  return (
    <div className="space-y-6">

      {/* Seção Sync Geral */}
      <SyncGeralSection organizationId={organizationId} adsWebhookUrl={adsWebhookUrl} />

      {/* Seletor de cliente */}
      {!initialClientId && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar cliente..."
              className="pl-9"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
            {filteredClients.map(c => (
              <button
                key={c.id}
                onClick={() => setSelectedClientId(c.id)}
                className={`text-left p-3 rounded-lg border-2 text-sm transition-all ${
                  selectedClientId === c.id
                    ? "border-primary bg-primary/5 font-semibold"
                    : "border-slate-200 hover:border-slate-300 bg-white"
                }`}
              >
                <p className="font-medium truncate">{c.company || c.name}</p>
                {c.company && <p className="text-xs text-muted-foreground truncate">{c.name}</p>}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Painel de integrações do cliente selecionado */}
      {!selectedClientId ? (
        <p className="text-sm text-muted-foreground text-center py-8">
          Selecione um cliente para gerenciar as integrações de anúncios.
        </p>
      ) : (
        <div className="space-y-4">
          {!initialClientId && selectedClient && (
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-slate-700">
                {selectedClient.company || selectedClient.name}
              </p>
              {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
              <Badge className="bg-slate-100 text-slate-600 text-xs">
                {(integrations as any[]).length} integraç{(integrations as any[]).length === 1 ? "ão" : "ões"}
              </Badge>
            </div>
          )}

          {isLoading ? (
            <div className="flex items-center gap-2 text-muted-foreground py-4">
              <Loader2 className="h-4 w-4 animate-spin" /><span className="text-sm">Carregando...</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">

              {/* Meta Ads */}
              <div className="p-4 border rounded-xl bg-white shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-lg shrink-0">M</div>
                    <div>
                      <p className="font-bold text-slate-800">Meta Ads (Facebook/Instagram)</p>
                      {metaIntegration ? (
                        <>
                          <p className="text-sm text-slate-500">ID: {metaIntegration.account_id}</p>
                          <div className="mt-1">
                            <SyncStatusBadge
                              status={metaIntegration.sync_status}
                              lastSyncAt={metaIntegration.last_sync_at}
                              records={metaIntegration.last_sync_records}
                              error={metaIntegration.sync_error}
                            />
                          </div>
                        </>
                      ) : metaConnectionWithAds ? (
                        <>
                          <p className="text-sm text-emerald-600 font-medium">Conectado via Meta Connection</p>
                          <p className="text-xs text-slate-400">Ad Account: {metaConnectionWithAds.ad_account_id}</p>
                        </>
                      ) : (
                        <p className="text-sm text-slate-500">Não conectado</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap justify-end">
                    {metaIntegration && (
                      <>
                        <Button
                          variant="ghost" size="sm"
                          className="text-blue-600 hover:text-blue-700 gap-1"
                          disabled={syncingId === metaIntegration.id || metaIntegration.sync_status === "syncing"}
                          onClick={() => handleSync(metaIntegration)}
                        >
                          {syncingId === metaIntegration.id
                            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            : <RefreshCcw className="h-3.5 w-3.5" />}
                          Sync
                        </Button>
                        <Button variant="ghost" size="icon" className="text-slate-400 hover:text-red-500"
                          onClick={() => handleDelete(metaIntegration.id, "Meta Ads")}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                    {!metaIntegration && metaConnectionWithAds && (
                      <Button
                        variant="ghost" size="sm"
                        className="text-blue-600 hover:text-blue-700 gap-1"
                        disabled={isMigratingMeta}
                        onClick={async () => {
                          const created = await migrateMetaConnectionToIntegration();
                          if (created?.id) await handleSync(created);
                        }}
                      >
                        {isMigratingMeta ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="h-3.5 w-3.5" />}
                        Sync
                      </Button>
                    )}
                    <Button
                      variant={metaIntegration || metaConnectionWithAds ? "outline" : "default"}
                      size="sm"
                      onClick={() => handleOpenConnect("meta")}
                    >
                      {metaIntegration ? "Editar" : "Conectar Conta"}
                    </Button>
                  </div>
                </div>

                {/* Botão Backfill — apenas quando há integração cadastrada */}
                {metaIntegration && selectedClientId && (
                  <div className="border-t pt-3 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-slate-700">Backfill de campanhas</p>
                      <p className="text-[11px] text-muted-foreground">
                        Importar histórico completo desde a criação de campanhas selecionadas.
                      </p>
                    </div>
                    <Button
                      variant="outline" size="sm"
                      className="gap-1 text-xs shrink-0"
                      onClick={() => setBackfillOpen(true)}
                    >
                      <Download className="h-3.5 w-3.5" /> Backfill
                    </Button>
                  </div>
                )}
              </div>

              {/* Google Ads */}
              <div className="p-4 border rounded-xl flex items-center justify-between bg-white shadow-sm">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-lg bg-amber-500 flex items-center justify-center text-white font-bold text-lg shrink-0">G</div>
                  <div>
                    <p className="font-bold text-slate-800">Google Ads</p>
                    <p className="text-sm text-slate-500">{googleIntegration ? `ID: ${googleIntegration.account_id}` : "Não conectado"}</p>
                    {googleIntegration && (
                      <div className="mt-1">
                        <SyncStatusBadge
                          status={googleIntegration.sync_status}
                          lastSyncAt={googleIntegration.last_sync_at}
                          records={googleIntegration.last_sync_records}
                          error={googleIntegration.sync_error}
                        />
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {googleIntegration && (
                    <>
                      <Button
                        variant="ghost" size="sm"
                        className="text-amber-600 hover:text-amber-700 gap-1"
                        disabled={syncingId === googleIntegration.id || googleIntegration.sync_status === "syncing"}
                        onClick={() => handleSync(googleIntegration)}
                      >
                        {syncingId === googleIntegration.id
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          : <RefreshCcw className="h-3.5 w-3.5" />}
                        Sync
                      </Button>
                      <Button variant="ghost" size="icon" className="text-slate-400 hover:text-red-500"
                        onClick={() => handleDelete(googleIntegration.id, "Google Ads")}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                  <Button
                    variant={googleIntegration ? "outline" : "default"} size="sm"
                    onClick={() => handleOpenConnect("google")}
                  >
                    {googleIntegration ? "Editar" : "Conectar Conta"}
                  </Button>
                </div>
              </div>

            </div>
          )}
        </div>
      )}

      <AdIntegrationDialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        organizationId={organizationId}
        clientId={selectedClientId ?? ""}
        platform={platform}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        existingIntegration={(integrations as any[]).find((i: any) => i.platform === platform)}
      />

      {metaIntegration && selectedClientId && (
        <BackfillDialog
          open={backfillOpen}
          onOpenChange={setBackfillOpen}
          organizationId={organizationId}
          clientId={selectedClientId}
          integrationId={metaIntegration.id}
          accountId={metaIntegration.account_id}
          platform={normalizePlatform(metaIntegration.platform)}
          adsWebhookUrl={adsWebhookUrl}
        />
      )}
    </div>
  );
}
