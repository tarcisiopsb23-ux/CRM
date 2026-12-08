/**
 * CrmEtapasPage — Gestão de Etapas do CRM (Banco A, estilo ClickUp)
 *
 * - Seletor de funil no topo (client_crm_pipelines)
 * - Cards de etapa com cor, nome e estrela na etapa de conversão
 * - CRUD direto em client_crm_pipeline_stages (filtro client_id + pipeline_id)
 * - Editar nome/cor, marcar etapa de conversão (grava conversion_stage_id
 *   em client_crm_pipelines), excluir (bloqueado se houver leads), adicionar etapa
 * - Reorder via drag-and-drop (dnd-kit) trocando os valores de "order"
 * - Respeita limite max_stages do plano (get_crm_effective_limits)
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
  ListChecks,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useClientAuth } from "@/hooks/useClientAuth";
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
      className="relative flex flex-col gap-2 rounded-xl border border-border/60 bg-card w-[190px] p-3 group"
    >
      {/* Barra de cor */}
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
        <p className="flex-1 text-sm font-bold text-foreground leading-snug break-words">{stage.name}</p>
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

interface StageDialogState {
  open: boolean;
  stage: CrmStage | null;
  name: string;
  color: string;
}

export function CrmEtapasPage() {
  const { auth } = useClientAuth();
  const clientId = auth?.user?.client_id ?? "";
  const organizationId = auth?.organization_id ?? null;
  const canManage = ["owner", "admin"].includes(auth?.user?.role ?? "");

  const [pipelines, setPipelines]           = useState<CrmPipeline[]>([]);
  const [stages, setStages]                 = useState<CrmStage[]>([]);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null);
  const [maxStages, setMaxStages]           = useState(12);
  const [loading, setLoading]               = useState(true);
  const [reordering, setReordering]         = useState(false);
  const [deletingId, setDeletingId]         = useState<string | null>(null);
  const [switchingStar, setSwitchingStar]   = useState<string | null>(null);
  const [dialog, setDialog]                 = useState<StageDialogState>({ open: false, stage: null, name: "", color: "#6366f1" });
  const [adding, setAdding]                 = useState(false);
  const [newStageName, setNewStageName]     = useState("");
  const [newStageColor, setNewStageColor]   = useState("#3b82f6");

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const fetchData = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    const [{ data: pipes, error: pipesErr }, { data: limits }, { data: allStages }] = await Promise.all([
      supabase
        .from("client_crm_pipelines")
        .select("id, name, is_default, conversion_stage_id")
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
    if (limits?.eff_max_stages) setMaxStages(limits.eff_max_stages as number);
    setStages((allStages ?? []) as CrmStage[]);
    setLoading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const activePipeline = useMemo(() =>
    pipelines.find(p => p.id === (selectedPipelineId ?? pipelines.find(p => p.is_default)?.id))
    ?? pipelines[0], [pipelines, selectedPipelineId]);

  const pipelineStages = useMemo(() => (activePipeline
    ? stages.filter(s => s.pipeline_id === activePipeline.id).sort((a, b) => a.order - b.order)
    : []), [stages, activePipeline]);

  if (!canManage) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-20 gap-3 text-center">
        <p className="text-muted-foreground font-semibold">Acesso restrito</p>
        <p className="text-muted-foreground/70 text-sm">Somente owner e admin podem configurar etapas.</p>
      </div>
    );
  }

  const canAddStage = pipelineStages.length < maxStages;
  const conversionStageId = activePipeline?.conversion_stage_id ?? null;

  // ── Ações ────────────────────────────────────────────────────────────────

  const setConversionStage = async (stage: CrmStage) => {
    if (!activePipeline) return;
    const isRemoving = stage.id === conversionStageId;
    setSwitchingStar(stage.id);
    const { error } = await supabase
      .from("client_crm_pipelines")
      .update({
        conversion_stage_id: isRemoving ? null : stage.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", activePipeline.id)
      .eq("client_id", clientId);
    setSwitchingStar(null);
    if (error) { toast.error(error.message); return; }
    toast.success(isRemoving
      ? "Etapa de conversão removida"
      : `"${stage.name}" definida como etapa de conversão`);
    await fetchData();
  };

  const openEdit = (stage: CrmStage) => setDialog({ open: true, stage, name: stage.name, color: stage.color });
  const closeDialog = () => setDialog(d => ({ ...d, open: false }));

  const saveStage = async () => {
    if (!dialog.stage) return;
    if (!dialog.name.trim()) { toast.error("Nome da etapa é obrigatório"); return; }
    const { error } = await supabase
      .from("client_crm_pipeline_stages")
      .update({ name: dialog.name.trim(), color: dialog.color })
      .eq("id", dialog.stage.id)
      .eq("client_id", clientId);
    if (error) { toast.error(error.message); return; }
    toast.success("Etapa atualizada");
    closeDialog();
    await fetchData();
  };

  const deleteStage = async (stage: CrmStage) => {
    if (!confirm(`Excluir a etapa "${stage.name}"? Leads nela precisam ser movidos antes.`)) return;
    setDeletingId(stage.id);
    const { count: leadsCount } = await supabase
      .from("client_crm_leads")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .eq("pipeline_stage_id", stage.id);
    if ((leadsCount ?? 0) > 0) {
      toast.error(`Existem ${leadsCount} leads nesta etapa. Mova-os antes de excluir.`);
      setDeletingId(null);
      return;
    }
    // Deals órfãos voltam para sem etapa
    await supabase
      .from("client_crm_deals")
      .update({ stage_id: null })
      .eq("stage_id", stage.id);
    const { error } = await supabase
      .from("client_crm_pipeline_stages")
      .delete()
      .eq("id", stage.id)
      .eq("client_id", clientId);
    setDeletingId(null);
    if (error) { toast.error(error.message); return; }
    toast.success("Etapa excluída");
    await fetchData();
  };

  const addStage = async () => {
    if (!activePipeline) return;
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
        pipeline_id: activePipeline.id,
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

    const moved    = pipelineStages[oldIndex];
    const neighbor = pipelineStages[newIndex];

    // Optimistic update: reorder local state immediately so the UI doesn't flicker
    const reordered = arrayMove(pipelineStages, oldIndex, newIndex);
    setStages(prev => [
      ...prev.filter(s => s.pipeline_id !== activePipeline?.id),
      ...reordered,
    ]);

    setReordering(true);
    // Swap order values between the moved stage and its new neighbour
    const r1 = await supabase
      .from("client_crm_pipeline_stages")
      .update({ order: neighbor.order })
      .eq("id", moved.id)
      .eq("client_id", clientId);
    const r2 = await supabase
      .from("client_crm_pipeline_stages")
      .update({ order: moved.order })
      .eq("id", neighbor.id)
      .eq("client_id", clientId);
    setReordering(false);
    if (r1.error || r2.error) {
      toast.error(r1.error?.message ?? r2.error?.message ?? "Erro ao reordenar");
      // Revert optimistic update by fetching authoritative state
      await fetchData();
      return;
    }
    await fetchData();
  };

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <PageHeader
        title="Etapas"
        description="Organize as etapas do funil. A estrela marca a etapa que dispara a conversão."
      />

      {/* Seletor de funil */}
      <div className="flex items-center gap-3 flex-wrap">
        <Label className="text-xs font-black uppercase tracking-widest text-muted-foreground">Funil</Label>
        {pipelines.length === 0 ? (
          <span className="text-sm text-muted-foreground">Nenhum funil. Crie um funil em Configurações → Funis.</span>
        ) : (
          <Select
            value={activePipeline?.id ?? ""}
            onValueChange={v => setSelectedPipelineId(v)}
          >
            <SelectTrigger className={cn(cls, "w-64")}>
              <SelectValue placeholder="Selecione o funil" />
            </SelectTrigger>
            <SelectContent>
              {pipelines.map(p => (
                <SelectItem key={p.id} value={p.id}>
                  <span className="flex items-center gap-2">
                    {p.name}
                    {p.is_default && <Star className="h-3 w-3 fill-amber-400 text-amber-400" />}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {activePipeline && (
          <span className={cn("text-xs font-bold",
            pipelineStages.length >= maxStages ? "text-red-400" : "text-muted-foreground/60")}>
            {pipelineStages.length}/{maxStages} etapas
          </span>
        )}
        {reordering && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : !activePipeline ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-16">
          <ListChecks className="h-10 w-10 text-muted-foreground/40" />
          <p className="text-muted-foreground text-sm">Crie um funil para configurar as etapas.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {pipelineStages.length >= maxStages && (
            <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 w-fit">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <p className="text-xs text-amber-300">Limite de {maxStages} etapas atingido.</p>
            </div>
          )}

          {pipelineStages.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-16">
              <ListChecks className="h-10 w-10 text-muted-foreground/40" />
              <p className="text-muted-foreground text-sm">Nenhuma etapa. Adicione abaixo.</p>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={pipelineStages.map(s => s.id)} strategy={horizontalListSortingStrategy}>
                <div className="flex items-start gap-3 overflow-x-auto pb-4">
                  {pipelineStages.map(stage => (
                    <StageCard
                      key={stage.id}
                      stage={stage}
                      isConversion={stage.id === conversionStageId}
                      canManage={canManage}
                      onSetConversion={() => setConversionStage(stage)}
                      onEdit={() => openEdit(stage)}
                      onDelete={() => deleteStage(stage)}
                      deleting={deletingId === stage.id}
                      switching={switchingStar === stage.id}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}

          {/* Nova etapa */}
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

      {/* Dialog editar etapa */}
      <Dialog open={dialog.open} onOpenChange={open => { if (!open) closeDialog(); }}>
        <DialogContent className="border-border bg-card sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-display">Editar Etapa</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid gap-2">
              <Label>Nome</Label>
              <Input
                value={dialog.name}
                onChange={e => setDialog(d => ({ ...d, name: e.target.value }))}
                onKeyDown={e => { if (e.key === "Enter") saveStage(); }}
                className={cls}
                autoFocus
              />
            </div>
            <div className="grid gap-2">
              <Label>Cor</Label>
              <div className="flex gap-1.5 flex-wrap">
                {STAGE_COLOR_OPTIONS.map(opt => (
                  <button key={opt.value} title={opt.label} onClick={() => setDialog(d => ({ ...d, color: opt.value }))}
                    className={cn("w-6 h-6 rounded-full ring-offset-background transition-all",
                      dialog.color === opt.value ? "ring-2 ring-ring ring-offset-2" : "opacity-60 hover:opacity-100")}
                    style={{ backgroundColor: opt.value }} />
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog} className="text-muted-foreground gap-1">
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
