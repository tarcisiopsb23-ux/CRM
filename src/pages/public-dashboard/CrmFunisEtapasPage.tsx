/**
 * CrmFunisEtapasPage — Gestão unificada de Funis & Etapas do CRM (Banco A)
 *
 * Substitui CrmFunisPage + CrmEtapasPage em uma única tela:
 *   - Lista de funis (client_crm_pipelines) com painel expansível de etapas
 *   - CRUD de etapas (client_crm_pipeline_stages) com drag-and-drop
 *     (dnd-kit; reorder sequencial por "order" 0,1,2... para suportar
 *     movimentos multi-posição)
 *   - Etapa de conversão (conversion_stage_id em client_crm_pipelines)
 *   - Criar funil com etapas iniciais (pré-carregadas com DEFAULT_STAGES)
 *   - Respeita limites do plano (get_crm_effective_limits)
 *   - FKs são ON DELETE SET NULL, mas limpamos deals.stage_id e
 *     conversion_stage_id explicitamente (defensivo)
 *
 * Acessível apenas por owner e admin.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, horizontalListSortingStrategy, useSortable, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Loader2, Plus, Star, Pencil, Trash2, AlertTriangle, Check, X, GripVertical,
  GitMerge, ChevronDown, ChevronUp, ArrowUp, ArrowDown,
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

const STAGE_COLOR_OPTIONS = [
  { label: "Roxo",     value: "#6366f1" }, { label: "Azul",     value: "#3b82f6" },
  { label: "Ciano",    value: "#06b6d4" }, { label: "Âmbar",   value: "#f59e0b" },
  { label: "Laranja",  value: "#f97316" }, { label: "Rosa",    value: "#ec4899" },
  { label: "Verde",    value: "#10b981" }, { label: "Vermelho", value: "#ef4444" },
  { label: "Cinza",    value: "#64748b" }, { label: "Lima",    value: "#84cc16" },
];

interface CrmPipeline {
  id: string;
  name: string;
  description: string | null;
  is_default: boolean;
  conversion_stage_id: string | null;
}

interface CrmStage {
  id: string;
  pipeline_id: string | null;
  name: string;
  order: number;
  color: string;
}

interface StageDialogState {
  open: boolean;
  stage: CrmStage | null;
  name: string;
  color: string;
}

interface PipelineDialogState {
  open: boolean;
  pipeline: CrmPipeline | null; // null = criação
  name: string;
  description: string;
  isDefault: boolean;
  // Somente na criação: etapas iniciais {name, color, isConversion}
  newStages: Array<{ name: string; color: string; isConversion: boolean }>;
}

// ─── Card de etapa (sortable) ─────────────────────────────────────────────────

function StageCard({
  stage, isConversion, canManage, onSetConversion, onEdit, onDelete, deleting, switching,
}: {
  stage: CrmStage;
  isConversion: boolean;
  canManage: boolean;
  onSetConversion: () => void;
  onEdit: () => void;
  onDelete: () => void;
  deleting: boolean;
  switching: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: stage.id });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      className="relative flex flex-col gap-2 rounded-xl border border-border/60 bg-card w-[190px] h-[72px] p-3 group"
    >
      <span className="absolute left-0 top-3 bottom-3 w-1 rounded-full"
        style={{ backgroundColor: stage.color }} />

      <div className="flex items-start gap-1.5 pl-2">
        {canManage && (
          <button {...attributes} {...listeners}
            className="mt-0.5 cursor-grab active:cursor-grabbing text-muted-foreground/40 hover:text-muted-foreground"
            tabIndex={-1} title="Arrastar para reordenar">
            <GripVertical className="h-4 w-4" />
          </button>
        )}
        <p className="flex-1 text-sm font-bold text-foreground leading-snug truncate" title={stage.name}>{stage.name}</p>
        {canManage && (
          <button
            onClick={onSetConversion}
            disabled={switching}
            className={cn("shrink-0 transition-colors",
              isConversion
                ? "text-amber-400"
                : "text-muted-foreground/30 hover:text-amber-400")}
            title={isConversion ? "Etapa de conversão (clique para remover)" : "Definir como etapa de conversão"}>
            {switching
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
              : <Star className={cn("h-3.5 w-3.5", isConversion && "fill-amber-400")} />}
          </button>
        )}
      </div>

      {canManage && (
        <div className="flex items-center gap-1 justify-end opacity-0 group-hover:opacity-100 transition-opacity">
          <button onClick={onEdit} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            title="Editar etapa">
            <Pencil className="h-3 w-3" />
          </button>
          <button onClick={onDelete} disabled={deleting}
            className="p-1 rounded hover:bg-destructive/20 text-muted-foreground hover:text-destructive"
            title="Excluir etapa">
            {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

export function CrmFunisEtapasPage() {
  const { auth } = useClientAuth();
  const clientId = auth?.user?.client_id ?? "";
  const organizationId = auth?.organization_id ?? null;
  const canManage = ["owner", "admin"].includes(auth?.user?.role ?? "");

  const [pipelines, setPipelines]               = useState<CrmPipeline[]>([]);
  const [stages, setStages]                     = useState<CrmStage[]>([]);
  const [maxPipelines, setMaxPipelines]         = useState(3);
  const [maxStages, setMaxStages]               = useState(12);
  const [loading, setLoading]                   = useState(true);
  const [saving, setSaving]                     = useState(false);
  const [reordering, setReordering]             = useState(false);
  const [deletingStageId, setDeletingStageId]   = useState<string | null>(null);
  const [switchingStar, setSwitchingStar]       = useState<string | null>(null);
  const [deletingPipelineId, setDeletingPipelineId] = useState<string | null>(null);
  const [expandedId, setExpandedId]              = useState<string | null>(null);
  const [stageDialog, setStageDialog]           = useState<StageDialogState>({ open: false, stage: null, name: "", color: "#6366f1" });
  const [dialog, setDialog]                     = useState<PipelineDialogState>({
    open: false, pipeline: null, name: "", description: "", isDefault: false, newStages: [],
  });
  const [adding, setAdding]                     = useState(false);
  const [newStageName, setNewStageName]         = useState("");
  const [newStageColor, setNewStageColor]       = useState("#3b82f6");

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const fetchData = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    const [{ data: pipes, error: pipesErr }, { data: limits }, { data: allStages }] = await Promise.all([
      supabase
        .from("client_crm_pipelines")
        .select("id, name, description, is_default, conversion_stage_id")
        .eq("client_id", clientId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true }),
      supabase.rpc("get_crm_effective_limits", { p_client_id: clientId }),
      supabase
        .from("client_crm_pipeline_stages")
        .select("id, pipeline_id, name, order, color")
        .eq("client_id", clientId)
        .order("order", { ascending: true }),
    ]);
    if (pipesErr) {
      toast.error("Erro ao carregar funis");
      setLoading(false);
      return;
    }
    setPipelines((pipes ?? []) as CrmPipeline[]);
    if (limits?.eff_max_pipelines) setMaxPipelines(limits.eff_max_pipelines as number);
    if (limits?.eff_max_stages) setMaxStages(limits.eff_max_stages as number);
    setStages((allStages ?? []) as CrmStage[]);
    setLoading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const stagesByPipeline = useMemo(() => {
    const map = new Map<string, CrmStage[]>();
    for (const s of stages) {
      if (!s.pipeline_id) continue;
      const list = map.get(s.pipeline_id) ?? [];
      list.push(s);
      map.set(s.pipeline_id, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.order - b.order);
    return map;
  }, [stages]);

  if (!canManage) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-20 gap-3 text-center">
        <p className="text-muted-foreground font-semibold">Acesso restrito</p>
        <p className="text-muted-foreground/70 text-sm">Somente owner e admin podem configurar funis e etapas.</p>
      </div>
    );
  }

  const canAddPipeline = pipelines.length < maxPipelines;
  const expandedPipeline = pipelines.find(p => p.id === expandedId) ?? null;
  const pipelineStages = expandedPipeline
    ? stagesByPipeline.get(expandedPipeline.id) ?? []
    : [];
  const canAddStage = pipelineStages.length < maxStages;
  const conversionStageId = expandedPipeline?.conversion_stage_id ?? null;

  // ── Ações: funil ─────────────────────────────────────────────────────────

  const openCreate = () => setDialog({
    open: true,
    pipeline: null,
    name: "",
    description: "",
    isDefault: pipelines.length === 0,
    newStages: DEFAULT_STAGES.map(s => ({ name: s.name, color: s.color, isConversion: false })),
  });

  const openEditPipeline = (p: CrmPipeline) => setDialog({
    open: true, pipeline: p, name: p.name, description: p.description ?? "", isDefault: p.is_default, newStages: [],
  });

  const closeDialog = () => setDialog(d => ({ ...d, open: false }));

  const savePipeline = async () => {
    if (!dialog.name.trim()) { toast.error("Nome do funil é obrigatório"); return; }
    if (!dialog.pipeline && dialog.newStages.length < 1) {
      toast.error("O funil precisa de ao menos uma etapa");
      return;
    }
    // Não permitir desmarcar o default do funil em edição: o cliente nunca
    // pode ficar sem funil padrão (o trigger só garante unicidade, não existência).
    if (dialog.pipeline?.is_default && !dialog.isDefault) {
      toast.error("Defina outro funil como padrão antes de desmarcar este.");
      return;
    }
    setSaving(true);
    try {
      if (dialog.pipeline) {
        const { error } = await supabase
          .from("client_crm_pipelines")
          .update({
            name: dialog.name.trim(),
            description: dialog.description.trim() || null,
            is_default: dialog.pipeline.is_default ? true : dialog.isDefault,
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
            is_default: dialog.isDefault || pipelines.length === 0,
          })
          .select("id")
          .single();
        if (error) throw error;

        const stagePayload = dialog.newStages.map((s, i) => ({
          client_id: clientId,
          organization_id: organizationId,
          pipeline_id: created.id,
          name: s.name.trim(),
          color: s.color,
          order: i,
        }));
        const { data: insertedStages, error: stageErr } = await supabase
          .from("client_crm_pipeline_stages")
          .insert(stagePayload)
          .select("id, order");
        if (stageErr) {
          // Compensação: remove o funil criado sem etapas
          await supabase.from("client_crm_pipelines").delete().eq("id", created.id);
          throw stageErr;
        }

        const conversion = dialog.newStages.findIndex(s => s.isConversion);
        if (conversion >= 0 && insertedStages) {
          const convStage = insertedStages.find(s => s.order === conversion);
          if (convStage) {
            const { error: convErr } = await supabase
              .from("client_crm_pipelines")
              .update({ conversion_stage_id: convStage.id, updated_at: new Date().toISOString() })
              .eq("id", created.id)
              .eq("client_id", clientId);
            if (convErr) toast.warning("Funil criado, mas a etapa de conversão não pôde ser salva");
          }
        }
        toast.success("Funil criado");
      }
      closeDialog();
      await fetchData();
      if (!dialog.pipeline) setExpandedId(null);
    } catch (e: unknown) {
      toast.error((e as { message?: string }).message ?? "Erro ao salvar funil");
    } finally {
      setSaving(false);
    }
  };

  const deletePipeline = async (pipeline: CrmPipeline) => {
    if (pipelines.length <= 1) {
      toast.error("Não é possível excluir o único funil. Crie outro antes.");
      return;
    }
    if (!confirm(`Excluir o funil "${pipeline.name}"? As etapas dele também serão excluídas; leads vinculados precisam ser movidos antes.`)) return;
    setDeletingPipelineId(pipeline.id);
    const { count: leadsCount, error: leadsErr } = await supabase
      .from("client_crm_leads")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("pipeline_id", pipeline.id);
    if (leadsErr) {
      toast.error(leadsErr.message);
      setDeletingPipelineId(null);
      return;
    }
    if ((leadsCount ?? 0) > 0) {
      toast.error(`Existem ${leadsCount} leads neste funil. Mova-os antes de excluir.`);
      setDeletingPipelineId(null);
      return;
    }
    // FKs são ON DELETE SET NULL; limpamos explicitamente (defensivo)
    const pipelineStagesIds = (stagesByPipeline.get(pipeline.id) ?? []).map(s => s.id);
    if (pipelineStagesIds.length) {
      await supabase
        .from("client_crm_deals")
        .update({ stage_id: null })
        .in("stage_id", pipelineStagesIds);
    }
    const { error } = await supabase
      .from("client_crm_pipelines")
      .delete()
      .eq("id", pipeline.id)
      .eq("client_id", clientId);
    setDeletingPipelineId(null);
    if (error) { toast.error(error.message); return; }
    toast.success("Funil excluído");
    if (expandedId === pipeline.id) setExpandedId(null);
    await fetchData();
  };

  // ── Ações: etapas ──────────────────────────────────────────────────────────

  const setConversionStage = async (stage: CrmStage) => {
    if (!expandedPipeline) return;
    const isRemoving = stage.id === conversionStageId;
    setSwitchingStar(stage.id);
    const { error } = await supabase
      .from("client_crm_pipelines")
      .update({
        conversion_stage_id: isRemoving ? null : stage.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", expandedPipeline.id)
      .eq("client_id", clientId);
    setSwitchingStar(null);
    if (error) { toast.error(error.message); return; }
    toast.success(isRemoving
      ? "Etapa de conversão removida"
      : `"${stage.name}" definida como etapa de conversão`);
    await fetchData();
  };

  const openEditStage = (stage: CrmStage) =>
    setStageDialog({ open: true, stage, name: stage.name, color: stage.color });

  const closeStageDialog = () => setStageDialog(d => ({ ...d, open: false }));

  const saveStage = async () => {
    if (!stageDialog.stage) return;
    if (!stageDialog.name.trim()) { toast.error("Nome da etapa é obrigatório"); return; }
    const { error } = await supabase
      .from("client_crm_pipeline_stages")
      .update({ name: stageDialog.name.trim(), color: stageDialog.color })
      .eq("id", stageDialog.stage.id)
      .eq("client_id", clientId);
    if (error) { toast.error(error.message); return; }
    toast.success("Etapa atualizada");
    closeStageDialog();
    await fetchData();
  };

  const deleteStage = async (stage: CrmStage) => {
    if (!expandedPipeline) return;
    if (!confirm(`Excluir a etapa "${stage.name}"? Leads nela precisam ser movidos antes.`)) return;
    setDeletingStageId(stage.id);
    const { count: leadsCount, error: leadsErr } = await supabase
      .from("client_crm_leads")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("stage_id", stage.id);
    if (leadsErr) {
      toast.error(leadsErr.message);
      setDeletingStageId(null);
      return;
    }
    if ((leadsCount ?? 0) > 0) {
      toast.error(`Existem ${leadsCount} leads nesta etapa. Mova-os antes de excluir.`);
      setDeletingStageId(null);
      return;
    }
    // FKs são ON DELETE SET NULL; limpamos explicitamente (defensivo)
    await supabase
      .from("client_crm_deals")
      .update({ stage_id: null })
      .eq("stage_id", stage.id);
    if (expandedPipeline.conversion_stage_id === stage.id) {
      await supabase
        .from("client_crm_pipelines")
        .update({ conversion_stage_id: null, updated_at: new Date().toISOString() })
        .eq("id", expandedPipeline.id)
        .eq("client_id", clientId);
    }
    const { error } = await supabase
      .from("client_crm_pipeline_stages")
      .delete()
      .eq("id", stage.id)
      .eq("client_id", clientId);
    setDeletingStageId(null);
    if (error) { toast.error(error.message); return; }
    toast.success("Etapa excluída");
    await fetchData();
  };

  const addStage = async () => {
    if (!expandedPipeline) return;
    if (!newStageName.trim()) { toast.error("Nome da etapa é obrigatório"); return; }
    if (!organizationId) { toast.error("organization_id não disponível"); return; }
    setAdding(true);
    const nextOrder = pipelineStages.length > 0
      ? Math.max(...pipelineStages.map(s => s.order)) + 1
      : 0;
    const { error } = await supabase
      .from("client_crm_pipeline_stages")
      .insert({
        client_id: clientId,
        organization_id: organizationId,
        pipeline_id: expandedPipeline.id,
        name: newStageName.trim(),
        color: newStageColor,
        order: nextOrder,
      });
    setAdding(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Etapa adicionada");
    setNewStageName(""); setNewStageColor("#3b82f6");
    await fetchData();
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = pipelineStages.findIndex(s => s.id === active.id);
    const newIndex = pipelineStages.findIndex(s => s.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    // Optimistic: reordena localmente na hora
    const reordered = arrayMove(pipelineStages, oldIndex, newIndex);
    setStages(prev => [
      ...prev.filter(s => s.pipeline_id !== expandedPipeline?.id),
      ...reordered.map((s, i) => ({ ...s, order: i })),
    ]);

    setReordering(true);
    // Reorder sequencial: reescreve order = index para TODAS as etapas,
    // suportando movimentos multi-posição (não apenas swap de vizinhos)
    const results = await Promise.all(reordered.map((s, i) =>
      supabase
        .from("client_crm_pipeline_stages")
        .update({ order: i })
        .eq("id", s.id)
        .eq("client_id", clientId)
    ));
    setReordering(false);
    const failed = results.find(r => r.error);
    if (failed) {
      toast.error(failed.error?.message ?? "Erro ao reordenar");
      // Reverte buscando o estado autoritativo
      await fetchData();
      return;
    }
    await fetchData();
  };

  // ── Helpers do diálogo de criação (etapas iniciais) ────────────────────────

  const updateNewStage = (index: number, patch: Partial<{ name: string; color: string; isConversion: boolean }>) =>
    setDialog(d => {
      const newStages = [...d.newStages];
      newStages[index] = { ...newStages[index], ...patch };
      return { ...d, newStages };
    });

  const removeNewStage = (index: number) =>
    setDialog(d => ({ ...d, newStages: d.newStages.filter((_, i) => i !== index) }));

  const moveNewStage = (index: number, dir: -1 | 1) =>
    setDialog(d => {
      const target = index + dir;
      if (target < 0 || target >= d.newStages.length) return d;
      const newStages = [...d.newStages];
      [newStages[index], newStages[target]] = [newStages[target], newStages[index]];
      return { ...d, newStages };
    });

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <PageHeader
        title="Funis & Etapas"
        description="Crie, edite e exclua funis e suas etapas em um só lugar. A estrela marca a etapa que dispara a conversão."
      />

      <div className="flex items-center justify-between">
        <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">
          Funis
          <span className={cn("ml-2 font-bold normal-case",
            pipelines.length >= maxPipelines ? "text-red-400" : "text-muted-foreground/60")}>
            {pipelines.length}/{maxPipelines}
          </span>
          {reordering && <Loader2 className="ml-2 inline h-3.5 w-3.5 animate-spin" />}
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
        <div className="space-y-4">
          {pipelines.map(pipeline => {
            const pStages = stagesByPipeline.get(pipeline.id) ?? [];
            const isExpanded = expandedId === pipeline.id;
            return (
              <div key={pipeline.id} className={cn(
                "rounded-xl border transition-colors",
                isExpanded ? "border-primary/50" : "border-border/60"
              )}>
                {/* Linha do funil */}
                <div className="flex items-start gap-2 p-4">
                  <button
                    onClick={() => setExpandedId(isExpanded ? null : pipeline.id)}
                    className="flex flex-1 items-start gap-2 text-left min-w-0"
                    title={isExpanded ? "Recolher etapas" : "Expandir etapas"}>
                    {isExpanded
                      ? <ChevronUp className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
                      : <ChevronDown className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />}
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
                        <span>{pStages.length} etapa{pStages.length !== 1 ? "s" : ""}</span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1">
                    <button onClick={() => openEditPipeline(pipeline)}
                      className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                      title="Editar funil">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => deletePipeline(pipeline)} disabled={deletingPipelineId === pipeline.id}
                      className="p-1.5 rounded hover:bg-destructive/20 text-muted-foreground hover:text-destructive"
                      title="Excluir funil">
                      {deletingPipelineId === pipeline.id
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : <Trash2 className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Painel de etapas do funil */}
                {isExpanded && (
                  <div className="border-t border-border/60 px-4 py-4 space-y-4">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="text-xs font-black uppercase tracking-widest text-muted-foreground">Etapas</span>
                      <span className={cn("text-xs font-bold",
                        pStages.length >= maxStages ? "text-red-400" : "text-muted-foreground/60")}>
                        {pStages.length}/{maxStages}
                      </span>
                    </div>

                    {pStages.length === 0 ? (
                      <p className="text-muted-foreground text-sm">Nenhuma etapa. Adicione abaixo.</p>
                    ) : (
                      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                        <SortableContext items={pStages.map(s => s.id)} strategy={horizontalListSortingStrategy}>
                          <div className="flex items-start gap-3 overflow-x-auto pb-4">
                            {pStages.map(stage => (
                              <StageCard
                                key={stage.id}
                                stage={stage}
                                isConversion={stage.id === pipeline.conversion_stage_id}
                                canManage={canManage}
                                onSetConversion={() => setConversionStage(stage)}
                                onEdit={() => openEditStage(stage)}
                                onDelete={() => deleteStage(stage)}
                                deleting={deletingStageId === stage.id}
                                switching={switchingStar === stage.id}
                              />
                            ))}
                          </div>
                        </SortableContext>
                      </DndContext>
                    )}

                    {canAddStage && (
                      <div className="max-w-md space-y-2 rounded-lg border border-border bg-muted/10 p-3">
                        <Label className="text-muted-foreground text-xs uppercase font-black tracking-widest">Nova Etapa</Label>
                        <Input value={newStageName} onChange={e => setNewStageName(e.target.value)}
                          onKeyDown={e => { if (e.key === "Enter") addStage(); }}
                          className={cls} placeholder="Nome da etapa" />
                        <div className="flex items-center gap-3">
                          <div className="flex gap-1 flex-wrap flex-1">
                            {STAGE_COLOR_OPTIONS.map(opt => (
                              <button key={opt.value} title={opt.label} onClick={() => setNewStageColor(opt.value)}
                                className={cn("w-5 h-5 rounded-full ring-offset-background transition-all",
                                  newStageColor === opt.value ? "ring-2 ring-ring ring-offset-2" : "opacity-60 hover:opacity-100")}
                                style={{ backgroundColor: opt.value }} />
                            ))}
                          </div>
                          <Button size="sm" onClick={addStage} disabled={adding || !newStageName.trim()}
                            className="gap-1 shrink-0">
                            {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Adicionar
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Dialog criar/editar funil */}
      <Dialog open={dialog.open} onOpenChange={open => { if (!open) closeDialog(); }}>
        <DialogContent className="border-border bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">
              {dialog.pipeline ? "Editar Funil" : "Novo Funil"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2 max-h-[70vh] overflow-y-auto">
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
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dialog.isDefault || pipelines.length === 0 || (dialog.pipeline?.is_default ?? false)}
                disabled={pipelines.length === 0 || (dialog.pipeline?.is_default ?? false)}
                title={dialog.pipeline?.is_default ? "Defina outro funil como padrão para trocar" : undefined}
                onChange={e => setDialog(d => ({ ...d, isDefault: e.target.checked }))}
                className="h-4 w-4 accent-primary"
              />
              <span className="text-sm text-foreground">Funil padrão (usado nas novas oportunidades)</span>
            </label>

            {!dialog.pipeline && (
              <div className="grid gap-2">
                <Label>Etapas iniciais (a estrela marca a etapa de conversão)</Label>
                <div className="space-y-2">
                  {dialog.newStages.map((s, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <button
                        onClick={() => updateNewStage(i, { isConversion: !s.isConversion })}
                        className={cn("shrink-0 transition-colors",
                          s.isConversion ? "text-amber-400" : "text-muted-foreground/30 hover:text-amber-400")}
                        title={s.isConversion ? "Etapa de conversão (clique para remover)" : "Definir como etapa de conversão"}>
                        <Star className={cn("h-4 w-4", s.isConversion && "fill-amber-400")} />
                      </button>
                      <Input
                        value={s.name}
                        onChange={e => updateNewStage(i, { name: e.target.value })}
                        className={cn(cls, "flex-1 h-8")}
                        placeholder="Nome da etapa"
                      />
                      <div className="flex gap-0.5 shrink-0">
                        {STAGE_COLOR_OPTIONS.map(opt => (
                          <button key={opt.value} title={opt.label}
                            onClick={() => updateNewStage(i, { color: opt.value })}
                            className={cn("w-3.5 h-3.5 rounded-full transition-all",
                              s.color === opt.value ? "ring-1 ring-ring" : "opacity-50 hover:opacity-100")}
                            style={{ backgroundColor: opt.value }} />
                        ))}
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button onClick={() => moveNewStage(i, -1)} disabled={i === 0}
                          className="p-1 rounded hover:bg-muted text-muted-foreground disabled:opacity-30"
                          title="Mover para cima">
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button onClick={() => moveNewStage(i, 1)} disabled={i === dialog.newStages.length - 1}
                          className="p-1 rounded hover:bg-muted text-muted-foreground disabled:opacity-30"
                          title="Mover para baixo">
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button onClick={() => removeNewStage(i)} disabled={dialog.newStages.length <= 1}
                          className="p-1 rounded hover:bg-destructive/20 text-muted-foreground hover:text-destructive disabled:opacity-30"
                          title={dialog.newStages.length <= 1 ? "O funil precisa de ao menos uma etapa" : "Remover etapa"}>
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                {dialog.newStages.length < maxStages && (
                  <Button
                    size="sm" variant="outline"
                    className="h-7 text-xs gap-1 w-fit"
                    onClick={() => setDialog(d => ({
                      ...d,
                      newStages: [...d.newStages, { name: "", color: "#3b82f6", isConversion: false }],
                    }))}>
                    <Plus className="h-3 w-3" /> Adicionar etapa
                  </Button>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog} className="text-muted-foreground">Cancelar</Button>
            <Button onClick={savePipeline}
              disabled={saving || !dialog.name.trim()
                || (!dialog.pipeline && (dialog.newStages.length < 1 || dialog.newStages.some(s => !s.name.trim())))}
              className="gap-2">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {dialog.pipeline ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog editar etapa */}
      <Dialog open={stageDialog.open} onOpenChange={open => { if (!open) closeStageDialog(); }}>
        <DialogContent className="border-border bg-card sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display">Editar Etapa</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid gap-2">
              <Label>Nome</Label>
              <Input
                value={stageDialog.name}
                onChange={e => setStageDialog(d => ({ ...d, name: e.target.value }))}
                onKeyDown={e => { if (e.key === "Enter") saveStage(); }}
                className={cls}
                autoFocus
              />
            </div>
            <div className="grid gap-2">
              <Label>Cor</Label>
              <div className="flex gap-1.5 flex-wrap">
                {STAGE_COLOR_OPTIONS.map(opt => (
                  <button key={opt.value} title={opt.label}
                    onClick={() => setStageDialog(d => ({ ...d, color: opt.value }))}
                    className={cn("w-6 h-6 rounded-full ring-offset-background transition-all",
                      stageDialog.color === opt.value ? "ring-2 ring-ring ring-offset-2" : "opacity-60 hover:opacity-100")}
                    style={{ backgroundColor: opt.value }} />
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeStageDialog} className="text-muted-foreground gap-1">
              <X className="h-4 w-4" /> Cancelar
            </Button>
            <Button onClick={saveStage} className="gap-2">
              <Check className="h-4 w-4" /> Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
