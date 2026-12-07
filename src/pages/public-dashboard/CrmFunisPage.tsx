/**
 * CrmFunisPage — Gestão de Funis do CRM
 *
 * CRUD de funis via manage_crm_pipeline + get_crm_data:
 *   - Criar / editar (nome, descrição)
 *   - Definir funil padrão
 *   - Excluir (bloqueado se for o único funil ou houver leads vinculados)
 *   - Respeita limite max_pipelines do plano
 *
 * Acessível apenas por owner e admin.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Loader2, GitMerge, Plus, Star, Pencil, Trash2, AlertTriangle, Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useClientAuth } from "@/hooks/useClientAuth";
import { useDynamicClient } from "@/hooks/useDynamicClient";
import { PageHeader } from "./components/PageHeader";
import { CredentialsErrorState } from "./components/CredentialsErrorState";
import type { CrmData, CrmPipeline } from "./components/CrmSettingsPanel";

const cls = "bg-background border-border text-foreground placeholder:text-muted-foreground";

interface PipelineDialogState {
  open: boolean;
  pipeline: CrmPipeline | null; // null = criação
  name: string;
  description: string;
}

export function CrmFunisPage() {
  const dc       = useDynamicClient();
  const { auth } = useClientAuth();
  const clientId = auth?.user?.client_id ?? "";
  const canManage = ["owner", "admin"].includes(auth?.user?.role ?? "");

  const [crmData, setCrmData] = useState<CrmData | null>(null);
  const [loading, setLoading]  = useState(true);
  const [saving, setSaving]   = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dialog, setDialog]   = useState<PipelineDialogState>({ open: false, pipeline: null, name: "", description: "" });

  const fetchData = useCallback(async () => {
    if (!dc || !clientId) return;
    setLoading(true);
    const { data, error } = await dc.rpc("get_crm_data", { p_client_id: clientId });
    if (!error && data) setCrmData(data as CrmData);
    setLoading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (dc) fetchData(); }, [fetchData, !!dc]);

  if (!dc) return <CredentialsErrorState />;

  if (!canManage) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-20 gap-3 text-center">
        <p className="text-muted-foreground font-semibold">Acesso restrito</p>
        <p className="text-muted-foreground/70 text-sm">Somente owner e admin podem configurar funis.</p>
      </div>
    );
  }

  const pipelines   = crmData?.pipelines ?? [];
  const stages      = crmData?.stages ?? [];
  const MAX_PIPELINES = crmData?.max_pipelines ?? 3;
  const canAddPipeline = pipelines.length < MAX_PIPELINES;

  const openCreate = () => setDialog({ open: true, pipeline: null, name: "", description: "" });
  const openEdit   = (p: CrmPipeline) => setDialog({ open: true, pipeline: p, name: p.name, description: p.description ?? "" });
  const closeDialog = () => setDialog(d => ({ ...d, open: false }));

  const savePipeline = async () => {
    if (!dialog.name.trim()) { toast.error("Nome do funil é obrigatório"); return; }
    setSaving(true);
    const params: Record<string, unknown> = {
      p_client_id: clientId,
      p_action: dialog.pipeline ? "update" : "create",
      p_name: dialog.name.trim(),
      p_description: dialog.description.trim() || null,
    };
    if (dialog.pipeline) params.p_pipeline_id = dialog.pipeline.id;
    const { data, error } = await dc.rpc("manage_crm_pipeline", params);
    setSaving(false);
    if (error || !data?.success) { toast.error(data?.error ?? "Erro ao salvar funil"); return; }
    toast.success(dialog.pipeline ? "Funil atualizado" : "Funil criado");
    closeDialog();
    await fetchData();
  };

  const setDefault = async (pipeline: CrmPipeline) => {
    const { data, error } = await dc.rpc("manage_crm_pipeline", {
      p_client_id: clientId, p_action: "update", p_pipeline_id: pipeline.id, p_is_default: true,
    });
    if (error || !data?.success) { toast.error(data?.error ?? "Erro ao definir funil padrão"); return; }
    toast.success("Funil definido como padrão");
    await fetchData();
  };

  const deletePipeline = async (pipeline: CrmPipeline) => {
    if (!confirm(`Excluir o funil "${pipeline.name}"? Leads vinculados precisam ser movidos antes.`)) return;
    setDeletingId(pipeline.id);
    const { data, error } = await dc.rpc("manage_crm_pipeline", {
      p_client_id: clientId, p_action: "delete", p_pipeline_id: pipeline.id,
    });
    setDeletingId(null);
    if (error || !data?.success) { toast.error(data?.error ?? "Erro ao excluir funil"); return; }
    toast.success("Funil excluído");
    await fetchData();
  };

  const conversionLabel = (p: CrmPipeline) =>
    p.conversion_stage_id
      ? stages.find(s => s.id === p.conversion_stage_id)?.name ?? "—"
      : "—";

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <PageHeader
        title="Funis"
        description="Crie, edite e exclua os funis de venda do cliente. O funil padrão é usado nas novas oportunidades."
      />

      <div className="flex items-center justify-between">
        <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">
          Funis
          <span className={cn("ml-2 font-bold normal-case",
            pipelines.length >= MAX_PIPELINES ? "text-red-400" : "text-muted-foreground/60")}>
            {pipelines.length}/{MAX_PIPELINES}
          </span>
        </p>
        {canAddPipeline ? (
          <Button size="sm" variant="outline" onClick={openCreate} className="h-7 text-xs gap-1">
            <Plus className="h-3 w-3" /> Novo Funil
          </Button>
        ) : (
          <span className="flex items-center gap-1.5 text-xs text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" />
            Limite de {MAX_PIPELINES} funis atingido
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : pipelines.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-16">
          <GitMerge className="h-10 w-10 text-muted-foreground/40" />
          <p className="text-muted-foreground text-sm">Nenhum funil ainda.</p>
          <Button size="sm" onClick={openCreate} className="gap-2">
            <Plus className="h-4 w-4" /> Criar primeiro funil
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pipelines.map(pipeline => {
            const pipelineStages = stages.filter(s => s.pipeline_id === pipeline.id);
            return (
              <div key={pipeline.id} className={cn(
                "rounded-xl border p-4 space-y-3 transition-colors",
                pipeline.is_default
                  ? "border-primary/50 bg-primary/10"
                  : "border-border/60 bg-card/80"
              )}>
                <div className="flex items-start gap-2">
                  <GitMerge className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-foreground truncate">{pipeline.name}</p>
                      {pipeline.is_default && (
                        <span className="text-[10px] font-black uppercase text-amber-400 flex items-center gap-1">
                          <Star className="h-3 w-3 fill-amber-400" /> Padrão
                        </span>
                      )}
                    </div>
                    {pipeline.description && (
                      <p className="text-xs text-muted-foreground/70 mt-0.5 line-clamp-2">{pipeline.description}</p>
                    )}
                    <div className="flex items-center gap-3 mt-1.5 text-[10px] text-muted-foreground/60">
                      <span>{pipelineStages.length} etapa{pipelineStages.length !== 1 ? "s" : ""}</span>
                      <span>Conversão: <strong className="text-muted-foreground">{conversionLabel(pipeline)}</strong></span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 justify-end">
                  {!pipeline.is_default && (
                    <button onClick={() => setDefault(pipeline)} disabled={saving}
                      className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-amber-400"
                      title="Definir como padrão">
                      <Star className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button onClick={() => openEdit(pipeline)}
                    className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                    title="Editar funil">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => deletePipeline(pipeline)} disabled={deletingId === pipeline.id}
                    className="p-1.5 rounded hover:bg-destructive/20 text-muted-foreground hover:text-destructive"
                    title="Excluir funil">
                    {deletingId === pipeline.id
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dialog criar/editar funil */}
      <Dialog open={dialog.open} onOpenChange={open => { if (!open) closeDialog(); }}>
        <DialogContent className="border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">
              {dialog.pipeline ? "Editar Funil" : "Novo Funil"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid gap-2">
              <Label>Nome</Label>
              <Input
                value={dialog.name}
                onChange={e => setDialog(d => ({ ...d, name: e.target.value }))}
                onKeyDown={e => { if (e.key === "Enter") savePipeline(); }}
                className={cls}
                placeholder="Ex: Vendas Diretas"
                autoFocus
              />
            </div>
            <div className="grid gap-2">
              <Label>Descrição (opcional)</Label>
              <Textarea
                value={dialog.description}
                onChange={e => setDialog(d => ({ ...d, description: e.target.value }))}
                className={cn(cls, "min-h-[70px] resize-none")}
                placeholder="Para que este funil é usado"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog} className="text-muted-foreground">Cancelar</Button>
            <Button onClick={savePipeline} disabled={saving || !dialog.name.trim()} className="gap-2">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {dialog.pipeline ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
