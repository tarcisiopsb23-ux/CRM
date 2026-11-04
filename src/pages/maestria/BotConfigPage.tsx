/**
 * BotConfigPage
 *
 * Configurações do agente IA da agência.
 * Aba "Geral" → agency_bot_configs (config base)
 * Abas por canal → agency_channel_configs (overrides)
 */

import { useState, useEffect } from "react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  Clock,
  X,
  Loader2,
} from "lucide-react";
import type {
  AgentTone,
  AgentResponseLength,
  AgentObjective,
  AgencyBotConfigInput,
  AgencyChannelConfigInput,
  ChannelType,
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

const CHANNEL_TABS: { value: ChannelType; label: string }[] = [
  { value: "whatsapp",           label: "WhatsApp" },
  { value: "instagram_dm",       label: "Instagram DM" },
  { value: "instagram_comment",  label: "Instagram Comentários" },
  { value: "facebook_dm",        label: "Facebook DM" },
  { value: "facebook_comment",   label: "Facebook Comentários" },
];

// ── Defaults ───────────────────────────────────────────────────────────────────

const DEFAULT_BASE: AgencyBotConfigInput = {
  agent_name:               "Assistente",
  agent_role:               "Atendente virtual",
  agent_description:        null,
  tone:                     "profissional",
  formality:                "70",
  use_emojis:               false,
  response_length:          "medio",
  objective:                "atendimento",
  instructions:             null,
  behavior_use_knowledge:   true,
  behavior_collect_data:    true,
  behavior_handoff:         true,
  handoff_keywords:         [],
  handoff_after_mins:       5,
  is_active:                false,
  auto_assign:              false,
  fallback_assign_after_mins: 2,
};

// ── General tab ───────────────────────────────────────────────────────────────

function GeneralTab() {
  const { config, loading, save } = useMaestriaAgentConfig();
  const [form, setForm] = useState<AgencyBotConfigInput>(DEFAULT_BASE);
  const [kwInput, setKwInput] = useState("");

  useEffect(() => {
    if (config) {
      setForm({
        agent_name:               config.agent_name,
        agent_role:               config.agent_role,
        agent_description:        config.agent_description,
        tone:                     config.tone,
        formality:                config.formality,
        use_emojis:               config.use_emojis,
        response_length:          config.response_length,
        objective:                config.objective,
        instructions:             config.instructions,
        behavior_use_knowledge:   config.behavior_use_knowledge,
        behavior_collect_data:    config.behavior_collect_data,
        behavior_handoff:         config.behavior_handoff,
        handoff_keywords:         config.handoff_keywords ?? [],
        handoff_after_mins:       config.handoff_after_mins,
        is_active:                config.is_active,
        auto_assign:              config.auto_assign,
        fallback_assign_after_mins: config.fallback_assign_after_mins,
      });
    }
  }, [config]);

  function set<K extends keyof AgencyBotConfigInput>(key: K, value: AgencyBotConfigInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const keywords = (form.handoff_keywords as string[]) ?? [];

  function addKeyword() {
    const kw = kwInput.trim();
    if (!kw || keywords.includes(kw)) return;
    set("handoff_keywords", [...keywords, kw]);
    setKwInput("");
  }

  function removeKeyword(kw: string) {
    set("handoff_keywords", keywords.filter((k) => k !== kw));
  }

  async function handleSave() {
    try {
      await save.mutateAsync(form);
      toast.success("Configurações gerais salvas.");
    } catch (err: any) {
      toast.error(`Erro ao salvar: ${err?.message ?? "Tente novamente."}`);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const formality = Number(form.formality ?? 70);

  return (
    <div className="space-y-6 mt-4">
      {/* Status */}
      <SettingsSection
        title="Status do Bot"
        description="Ative ou desative o agente IA para todos os canais."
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
            checked={form.is_active ?? false}
            onCheckedChange={(v) => set("is_active", v)}
          />
        </div>
      </SettingsSection>

      {/* Identidade */}
      <SettingsSection
        title="Identidade do Agente"
        description="Nome e papel que o agente assume nas conversas."
        icon={<User className="h-5 w-5" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Nome do agente</Label>
            <Input
              value={form.agent_name ?? ""}
              onChange={(e) => set("agent_name", e.target.value)}
              placeholder="Ex: Sofia"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Função / papel</Label>
            <Input
              value={form.agent_role ?? ""}
              onChange={(e) => set("agent_role", e.target.value)}
              placeholder="Ex: Atendente virtual"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Descrição (opcional)</Label>
          <Textarea
            value={form.agent_description ?? ""}
            onChange={(e) => set("agent_description", e.target.value || null)}
            placeholder="Breve descrição do agente para contexto da IA…"
            rows={2}
          />
        </div>
      </SettingsSection>

      {/* Personalidade */}
      <SettingsSection
        title="Personalidade"
        description="Tom, formalidade e estilo de comunicação padrão."
        icon={<Palette className="h-5 w-5" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label>Tom de voz</Label>
            <Select
              value={form.tone ?? "profissional"}
              onValueChange={(v) => set("tone", v as AgentTone)}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {TONE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Tamanho das respostas</Label>
            <Select
              value={form.response_length ?? "medio"}
              onValueChange={(v) => set("response_length", v as AgentResponseLength)}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {LENGTH_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Objetivo principal</Label>
            <Select
              value={form.objective ?? "atendimento"}
              onValueChange={(v) => set("objective", v as AgentObjective)}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {OBJECTIVE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Formalidade ({formality}%)</Label>
          <Slider
            min={0}
            max={100}
            step={5}
            value={[formality]}
            onValueChange={([v]) => set("formality", String(v))}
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
            checked={form.use_emojis ?? false}
            onCheckedChange={(v) => set("use_emojis", v)}
          />
          <Label htmlFor="use-emojis">Usar emojis nas mensagens</Label>
        </div>

        <div className="space-y-1.5">
          <Label>Instruções adicionais (opcional)</Label>
          <Textarea
            value={form.instructions ?? ""}
            onChange={(e) => set("instructions", e.target.value || null)}
            placeholder="Regras específicas, frases proibidas, contexto adicional…"
            rows={3}
          />
        </div>
      </SettingsSection>

      {/* Comportamento */}
      <SettingsSection
        title="Comportamento"
        description="Defina o que o agente pode ou não fazer automaticamente."
        icon={<Bot className="h-5 w-5" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {([
            { key: "behavior_use_knowledge", label: "Usar base de conhecimento" },
            { key: "behavior_collect_data",  label: "Coletar dados do contato" },
          ] as const).map(({ key, label }) => (
            <div key={key} className="flex items-center gap-3">
              <Switch
                id={key}
                checked={(form[key] as boolean) ?? false}
                onCheckedChange={(v) => set(key, v)}
              />
              <Label htmlFor={key} className="cursor-pointer">{label}</Label>
            </div>
          ))}
        </div>
      </SettingsSection>

      {/* Handoff */}
      <SettingsSection
        title="Transferência para Humano (Handoff)"
        description="Configure quando o agente deve transferir a conversa para um atendente humano."
        icon={<User className="h-5 w-5" />}
      >
        <div className="flex items-center gap-3">
          <Switch
            id="behavior-handoff"
            checked={form.behavior_handoff ?? true}
            onCheckedChange={(v) => set("behavior_handoff", v)}
          />
          <Label htmlFor="behavior-handoff">Habilitar transferência automática</Label>
        </div>

        {form.behavior_handoff && (
          <div className="space-y-4 mt-2 pl-4 border-l-2 border-muted">
            <div className="space-y-1.5">
              <Label>Palavras-chave para handoff</Label>
              <div className="flex gap-2">
                <Input
                  value={kwInput}
                  onChange={(e) => setKwInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addKeyword())}
                  placeholder="Digite e pressione Enter…"
                  className="flex-1"
                />
                <Button type="button" variant="outline" size="sm" onClick={addKeyword}>
                  Adicionar
                </Button>
              </div>
              <div className="flex flex-wrap gap-1 mt-1">
                {keywords.map((kw) => (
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
              <Label>Transferir após inatividade (minutos)</Label>
              <Input
                type="number"
                min={0}
                value={form.handoff_after_mins ?? ""}
                onChange={(e) =>
                  set("handoff_after_mins", e.target.value ? Number(e.target.value) : 5)
                }
                placeholder="Ex: 5"
              />
            </div>
          </div>
        )}
      </SettingsSection>

      {/* Fora do Horário */}
      <SettingsSection
        title="Auto-atribuição após Handoff"
        description="Atribua automaticamente a conversa a um atendente após o handoff."
        icon={<Clock className="h-5 w-5" />}
      >
        <div className="flex items-center gap-3">
          <Switch
            id="auto-assign"
            checked={form.auto_assign ?? false}
            onCheckedChange={(v) => set("auto_assign", v)}
          />
          <Label htmlFor="auto-assign">Atribuir automaticamente</Label>
        </div>

        {form.auto_assign && (
          <div className="space-y-1.5 mt-2 pl-4 border-l-2 border-muted max-w-xs">
            <Label>Atribuir após (minutos)</Label>
            <Input
              type="number"
              min={0}
              value={form.fallback_assign_after_mins ?? ""}
              onChange={(e) =>
                set("fallback_assign_after_mins", e.target.value ? Number(e.target.value) : 2)
              }
              placeholder="Ex: 2"
            />
          </div>
        )}
      </SettingsSection>

      {/* Salvar */}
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

// ── Channel override tab ───────────────────────────────────────────────────────

function ChannelTab({ channel }: { channel: ChannelType }) {
  const { channelConfigs, saveChannel, loading } = useMaestriaAgentConfig();

  // Find the existing override for this channel
  const existing = channelConfigs.find((c) => c.channel_type === channel);

  const [isEnabled, setIsEnabled] = useState(true);
  const [agentName, setAgentName] = useState("");
  const [tone, setTone] = useState<AgentTone | "">("");
  const [objective, setObjective] = useState<AgentObjective | "">("");
  const [instructions, setInstructions] = useState("");
  const [behaviorHandoff, setBehaviorHandoff] = useState<boolean | null>(null);

  // Sync state when channelConfigs loads — avoids flash of empty form
  useEffect(() => {
    if (!loading) {
      setIsEnabled(existing?.is_enabled ?? true);
      setAgentName(existing?.agent_name ?? "");
      setTone(existing?.tone ?? "");
      setObjective(existing?.objective ?? "");
      setInstructions(existing?.instructions ?? "");
      setBehaviorHandoff(existing?.behavior_handoff ?? null);
    }
  }, [loading, existing?.is_enabled, existing?.agent_name, existing?.tone, existing?.objective, existing?.instructions, existing?.behavior_handoff]);

  async function handleSave() {
    const payload: AgencyChannelConfigInput = {
      channel_type:       channel,
      is_enabled:         isEnabled,
      agent_name:         agentName || null,
      tone:               (tone as AgentTone) || null,
      objective:          (objective as AgentObjective) || null,
      instructions:       instructions || null,
      behavior_handoff:   behaviorHandoff,
    };

    try {
      await saveChannel.mutateAsync(payload);
      toast.success("Configurações do canal salvas.");
    } catch (err: any) {
      toast.error(`Erro ao salvar: ${err?.message ?? "Tente novamente."}`);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[200px]">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 mt-4">
      <SettingsSection
        title="Canal"
        description="Campos em branco herdam a configuração da aba Geral."
        icon={<Bot className="h-5 w-5" />}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Canal Habilitado</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Quando desabilitado, o agente não responde neste canal.
            </p>
          </div>
          <Switch checked={isEnabled} onCheckedChange={setIsEnabled} />
        </div>
      </SettingsSection>

      <SettingsSection
        title="Override de Identidade"
        description="Nome do agente específico para este canal (opcional)."
        icon={<User className="h-5 w-5" />}
      >
        <div className="space-y-1.5 max-w-sm">
          <Label>Nome do agente</Label>
          <Input
            value={agentName}
            onChange={(e) => setAgentName(e.target.value)}
            placeholder="Herda da config Geral…"
          />
        </div>
      </SettingsSection>

      <SettingsSection
        title="Override de Personalidade"
        description="Tom e objetivo específicos para este canal (opcional)."
        icon={<Palette className="h-5 w-5" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
          <div className="space-y-1.5">
            <Label>Tom de voz</Label>
            <Select
              value={tone || "__inherit__"}
              onValueChange={(v) => setTone(v === "__inherit__" ? "" : v as AgentTone)}
            >
              <SelectTrigger><SelectValue placeholder="Herda do Geral…" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__inherit__">— Herdar do Geral —</SelectItem>
                {TONE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Objetivo</Label>
            <Select
              value={objective || "__inherit__"}
              onValueChange={(v) => setObjective(v === "__inherit__" ? "" : v as AgentObjective)}
            >
              <SelectTrigger><SelectValue placeholder="Herda do Geral…" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__inherit__">— Herdar do Geral —</SelectItem>
                {OBJECTIVE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Instruções adicionais (opcional)</Label>
          <Textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={3}
            placeholder="Instruções específicas para este canal…"
          />
        </div>
      </SettingsSection>

      <SettingsSection
        title="Override de Handoff"
        description="Controle de handoff específico para este canal."
        icon={<User className="h-5 w-5" />}
      >
        <div className="flex items-center gap-4">
          <Button
            variant={behaviorHandoff === null ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setBehaviorHandoff(null)}
          >
            Herdar do Geral
          </Button>
          <Button
            variant={behaviorHandoff === true ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setBehaviorHandoff(true)}
          >
            Sempre ativo
          </Button>
          <Button
            variant={behaviorHandoff === false ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setBehaviorHandoff(false)}
          >
            Sempre inativo
          </Button>
        </div>
      </SettingsSection>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saveChannel.isPending} className="min-w-32">
          {saveChannel.isPending ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Salvando…
            </>
          ) : (
            "Salvar canal"
          )}
        </Button>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function BotConfigPage() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Configurações do Bot</h2>
        <p className="text-sm text-muted-foreground">
          Configure o agente de IA para os canais da agência. As abas por canal permitem
          overrides — campos vazios herdam da aba Geral.
        </p>
      </div>

      <Tabs defaultValue="geral">
        <TabsList className="flex-wrap h-auto gap-1">
          <TabsTrigger value="geral">Geral</TabsTrigger>
          {CHANNEL_TABS.map((ch) => (
            <TabsTrigger key={ch.value} value={ch.value}>{ch.label}</TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="geral">
          <GeneralTab />
        </TabsContent>

        {CHANNEL_TABS.map((ch) => (
          <TabsContent key={ch.value} value={ch.value}>
            <ChannelTab key={ch.value} channel={ch.value} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
