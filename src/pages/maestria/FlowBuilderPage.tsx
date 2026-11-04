/**
 * FlowBuilderPage
 *
 * Compositor de instruções de fluxo por canal, com drag-and-drop usando @dnd-kit/sortable.
 * Os steps são serializados como JSON string e salvos em agent_channel_configs.instructions.
 */

import { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import { useMaestriaAgentConfig } from "@/hooks/useMaestriaAgentConfig";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { GripVertical, Plus, Trash2, Bot, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { MaestriaOutletContext } from "./MaestriaLayout";
import type { ChannelType, AgentChannelConfig } from "@/hooks/useMaestriaAgentConfig";

// ── Types ─────────────────────────────────────────────────────────────────────

type StepType =
  | "greeting"
  | "collect_data"
  | "check_faq"
  | "check_policy"
  | "send_message"
  | "handoff"
  | "condition";

const STEP_TYPE_OPTIONS: { value: StepType; label: string }[] = [
  { value: "greeting",      label: "Saudação inicial" },
  { value: "collect_data",  label: "Coletar dados" },
  { value: "check_faq",     label: "Consultar FAQ" },
  { value: "check_policy",  label: "Consultar política" },
  { value: "send_message",  label: "Enviar mensagem" },
  { value: "handoff",       label: "Transferir para humano" },
  { value: "condition",     label: "Condição / desvio" },
];

interface FlowStep {
  id: string;
  type: StepType;
  content: string;
}

const CHANNEL_OPTIONS: { value: ChannelType; label: string }[] = [
  { value: "whatsapp",           label: "WhatsApp" },
  { value: "instagram_dm",       label: "Instagram DM" },
  { value: "instagram_comment",  label: "Instagram Comentários" },
  { value: "facebook_dm",        label: "Facebook DM" },
  { value: "facebook_comment",   label: "Facebook Comentários" },
];

// ── SortableStep ──────────────────────────────────────────────────────────────

function SortableFlowStep({
  step,
  onChange,
  onDelete,
}: {
  step: FlowStep;
  onChange: (id: string, field: keyof FlowStep, value: string) => void;
  onDelete: (id: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: step.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <Card ref={setNodeRef} style={style} className="border-border/60">
      <CardContent className="p-3 flex gap-3 items-start">
        {/* Drag handle */}
        <button
          {...attributes}
          {...listeners}
          className="mt-2 cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Arrastar passo"
        >
          <GripVertical className="h-4 w-4" />
        </button>

        {/* Step content */}
        <div className="flex-1 space-y-2">
          <Select
            value={step.type}
            onValueChange={(v) => onChange(step.id, "type", v)}
          >
            <SelectTrigger className="w-full sm:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STEP_TYPE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Textarea
            value={step.content}
            onChange={(e) => onChange(step.id, "content", e.target.value)}
            placeholder="Instruções ou texto deste passo…"
            rows={2}
            className="resize-none"
          />
        </div>

        {/* Delete */}
        <Button
          variant="ghost"
          size="icon"
          className="mt-1 hover:text-destructive"
          onClick={() => onDelete(step.id)}
          aria-label="Remover passo"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </CardContent>
    </Card>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function FlowBuilderPage() {
  const { clientId, organizationId } = useOutletContext<MaestriaOutletContext>();
  const { channelConfigs, isLoading, saveChannel } = useMaestriaAgentConfig(
    clientId,
    organizationId
  );

  const [selectedChannel, setSelectedChannel] = useState<ChannelType>("whatsapp");
  const [steps, setSteps] = useState<FlowStep[]>([]);

  const sensors = useSensors(useSensor(PointerSensor));

  // Load steps when channel or channelConfigs change
  useEffect(() => {
    const config = channelConfigs[selectedChannel];
    if (!config?.instructions) {
      setSteps([]);
      return;
    }
    try {
      const parsed = JSON.parse(config.instructions);
      if (Array.isArray(parsed)) {
        setSteps(parsed as FlowStep[]);
      } else {
        setSteps([]);
      }
    } catch {
      setSteps([]);
    }
  }, [selectedChannel, channelConfigs]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setSteps((prev) => {
        const oldIndex = prev.findIndex((s) => s.id === active.id);
        const newIndex = prev.findIndex((s) => s.id === over.id);
        return arrayMove(prev, oldIndex, newIndex);
      });
    }
  }

  function addStep() {
    const newStep: FlowStep = {
      id: `step_${Date.now()}`,
      type: "send_message",
      content: "",
    };
    setSteps((prev) => [...prev, newStep]);
  }

  function updateStep(id: string, field: keyof FlowStep, value: string) {
    setSteps((prev) =>
      prev.map((s) => (s.id === id ? { ...s, [field]: value } : s))
    );
  }

  function deleteStep(id: string) {
    setSteps((prev) => prev.filter((s) => s.id !== id));
  }

  async function handleSave() {
    const existing = channelConfigs[selectedChannel];
    // Build defaults from existing config or use safe fallbacks
    const base: Partial<AgentChannelConfig> = existing ?? {};

    try {
      await saveChannel.mutateAsync({
        p_channel_type:               selectedChannel,
        p_is_enabled:                 base.is_enabled ?? false,
        p_agent_name:                 base.agent_name ?? "Assistente",
        p_agent_role:                 base.agent_role ?? "Atendente virtual",
        p_agent_description:          base.agent_description ?? null,
        p_tone:                       base.tone ?? "profissional",
        p_formality:                  base.formality ?? 70,
        p_use_emojis:                 base.use_emojis ?? false,
        p_response_length:            base.response_length ?? "medio",
        p_objective:                  base.objective ?? "atendimento",
        p_instructions:               JSON.stringify(steps),
        p_behavior_use_knowledge:     base.behavior_use_knowledge ?? true,
        p_behavior_collect_data:      base.behavior_collect_data ?? true,
        p_behavior_create_opportunity: base.behavior_create_opportunity ?? false,
        p_behavior_handoff:           base.behavior_handoff ?? true,
        p_handoff_keywords:           base.handoff_keywords ?? [],
        p_handoff_after_mins:         base.handoff_after_mins ?? null,
        p_respond_outside_hours:      base.respond_outside_hours ?? false,
        p_outside_hours_message:      base.outside_hours_message ?? null,
      });
      toast.success("Flow salvo com sucesso!");
    } catch (err: any) {
      toast.error(`Erro ao salvar: ${err?.message ?? "Tente novamente."}`);
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Bot className="h-5 w-5 text-primary" />
            Flow Builder
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Defina a sequência de passos que o agente executa em cada canal.
          </p>
        </div>

        {/* Channel selector */}
        <div className="w-full sm:w-64">
          <Select
            value={selectedChannel}
            onValueChange={(v) => setSelectedChannel(v as ChannelType)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHANNEL_OPTIONS.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* ── Steps ── */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={steps.map((s) => s.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-2">
            {steps.length === 0 && (
              <div className="border border-dashed rounded-lg p-10 text-center text-muted-foreground">
                <p className="text-sm">Nenhum passo configurado.</p>
                <p className="text-xs mt-1">
                  Clique em "Adicionar passo" para começar.
                </p>
              </div>
            )}
            {steps.map((step) => (
              <SortableFlowStep
                key={step.id}
                step={step}
                onChange={updateStep}
                onDelete={deleteStep}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {/* ── Actions ── */}
      <div className="flex items-center justify-between gap-4">
        <Button variant="outline" size="sm" onClick={addStep}>
          <Plus className="h-4 w-4 mr-1.5" />
          Adicionar passo
        </Button>

        <Button onClick={handleSave} disabled={saveChannel.isPending} className="min-w-32">
          {saveChannel.isPending ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Salvando…
            </>
          ) : (
            "Salvar Flow"
          )}
        </Button>
      </div>
    </div>
  );
}
