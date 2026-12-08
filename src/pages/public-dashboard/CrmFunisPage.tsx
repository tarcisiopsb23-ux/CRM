/**
 * CrmFunisPage — Gestão de Funis do CRM (Banco A)
 *
 * CRUD direto na tabela client_crm_pipelines (Banco A, via cliente supabase):
 *   - Criar / editar (nome, descrição)
 *   - Definir funil padrão
 *   - Excluir (bloqueado se for o único funil ou houver leads vinculados)
 *   - Respeita limite max_pipelines do plano (get_crm_effective_limits)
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
import { supabase } from "@/lib/supabase";
import { useClientAuth } from "@/hooks/useClientAuth";
import { DEFAULT_STAGES } from "@/hooks/useCrmPipeline";
import { PageHeader } from "./components/PageHeader";

const cls = "bg-background border-border text-foreground placeholder:text-muted-foreground";

interface CrmPipeline {
  id: string;
  name: string;
  description: string | null;
  is_default: boolean;
  conversion_stage_id: string | null;
}

interface PipelineDialogState {
  open: boolean;
  pipeline: CrmPipeline | null; // null = criação
  name: string;
  description: string;
}

export function CrmFunisPage() {
  const { auth } = useClientAuth();
  const clientId = auth?.user?.client_id ?? "";
  const organizationId = auth?.organization_id ?? null;
  const canManage = ["owner", "admin"].includes(auth?.user?.role ?? "");

  const [pipelines, setPipelines]     = useState<CrmPipeline[]>([]);
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({});
  const [maxPipelines, setMaxPipelines] = useState(3);
  const [loading, setLoading]         = useState(true);
  const [saving, setSaving]           = useState(false);
  const [deletingId, setDeletingId]   = useState<string | null>(null);
  const [dialog, setDialog]           = useState<PipelineDialogState>({ open: false, pipeline: null, name: "", description: "" });

  const fetchData = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    const [{ data: pipes, error: pipesErr }, { data: limits }] = await Promise.all([
      supabase
        .from("client_crm_pipelines")
        .select("id, name, description, is_default, conversion_stage_id")
        .eq("client_id", clientId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true }),
      supabase.rpc("get_crm_effective_limits", { p_client_id: clientId }),
    ]);
    if (pipesErr) {
      toast.error("Erro ao carregar funis");
      setLoading(false);
      return;
    }
    setPipelines((pipes ?? []) as CrmPipeline[]);
    if (limits?.eff_max_pipelines) setMaxPipelines(limits.eff_max_pipelines as number);

    if (pipes?.length) {
      const ids = (pipes as CrmPipeline[]).map(p => p.id);
      const { data: stages } = await supabase
        .from("client_crm_pipeline_stages")
        .select("pipeline_id")
        .eq("client_id", clientId)
        .in("pipeline_id", ids);
      const counts: Record<string, number> = {};
      for (const s of stages ?? []) {
        const pid = (s as { pipeline_id: string | null }).pipeline_id;
        if (pid) counts[pid] = (counts[pid] ?? 0) + 1;
      }
      setStageCounts(counts);
    } else {
      setStageCounts({});
    }
    setLoading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  if (!canManage) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-20 gap-3 text-center">
        <p className="text-muted-foreground font-semibold">Acesso restrito</p>
        <p className="text-muted-foreground/70 text-sm">Somente owner e admin podem configurar funis.</p>
      </div>
    );
  }

  const canAddPipeline = pipelines.length < maxPipelines;

  const openCreate  = () => setDialog({ open: true, pipeline: null, name: "", description: "" });
  const openEdit    = (p: CrmPipeline) => setDialog({ open: true, pipeline: p, name: p.name, description: p.description ?? "" });
  const closeDialog = () => setDialog(d => ({ ...d, open: false }));

  const savePipeline = async () => {
    if (!dialog.name.trim()) { toast.error("Nome do funil é obrigatório"); return; }
    setSaving(true);
    try {
      if (dialog.pipeline) {
        const { error } = await supabase
          .from("client_crm_pipelines")
          .update({
            name: dialog.name.trim(),
            description: dialog.description.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", dialog.pipeline.id)
          .eq("client_id", clientId);
        if (error) throw error;
        toast.success("Funil atualizado");
      } else {
        if (!organizationId) { toast.error("organization_id não disponível"); return; }
        const { data: created, error } = await supabase
          .from("client_crm_pipelines")
          .insert({
            client_id: clientId,
            organization_id: organizationId,
            name: dialog.name.trim(),
            description: dialog.description.trim() || null,
            is_default: pipelines.length === 0,
          })
          .select("id")
          .single();
        if (error) throw error;
        // Cria as etapas padrão no novo funil
        const stagePayload = DEFAULT_STAGES.map(s => ({
          client_id: clientId,
          organization_id: organizationId,
          pipeline_id: created.id,
          name: s.name,
          color: s.color,
          order: s.order,
        }));
        const { error: stageErr } = await supabase
          .from("client_crm_pipeline_stages")
          .insert(stagePayload);
        if (stageErr) throw stageErr;
        toast.success("Funil criado com etapas padrão");
      }
      closeDialog();
      await fetchData();
    } catch (e: unknown) {
      toast.error((e as { message?: string }).message ?? "Erro ao salvar funil");
    } finally {
      setSaving(false);
    }
  };

  const setDefault = async (pipeline: CrmPipeline) => {
    // Optimistic update: flip flags locally before the network call so the UI
    // doesn't briefly show two defaults while fetchData() is in-flight.
    setPipelines(prev => prev.map(p => ({ ...p, is_default: p.id === pipeline.id })));
    const { error } = await supabase
      .from("client_crm_pipelines")
      .update({ is_default: true, updated_at: new Date().toISOString() })
      .eq("id", pipeline.id)
      .eq("client_id", clientId);
    if (error) {
      toast.error(error.message);
      // Revert on error
      await fetchData();
      return;
    }
    toast.success("Funil definido como padrão");
    await fetchData();
  };

  const deletePipeline = async (pipeline: CrmPipeline) => {
    if (pipelines.length <= 1) {
      toast.error("Não é possível excluir o único funil. Crie outro antes.");
      return;
    }
    if (!confirm(`Excluir o funil "${pipeline.name}"? As etapas dele também serão excluídas; leads vinculados precisam ser movidos antes.`)) return;
    setDeletingId(pipeline.id);
    const { count: leadsCount, error: leadsErr } = await supabase
      .from("client_crm_leads")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("pipeline_id", pipeline.id);
    if (leadsErr) {
      toast.error(leadsErr.message);
      setDeletingId(null);
      return;
    }
    if ((leadsCount ?? 0) > 0) {
      toast.error(`Existem ${leadsCount} leads neste funil. Mova-os antes de excluir.`);
      setDeletingId(null);
      return;
    }
    const { error } = await supabase
      .from("client_crm_pipelines")
      .delete()
      .eq("id", pipeline.id)
      .eq("client_id", clientId);
    setDeletingId(null);
    if (error) { toast.error(error.message); return; }
    toast.success("Funil excluído");
    await fetchData();
  };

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
            pipelines.length >= maxPipelines ? "text-red-400" : "text-muted-foreground/60")}>
            {pipelines.length}/{maxPipelines}
          </span>
        </p>
        {canAddPipeline ? (
          <Button size="sm" variant="outline" onClick={openCreate} className="h-7 text-xs gap-1">
            <Plus className="h-3 w-3" /> Novo Funil
          </Button>
        ) : (
          <span className="flex items-center gap-1.5 text-xs text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" />
            Limite de {maxPipelines} funis atingido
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
          {pipelines.map(pipeline => (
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
                    <span>{stageCounts[pipeline.id] ?? 0} etapa{(stageCounts[pipeline.id] ?? 0) !== 1 ? "s" : ""}</span>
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
          ))}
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
