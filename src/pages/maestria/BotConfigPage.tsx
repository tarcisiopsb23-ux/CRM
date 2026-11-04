/**
 * BotConfigPage
 *
 * Configurações do agente IA: identidade, personalidade, canais, handoff e horários.
 */

import { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import { useMaestriaAgentConfig } from "@/hooks/useMaestriaAgentConfig";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Bot,
  User,
  Palette,
  GitBranch,
  Clock,
  X,
  Loader2,
} from "lucide-react";
import type { MaestriaOutletContext } from "./MaestriaLayout";
import type {
  AgentTone,
  AgentResponseLength,
  AgentObjective,
  UpsertAgentConfigInput,
} from "@/hooks/useMaestriaAgentConfig";

// ── Opções ─────────────────────────────────────────────────────────────────────

const TONE_OPTIONS: { value: AgentTone; label: string }[] = [
  { value: "amigavel",      label: "Amigável" },
  { value: "profissional",  label: "Profissional" },
  { value: "descontraido",  label: "Descontraído" },
  { value: "tecnico",       label: "Técnico" },
];

const LENGTH_OPTIONS: { value: AgentResponseLength; label: string }[] = [
  { value: "curto",  label: "Curto" },
  { value: "medio",  label: "Médio" },
  { value: "longo",  label: "Longo" },
];

const OBJECTIVE_OPTIONS: { value: AgentObjective; label: string }[] = [
  { value: "atendimento",   label: "Atendimento geral" },
  { value: "qualificacao",  label: "Qualificação de leads" },
  { value: "vendas",        label: "Vendas" },
  { value: "agendamento",   label: "Agendamento" },
  { value: "suporte",       label: "Suporte técnico" },
  { value: "personalizado", label: "Personalizado" },
];

// ── Valores padrão ─────────────────────────────────────────────────────────────

const DEFAULTS: UpsertAgentConfigInput = {
  p_agent_name:               "Assistente",
  p_agent_role:               "Atendente virtual",
  p_agent_description:        null,
  p_tone:                     "profissional",
  p_formality:                70,
  p_use_emojis:               false,
  p_response_length:          "medio",
  p_objective:                "atendimento",
  p_instructions:             null,
  p_behavior_use_knowledge:   true,
  p_behavior_collect_data:    true,
  p_behavior_update_crm:      true,
  p_behavior_create_deal:     false,
  p_behavior_handoff:         true,
  p_handoff_keywords:         [],
  p_handoff_after_mins:       null,
  p_respond_outside_hours:    false,
  p_outside_hours_message:    null,
  p_handles_whatsapp:         true,
  p_handles_instagram:        false,
  p_handles_facebook:         false,
  p_handles_comments:         false,
  p_is_active:                false,
};

// ── Componente ─────────────────────────────────────────────────────────────────

