/**
 * BotConfigPage
 *
 * Configuração independente do agente IA por canal e por conta Meta da agência.
 * Cada conta Meta pode ter uma config completa e autossuficiente por canal —
 * não existe aba "Geral" nem herança/override entre canais.
 * Padrão replicado do ChatbotAgentePage do C8 Control.
 *
 * Salva em agency_channel_configs (Banco A) via useMaestriaAgentConfig,
 * filtrando por meta_connection_id da conta Meta selecionada.
 */

import { useState, useEffect, KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Bot, Sparkles, MessageSquare, Target, FileText,
  CheckSquare, Loader2, Save, ChevronDown, ChevronUp, X, Clock, Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMaestriaAgentConfig } from "@/hooks/useMaestriaAgentConfig";
import { useMetaConnections } from "@/hooks/useMetaConnections";
import type {
  AgentTone,
  AgentResponseLength,
  AgentObjective,
  ChannelType,
} from "@/hooks/useMaestriaAgentConfig";

// ─── Tipos ─────────────────────────────────────────────────────────────────────

interface ChannelConfig {
  is_enabled: boolean;
  agent_name: string;
  agent_role: string;
  agent_description: string;
  tone: string;
  formality: number;
  use_emojis: boolean;
  response_length: string;
  objective: string;
  instructions: string;
  behavior_use_knowledge: boolean;
  behavior_collect_data: boolean;
  behavior_create_opportunity: boolean;
  behavior_handoff: boolean;
  handoff_keywords: string[];
  handoff_after_mins: number | "";
  respond_outside_hours: boolean;
  outside_hours_message: string;
}

const CHANNELS: ChannelType[] = [
  "whatsapp",
  "instagram_dm",
  "instagram_comment",
  "facebook_dm",
  "facebook_comment",
];

const CHANNEL_LABELS: Record<ChannelType, string> = {
  whatsapp:          "WhatsApp",
  instagram_dm:      "Instagram DM",
  instagram_comment: "Comentário IG",
  facebook_dm:       "Facebook DM",
  facebook_comment:  "Comentário FB",
};

const CHANNEL_NOTES: Record<ChannelType, string> = {
  whatsapp:
    "Canal: WhatsApp. Seja proativo — antecipe dúvidas e sugira próximos passos.",
  instagram_dm:
    "Canal: Instagram Direct. Seja consultivo — qualifique o lead e guie para a conversão.",
  instagram_comment:
    "Canal: Comentário Instagram. Seja breve e cordial. Nunca compartilhe dados sensíveis.",
  facebook_dm:
    "Canal: Facebook Messenger. Tom amigável e direto.",
  facebook_comment:
    "Canal: Comentário Facebook. Seja breve e cordial. Nunca compartilhe dados sensíveis.",
};

// ─── Defaults por canal ────────────────────────────────────────────────────────

const baseDefault: ChannelConfig = {
  is_enabled: true,
  agent_name: "Assistente",
  agent_role: "Atendimento ao cliente",
  agent_description: "",
  tone: "amigavel",
  formality: 3,
  use_emojis: false,
  response_length: "medio",
  objective: "atendimento",
  instructions: "",
  behavior_use_knowledge: true,
  behavior_collect_data: true,
  behavior_create_opportunity: false,
  behavior_handoff: true,
  handoff_keywords: [],
  handoff_after_mins: "",
  respond_outside_hours: false,
  outside_hours_message: "",
};

const commentDefault: Partial<ChannelConfig> = {
  behavior_collect_data: false,
  behavior_create_opportunity: false,
  tone: "profissional",
  response_length: "curto",
  instructions:
    "Seja reativo — responda apenas o que foi perguntado. Nunca solicite dados pessoais em comentários públicos. Mantenha respostas curtas e cordiais.",
};

const dmDefault: Partial<ChannelConfig> = {
  behavior_collect_data: true,
  behavior_create_opportunity: false,
  objective: "qualificacao",
};

function makeDefaultConfigs(): Record<ChannelType, ChannelConfig> {
  return {
    whatsapp:          { ...baseDefault },
    instagram_dm:      { ...baseDefault, ...dmDefault },
    instagram_comment: { ...baseDefault, ...commentDefault },
    facebook_dm:       { ...baseDefault, ...dmDefault },
    facebook_comment:  { ...baseDefault, ...commentDefault },
  };
}