export function BotConfigPage() {
  const { clientId, organizationId } = useOutletContext<MaestriaOutletContext>();
  const { agentConfig, isLoading, save } = useMaestriaAgentConfig(clientId, organizationId);

  const [form, setForm] = useState<UpsertAgentConfigInput>(DEFAULTS);
  const [keywordInput, setKeywordInput] = useState("");

  // Populate form when data loads
  useEffect(() => {
    if (agentConfig) {
      setForm({
        p_agent_name:               agentConfig.agent_name,
        p_agent_role:               agentConfig.agent_role,
        p_agent_description:        agentConfig.agent_description,
        p_tone:                     agentConfig.tone,
        p_formality:                agentConfig.formality,
        p_use_emojis:               agentConfig.use_emojis,
        p_response_length:          agentConfig.response_length,
        p_objective:                agentConfig.objective,
        p_instructions:             agentConfig.instructions,
        p_behavior_use_knowledge:   agentConfig.behavior_use_knowledge,
        p_behavior_collect_data:    agentConfig.behavior_collect_data,
        p_behavior_update_crm:      agentConfig.behavior_update_crm,
        p_behavior_create_deal:     agentConfig.behavior_create_deal,
        p_behavior_handoff:         agentConfig.behavior_handoff,
        p_handoff_keywords:         agentConfig.handoff_keywords ?? [],
        p_handoff_after_mins:       agentConfig.handoff_after_mins,
        p_respond_outside_hours:    agentConfig.respond_outside_hours,
        p_outside_hours_message:    agentConfig.outside_hours_message,
        p_handles_whatsapp:         agentConfig.handles_whatsapp,
        p_handles_instagram:        agentConfig.handles_instagram,
        p_handles_facebook:         agentConfig.handles_facebook,
        p_handles_comments:         agentConfig.handles_comments,
        p_is_active:                agentConfig.is_active,
      });
    }
  }, [agentConfig]);

  function set<K extends keyof UpsertAgentConfigInput>(key: K, value: UpsertAgentConfigInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function addKeyword() {
    const kw = keywordInput.trim();
    if (!kw) return;
    if (!form.p_handoff_keywords.includes(kw)) {
      set("p_handoff_keywords", [...form.p_handoff_keywords, kw]);
    }
    setKeywordInput("");
  }

  function removeKeyword(kw: string) {
    set("p_handoff_keywords", form.p_handoff_keywords.filter((k) => k !== kw));
  }

  async function handleSave() {
    try {
      await save.mutateAsync(form);
      toast.success("Configurações salvas com sucesso!");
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
      {/* ── Status do Bot ── */}
      <SettingsSection
        title="Status do Bot"
        description="Ative ou desative o agente IA para este cliente."
        icon={<Bot className="h-5 w-5" />}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Bot Ativo</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Quando desativado, nenhuma mensagem será respondida automaticamente.
            </p>
          </div>
          <Switch
            checked={form.p_is_active}
            onCheckedChange={(v) => set("p_is_active", v)}
          />
        </div>
      </SettingsSection>

      {/* ── Identidade ── */}
      <SettingsSection
        title="Identidade do Agente"
        description="Nome e papel que o agente assume nas conversas."
        icon={<User className="h-5 w-5" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="agent-name">Nome do agente</Label>
            <Input
              id="agent-name"
              value={form.p_agent_name}
              onChange={(e) => set("p_agent_name", e.target.value)}
              placeholder="Ex: Sofia"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-role">Função / papel</Label>
            <Input
              id="agent-role"
              value={form.p_agent_role}
              onChange={(e) => set("p_agent_role", e.target.value)}
              placeholder="Ex: Atendente virtual"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="agent-description">Descrição (opcional)</Label>
          <Textarea
            id="agent-description"
            value={form.p_agent_description ?? ""}
            onChange={(e) => set("p_agent_description", e.target.value || null)}
            placeholder="Breve descrição do agente para contexto da IA…"
            rows={2}
          />
        </div>
      </SettingsSection>

      {/* ── Personalidade ── */}
      <SettingsSection
        title="Personalidade"
        description="Tom, formalidade e estilo de comunicação."
        icon={<Palette className="h-5 w-5" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label>Tom de voz</Label>
            <Select
              value={form.p_tone}
              onValueChange={(v) => set("p_tone", v as AgentTone)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TONE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Tamanho das respostas</Label>
            <Select
              value={form.p_response_length}
              onValueChange={(v) => set("p_response_length", v as AgentResponseLength)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LENGTH_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Objetivo principal</Label>
            <Select
              value={form.p_objective}
              onValueChange={(v) => set("p_objective", v as AgentObjective)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OBJECTIVE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Formalidade ({form.p_formality}%)</Label>
          <Slider
            min={0}
            max={100}
            step={5}
            value={[form.p_formality]}
            onValueChange={([v]) => set("p_formality", v)}
            className="w-full max-w-sm"
          />
          <div className="flex justify-between text-[10px] text-muted-foreground max-w-sm">
            <span>Informal</span>
            <span>Formal</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Switch
            id="use-emojis"
            checked={form.p_use_emojis}
            onCheckedChange={(v) => set("p_use_emojis", v)}
          />
          <Label htmlFor="use-emojis">Usar emojis nas mensagens</Label>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="instructions">Instruções adicionais (opcional)</Label>
          <Textarea
            id="instructions"
            value={form.p_instructions ?? ""}
            onChange={(e) => set("p_instructions", e.target.value || null)}
            placeholder="Regras específicas, frases proibidas, contexto adicional…"
            rows={3}
          />
        </div>
      </SettingsSection>

      {/* ── Canais ── */}
      <SettingsSection
        title="Canais Atendidos"
        description="Selecione em quais canais o agente deve responder."
        icon={<GitBranch className="h-5 w-5" />}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {([
            { key: "p_handles_whatsapp",  label: "WhatsApp" },
            { key: "p_handles_instagram", label: "Instagram DM" },
            { key: "p_handles_facebook",  label: "Facebook DM" },
            { key: "p_handles_comments",  label: "Comentários" },
          ] as const).map(({ key, label }) => (
            <div key={key} className="flex items-center gap-2 p-3 border rounded-lg">
              <Switch
                id={key}
                checked={form[key]}
                onCheckedChange={(v) => set(key, v)}
              />
              <Label htmlFor={key} className="cursor-pointer">{label}</Label>
            </div>
          ))}
        </div>
      </SettingsSection>

      {/* ── Comportamento ── */}
      <SettingsSection
        title="Comportamento"
        description="Defina o que o agente pode ou não fazer automaticamente."
        icon={<Bot className="h-5 w-5" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {([
            { key: "p_behavior_use_knowledge",  label: "Usar base de conhecimento" },
            { key: "p_behavior_collect_data",   label: "Coletar dados do contato" },
            { key: "p_behavior_update_crm",     label: "Atualizar CRM automaticamente" },
            { key: "p_behavior_create_deal",    label: "Criar oportunidades" },
          ] as const).map(({ key, label }) => (
            <div key={key} className="flex items-center gap-3">
              <Switch
                id={key}
                checked={form[key]}
                onCheckedChange={(v) => set(key, v)}
              />
              <Label htmlFor={key} className="cursor-pointer">{label}</Label>
            </div>
          ))}
        </div>
      </SettingsSection>

      {/* ── Handoff ── */}
      <SettingsSection
        title="Transferência para Humano (Handoff)"
        description="Configure quando o agente deve transferir a conversa para um atendente humano."
        icon={<User className="h-5 w-5" />}
      >
        <div className="flex items-center gap-3">
          <Switch
            id="behavior-handoff"
            checked={form.p_behavior_handoff}
            onCheckedChange={(v) => set("p_behavior_handoff", v)}
          />
          <Label htmlFor="behavior-handoff">Habilitar transferência automática</Label>
        </div>

        {form.p_behavior_handoff && (
          <div className="space-y-4 mt-2 pl-4 border-l-2 border-muted">
            <div className="space-y-1.5">
              <Label>Palavras-chave para handoff</Label>
              <div className="flex gap-2">
                <Input
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addKeyword())}
                  placeholder="Digite e pressione Enter…"
                  className="flex-1"
                />
                <Button type="button" variant="outline" size="sm" onClick={addKeyword}>
                  Adicionar
                </Button>
              </div>
              <div className="flex flex-wrap gap-1 mt-1">
                {form.p_handoff_keywords.map((kw) => (
                  <Badge key={kw} variant="secondary" className="gap-1">
                    {kw}
                    <button onClick={() => removeKeyword(kw)} className="hover:text-destructive">
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 max-w-xs">
              <Label htmlFor="handoff-mins">Transferir após inatividade (minutos)</Label>
              <Input
                id="handoff-mins"
                type="number"
                min={0}
                value={form.p_handoff_after_mins ?? ""}
                onChange={(e) =>
                  set("p_handoff_after_mins", e.target.value ? Number(e.target.value) : null)
                }
                placeholder="Ex: 5 (deixe vazio para desabilitar)"
              />
            </div>
          </div>
        )}
      </SettingsSection>

      {/* ── Fora do Horário ── */}
      <SettingsSection
        title="Fora do Horário de Atendimento"
        description="Controle o comportamento do agente quando o horário comercial encerrar."
        icon={<Clock className="h-5 w-5" />}
      >
        <div className="flex items-center gap-3">
          <Switch
            id="respond-outside"
            checked={form.p_respond_outside_hours}
            onCheckedChange={(v) => set("p_respond_outside_hours", v)}
          />
          <Label htmlFor="respond-outside">Responder fora do horário</Label>
        </div>

        {!form.p_respond_outside_hours && (
          <div className="space-y-1.5 mt-2 pl-4 border-l-2 border-muted">
            <Label htmlFor="outside-msg">Mensagem fora do horário</Label>
            <Textarea
              id="outside-msg"
              value={form.p_outside_hours_message ?? ""}
              onChange={(e) => set("p_outside_hours_message", e.target.value || null)}
              placeholder="Ex: Olá! Nosso horário de atendimento é das 9h às 18h…"
              rows={2}
            />
          </div>
        )}
      </SettingsSection>

      {/* ── Salvar ── */}
      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={save.isPending} className="min-w-32">
          {save.isPending ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Salvando…
            </>
          ) : (
            "Salvar configurações"
          )}
        </Button>
      </div>
    </div>
  );
}