// ─── Helpers de UI ─────────────────────────────────────────────────────────────

function SectionCard({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: React.ElementType;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
            <Icon className="h-4 w-4 text-primary" />
          </div>
          <div>
            <CardTitle className="text-sm font-semibold">{title}</CardTitle>
            {description && (
              <CardDescription className="text-xs mt-0.5">{description}</CardDescription>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function BehaviorRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-border/50 last:border-0">
      <div className="space-y-0.5">
        <p className="text-sm font-medium text-foreground/90">{label}</p>
        <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} className="mt-0.5 shrink-0" />
    </div>
  );
}

// ─── Gerador de preview do system prompt ──────────────────────────────────────

const toneLabels: Record<string, string> = {
  amigavel:     "amigável",
  profissional: "profissional",
  descontraido: "descontraído",
  tecnico:      "técnico",
};

const formalityLabels = ["", "Muito informal", "Informal", "Neutro", "Formal", "Muito formal"];

const lengthLabels: Record<string, string> = {
  curto: "curto e direto",
  medio: "médio",
  longo: "detalhado",
};

const objectiveLabels: Record<string, string> = {
  atendimento:  "atendimento ao cliente",
  qualificacao: "qualificação de leads",
  vendas:       "vendas",
  agendamento:  "agendamento",
  suporte:      "suporte técnico",
  personalizado: "objetivo personalizado",
};

function buildSystemPromptPreview(cfg: ChannelConfig, channel: ChannelType): string {
  const lines: string[] = [];

  lines.push(
    `Você é ${cfg.agent_name || "{nome}"}${cfg.agent_role ? `, ${cfg.agent_role}` : ""}.`,
  );

  if (cfg.agent_description) {
    lines.push("");
    lines.push(cfg.agent_description);
  }

  lines.push("");
  lines.push(
    `Tom: ${toneLabels[cfg.tone] ?? cfg.tone}. Formalidade: ${
      formalityLabels[cfg.formality] ?? "neutro"
    }. Respostas: ${lengthLabels[cfg.response_length] ?? cfg.response_length}. ${
      cfg.use_emojis ? "Use emojis quando adequado." : "Não use emojis."
    }`,
  );

  lines.push("");
  lines.push(`Objetivo principal: ${objectiveLabels[cfg.objective] ?? cfg.objective}.`);

  if (cfg.instructions.trim()) {
    lines.push("");
    lines.push("Regras específicas:");
    lines.push(cfg.instructions.trim());
  }

  if (cfg.behavior_handoff && cfg.handoff_keywords.length > 0) {
    lines.push("");
    lines.push(
      `Transferir para humano quando o cliente mencionar: ${cfg.handoff_keywords.join(", ")}.`,
    );
  }

  if (cfg.handoff_after_mins) {
    lines.push(
      `Transferir para humano se não houver resposta em ${cfg.handoff_after_mins} minutos.`,
    );
  }

  if (!cfg.respond_outside_hours) {
    lines.push("");
    lines.push("Fora do horário de atendimento: não responder.");
  } else if (cfg.outside_hours_message.trim()) {
    lines.push("");
    lines.push(`Fora do horário, enviar: "${cfg.outside_hours_message.trim()}"`);
  }

  lines.push("");
  lines.push(CHANNEL_NOTES[channel]);

  return lines.join("\n");
}

// ─── ChannelTab ────────────────────────────────────────────────────────────────

interface ChannelTabProps {
  channel: ChannelType;
  cfg: ChannelConfig;
  onChange: (patch: Partial<ChannelConfig>) => void;
}

function ChannelTab({ channel, cfg, onChange }: ChannelTabProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [keywordInput, setKeywordInput] = useState("");

  function set<K extends keyof ChannelConfig>(k: K, v: ChannelConfig[K]) {
    onChange({ [k]: v } as Partial<ChannelConfig>);
  }

  function addKeyword(raw: string) {
    const word = raw.trim().replace(/,$/, "").trim();
    if (!word) return;
    onChange({
      handoff_keywords: cfg.handoff_keywords.includes(word)
        ? cfg.handoff_keywords
        : [...cfg.handoff_keywords, word],
    });
    setKeywordInput("");
  }

  function removeKeyword(kw: string) {
    onChange({ handoff_keywords: cfg.handoff_keywords.filter(k => k !== kw) });
  }

  function handleKeywordKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addKeyword(keywordInput);
    }
  }

  return (
    <div className="space-y-6">

      {/* Toggle: canal ativo */}
      <Card className="border-primary/20">
        <CardContent className="p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold">Este canal está ativo para o bot?</p>
              <p className="text-xs text-muted-foreground">
                Quando desligado, o bot não responde neste canal.
              </p>
            </div>
            <Switch checked={cfg.is_enabled} onCheckedChange={v => set("is_enabled", v)} />
          </div>
        </CardContent>
      </Card>

      {/* Identidade */}
      <SectionCard
        icon={Bot}
        title="Identidade"
        description="Nome e função do agente visíveis nas conversas."
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Nome do agente</Label>
            <Input
              value={cfg.agent_name}
              onChange={e => set("agent_name", e.target.value)}
              placeholder="Ex: Assistente, Ana, Max..."
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Função</Label>
            <Input
              value={cfg.agent_role}
              onChange={e => set("agent_role", e.target.value)}
              placeholder="Ex: Atendimento ao cliente, SDR, Suporte..."
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Descrição / contexto adicional</Label>
            <Textarea
              value={cfg.agent_description}
              onChange={e => set("agent_description", e.target.value)}
              placeholder="Ex: Você trabalha para uma clínica de estética. Nunca confirme valores sem consultar o time."
              rows={3}
              className="resize-none"
            />
          </div>
        </div>
      </SectionCard>

      {/* Personalidade */}
      <SectionCard
        icon={Sparkles}
        title="Personalidade"
        description="Como o agente se comunica com os clientes."
      >
        <div className="space-y-5">
          <div className="space-y-1.5">
            <Label className="text-xs">Tom de voz</Label>
            <Select value={cfg.tone} onValueChange={v => set("tone", v)}>
              <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="amigavel">Amigável</SelectItem>
                <SelectItem value="profissional">Profissional</SelectItem>
                <SelectItem value="descontraido">Descontraído</SelectItem>
                <SelectItem value="tecnico">Técnico</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between">
              <Label className="text-xs">Formalidade</Label>
              <span className="text-xs text-muted-foreground">{formalityLabels[cfg.formality]}</span>
            </div>
            <Slider
              value={[cfg.formality]}
              onValueChange={([v]) => set("formality", v)}
              min={1} max={5} step={1}
              className="w-full"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground/60 px-0.5">
              <span>Informal</span><span>Formal</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Comprimento das respostas</Label>
            <Select value={cfg.response_length} onValueChange={v => set("response_length", v)}>
              <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="curto">Curto e direto</SelectItem>
                <SelectItem value="medio">Médio</SelectItem>
                <SelectItem value="longo">Detalhado</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border/50 bg-secondary/20 px-4 py-3">
            <div>
              <p className="text-sm font-medium">Usar emojis</p>
              <p className="text-xs text-muted-foreground">O agente pode incluir emojis nas respostas</p>
            </div>
            <Switch checked={cfg.use_emojis} onCheckedChange={v => set("use_emojis", v)} />
          </div>
        </div>
      </SectionCard>

      {/* Objetivo */}
      <SectionCard
        icon={Target}
        title="Objetivo principal"
        description="Define o foco padrão do agente nas conversas deste canal."
      >
        <Select value={cfg.objective} onValueChange={v => set("objective", v)}>
          <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="atendimento">Atendimento geral</SelectItem>
            <SelectItem value="qualificacao">Qualificação de leads</SelectItem>
            <SelectItem value="vendas">Vendas</SelectItem>
            <SelectItem value="agendamento">Agendamento</SelectItem>
            <SelectItem value="suporte">Suporte</SelectItem>
            <SelectItem value="personalizado">Personalizado</SelectItem>
          </SelectContent>
        </Select>
      </SectionCard>

      {/* Instruções */}
      <SectionCard
        icon={FileText}
        title="Instruções específicas"
        description="Regras personalizadas para o agente seguir neste canal."
      >
        <Textarea
          value={cfg.instructions}
          onChange={e => set("instructions", e.target.value)}
          placeholder={
            "Ex: Não ofereça descontos sem aprovação.\nSempre pergunte o nome do cliente antes de prosseguir."
          }
          rows={5}
          className="resize-none"
        />
      </SectionCard>

      {/* Comportamentos */}
      <SectionCard
        icon={CheckSquare}
        title="Comportamentos"
        description="O que o agente pode fazer automaticamente neste canal."
      >
        <div>
          <BehaviorRow
            label="Consultar base de conhecimento"
            description="O agente busca informações no Conhecimento antes de responder."
            checked={cfg.behavior_use_knowledge}
            onChange={v => set("behavior_use_knowledge", v)}
          />
          <BehaviorRow
            label="Coletar dados do contato"
            description="O agente solicita nome, telefone e e-mail quando não disponíveis."
            checked={cfg.behavior_collect_data}
            onChange={v => set("behavior_collect_data", v)}
          />
          <BehaviorRow
            label="Criar oportunidade no CRM"
            description="O agente cria uma oportunidade no funil quando identificar interesse de compra."
            checked={cfg.behavior_create_opportunity}
            onChange={v => set("behavior_create_opportunity", v)}
          />
          <BehaviorRow
            label="Transferir para humano"
            description="O agente identifica situações que exigem atendimento humano."
            checked={cfg.behavior_handoff}
            onChange={v => set("behavior_handoff", v)}
          />
        </div>
      </SectionCard>

      {/* Handoff — só mostrar quando behavior_handoff ativo */}
      {cfg.behavior_handoff && (
        <SectionCard
          icon={Users}
          title="Transferência para humano"
          description="Quando e como o agente deve passar o atendimento para um humano."
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Palavras-chave de transferência</Label>
              <p className="text-[11px] text-muted-foreground">
                Pressione Enter ou vírgula para adicionar. Quando o cliente mencionar estas palavras, o agente transferirá o atendimento.
              </p>
              <div className="flex flex-wrap gap-1.5 rounded-md border border-border bg-background px-3 py-2 min-h-[40px]">
                {cfg.handoff_keywords.map(kw => (
                  <span
                    key={kw}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary"
                  >
                    {kw}
                    <button
                      type="button"
                      onClick={() => removeKeyword(kw)}
                      className="ml-0.5 rounded-full hover:bg-primary/20 p-0.5"
                      aria-label={`Remover ${kw}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
                <Input
                  value={keywordInput}
                  onChange={e => setKeywordInput(e.target.value)}
                  onKeyDown={handleKeywordKeyDown}
                  onBlur={() => addKeyword(keywordInput)}
                  placeholder={cfg.handoff_keywords.length === 0 ? "Ex: falar com atendente, reclamação..." : ""}
                  className="h-6 flex-1 min-w-[120px] border-0 bg-transparent px-0 py-0 text-xs shadow-none focus-visible:ring-0 placeholder:text-muted-foreground/60"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Minutos sem resposta humana antes de transferir</Label>
              <Input
                type="number"
                min={1}
                value={cfg.handoff_after_mins}
                onChange={e =>
                  set("handoff_after_mins", e.target.value === "" ? "" : Number(e.target.value))
                }
                placeholder="Ex: 5 (deixe em branco para desativar)"
                className="h-9"
              />
            </div>
          </div>
        </SectionCard>
      )}

      {/* Fora do horário */}
      <SectionCard
        icon={Clock}
        title="Fora do horário"
        description="Como o agente se comporta quando o estabelecimento está fechado."
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-border/50 bg-secondary/20 px-4 py-3">
            <div>
              <p className="text-sm font-medium">Responder fora do horário</p>
              <p className="text-xs text-muted-foreground">
                O agente envia uma mensagem automática quando fora do horário de funcionamento
              </p>
            </div>
            <Switch
              checked={cfg.respond_outside_hours}
              onCheckedChange={v => set("respond_outside_hours", v)}
            />
          </div>

          {!cfg.respond_outside_hours && (
            <div className="space-y-1.5">
              <Label className="text-xs">Mensagem enviada fora do horário</Label>
              <Textarea
                value={cfg.outside_hours_message}
                onChange={e => set("outside_hours_message", e.target.value)}
                placeholder="Ex: Olá! Nosso atendimento funciona de segunda a sexta das 9h às 18h. Retornaremos em breve!"
                rows={3}
                className="resize-none"
              />
            </div>
          )}
        </div>
      </SectionCard>

      {/* Preview do System Prompt */}
      <Card>
        <CardHeader className="pb-3">
          <button
            type="button"
            onClick={() => setPreviewOpen(p => !p)}
            className="flex items-center justify-between w-full text-left"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
                <MessageSquare className="h-4 w-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-sm font-semibold">Preview do System Prompt</CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Como ficará o prompt final para este canal.
                </CardDescription>
              </div>
            </div>
            {previewOpen
              ? <ChevronUp className="h-4 w-4 text-muted-foreground" />
              : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
          </button>
        </CardHeader>
        {previewOpen && (
          <CardContent>
            <pre className="whitespace-pre-wrap rounded-md bg-secondary/40 p-4 text-xs text-foreground/80 leading-relaxed font-mono border border-border/50">
              {buildSystemPromptPreview(cfg, channel)}
            </pre>
          </CardContent>
        )}
      </Card>

    </div>
  );
}

// ─── Página principal ──────────────────────────────────────────────────────────

export function BotConfigPage() {
  const [searchParams] = useSearchParams();
  const connParam = searchParams.get("conn");
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(connParam || null);

  const { connections, isLoading: connectionsLoading } = useMetaConnections();
  // Filtrar apenas conexões da agência (sem cliente vinculado) e ativas
  const agencyConnections = connections.filter(c => !c.client_id && c.status === "active");

  const { channelConfigs, saveChannel, loading } = useMaestriaAgentConfig(selectedConnectionId);

  const [configs, setConfigs] = useState<Record<ChannelType, ChannelConfig>>(makeDefaultConfigs);
  const [activeTab, setActiveTab] = useState<ChannelType>("whatsapp");
  const [loaded, setLoaded] = useState(false);

  // ── Resetar estado ao trocar conta Meta selecionada ────────────────────────
  useEffect(() => {
    setLoaded(false);
    setConfigs(makeDefaultConfigs());
  }, [selectedConnectionId]);

  // ── Carregar dados: merge de cada config remota sobre o default do canal ────
  useEffect(() => {
    if (loading || loaded) return;
    if (!selectedConnectionId) return;

    const defaults = makeDefaultConfigs();
    const byType = new Map(channelConfigs.map(c => [c.channel_type, c]));

    setConfigs(prev => {
      const next = { ...prev };
      for (const ch of CHANNELS) {
        const r = byType.get(ch);
        if (!r) continue;
        next[ch] = {
          ...defaults[ch],
          is_enabled:                  r.is_enabled ?? defaults[ch].is_enabled,
          agent_name:                  r.agent_name ?? "",
          agent_role:                  r.agent_role ?? "",
          agent_description:           r.agent_description ?? "",
          tone:                        r.tone ?? defaults[ch].tone,
          formality:                   Number(r.formality) || defaults[ch].formality,
          use_emojis:                  r.use_emojis ?? defaults[ch].use_emojis,
          response_length:             r.response_length ?? defaults[ch].response_length,
          objective:                   r.objective ?? defaults[ch].objective,
          instructions:                r.instructions ?? "",
          behavior_use_knowledge:      r.behavior_use_knowledge ?? defaults[ch].behavior_use_knowledge,
          behavior_collect_data:       r.behavior_collect_data ?? defaults[ch].behavior_collect_data,
          behavior_create_opportunity: r.behavior_create_opportunity ?? defaults[ch].behavior_create_opportunity,
          behavior_handoff:            r.behavior_handoff ?? defaults[ch].behavior_handoff,
          handoff_keywords:            r.handoff_keywords ?? [],
          handoff_after_mins:          r.handoff_after_mins != null ? Number(r.handoff_after_mins) : "",
          respond_outside_hours:       r.respond_outside_hours ?? defaults[ch].respond_outside_hours,
          outside_hours_message:       r.outside_hours_message ?? "",
        };
      }
      return next;
    });

    setLoaded(true);
  }, [channelConfigs, loading, loaded, selectedConnectionId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Atualizar uma config de canal ──────────────────────────────────────────
  function patchChannel(ch: ChannelType, patch: Partial<ChannelConfig>) {
    setConfigs(prev => ({ ...prev, [ch]: { ...prev[ch], ...patch } }));
  }

  // ── Salvar todos os canais em paralelo ──────────────────────────────────────
  async function handleSave() {
    if (!selectedConnectionId) return;
    try {
      await Promise.all(
        CHANNELS.map(ch =>
          saveChannel.mutateAsync({
            channel_type:                ch,
            meta_connection_id:          selectedConnectionId,
            is_enabled:                  configs[ch].is_enabled,
            agent_name:                  configs[ch].agent_name,
            agent_role:                  configs[ch].agent_role,
            agent_description:           configs[ch].agent_description || null,
            tone:                        configs[ch].tone as AgentTone,
            formality:                   String(configs[ch].formality),
            use_emojis:                   configs[ch].use_emojis,
            response_length:             configs[ch].response_length as AgentResponseLength,
            objective:                   configs[ch].objective as AgentObjective,
            instructions:                configs[ch].instructions || null,
            behavior_use_knowledge:      configs[ch].behavior_use_knowledge,
            behavior_collect_data:       configs[ch].behavior_collect_data,
            behavior_create_opportunity: configs[ch].behavior_create_opportunity,
            behavior_handoff:            configs[ch].behavior_handoff,
            handoff_keywords:            configs[ch].handoff_keywords,
            handoff_after_mins:          configs[ch].handoff_after_mins === "" ? null : Number(configs[ch].handoff_after_mins),
            respond_outside_hours:       configs[ch].respond_outside_hours,
            outside_hours_message:       configs[ch].outside_hours_message || null,
          })
        )
      );
      toast.success("Configurações salvas com sucesso!");
    } catch (e: unknown) {
      toast.error("Erro ao salvar: " + ((e as Error)?.message ?? "erro desconhecido"));
    }
  }

  const isSaving = saveChannel.isPending;

  // ── Label de exibição de uma conexão Meta ──────────────────────────────────
  function connectionLabel(c: (typeof agencyConnections)[number]): string {
    if (c.display_name) return c.display_name;
    const detail =
      c.instagram_username ??
      c.facebook_page_name ??
      c.whatsapp_display_phone_number ??
      c.id;
    return `${c.provider} — ${detail}`;
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Configurações do Bot</h2>
        <p className="text-sm text-muted-foreground">
          Configure como seu assistente se comporta em cada canal por conta Meta.
        </p>
      </div>

      {/* Seleção de conta Meta da agência */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold">Conta Meta</CardTitle>
          <CardDescription className="text-xs">
            Selecione a conta para configurar o bot por canal.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {connectionsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando contas...
            </div>
          ) : agencyConnections.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma conexão ativa. Configure suas contas Meta em{" "}
              <span className="font-medium">Configurações &gt; Integrações</span>.
            </p>
          ) : (
            <Select
              value={selectedConnectionId ?? ""}
              onValueChange={v => setSelectedConnectionId(v || null)}
            >
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="Selecione uma conta Meta para configurar o bot" />
              </SelectTrigger>
              <SelectContent>
                {agencyConnections.map(c => (
                  <SelectItem key={c.id} value={c.id}>
                    {connectionLabel(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </CardContent>
      </Card>

      {/* Tabs de canal — só mostrar quando há conexão selecionada */}
      {selectedConnectionId ? (
        <>
          <Tabs value={activeTab} onValueChange={v => setActiveTab(v as ChannelType)}>
            <TabsList className="grid w-full grid-cols-5">
              {CHANNELS.map(ch => (
                <TabsTrigger key={ch} value={ch}>
                  {CHANNEL_LABELS[ch]}
                </TabsTrigger>
              ))}
            </TabsList>

            {CHANNELS.map(ch => (
              <TabsContent key={ch} value={ch} className="space-y-6 mt-6">
                <ChannelTab
                  channel={ch}
                  cfg={configs[ch]}
                  onChange={patch => patchChannel(ch, patch)}
                />
              </TabsContent>
            ))}
          </Tabs>

          {/* Rodapé — salvar */}
          <div className="flex justify-end pt-2 pb-6">
            <Button
              onClick={handleSave}
              disabled={isSaving || !loaded || !selectedConnectionId}
              className="gap-2"
            >
              {isSaving
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <Save className="h-4 w-4" />}
              Salvar configurações
            </Button>
          </div>
        </>
      ) : (
        <Card className="border-dashed">
          <CardContent className="flex items-center justify-center py-12 text-sm text-muted-foreground">
            Selecione uma conta Meta acima para configurar o bot por canal.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
