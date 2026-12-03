import { useState, useRef, useEffect } from "react";
import {
  MessageCircle, Bot, Users, Search, Send, Clock, ShieldAlert, Sparkles,
  Calendar, FileText, Plus, X, Tag, Phone, Mail, Building, Briefcase,
  TrendingUp, AlertTriangle, CheckCircle, EyeOff, ArrowRight, UserCheck,
  FileSignature, DollarSign, Zap, Compass,
  Play, BarChart2, Info
} from "lucide-react";

import {
  useOmnichannelInbox,
  Conversation,
  Message,
  InboxFilters,
} from "@/hooks/useOmnichannelInbox";
import { useClientConversationKpis } from "@/hooks/useClientConversationKpis";
import { useLeadIntelligence } from "@/hooks/useLeadIntelligence";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";

// Recharts for Dashboard Analytics
import {
  AreaChart, Area, CartesianGrid, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer, Legend
} from "recharts";

// Folders shown in the sidebar (purely UI navigation — mapped to real filters below)
const INBOX_FOLDERS = [
  "Minhas Conversas",
  "Não Lidas",
  "Urgentes",
  "Inbox Geral",
  "Finalizadas"
];

// ── helpers ───────────────────────────────────────────────────────────────────

/** Maps a sidebar folder name to InboxFilters for useOmnichannelInbox */
function folderToFilters(folder: string, userId: string | null): Partial<InboxFilters> {
  switch (folder) {
    case "Minhas Conversas":
      return { assignedToMe: true };
    case "Não Lidas":
      return {};
    case "Urgentes":
      return { status: "waiting_human" };
    case "Finalizadas":
      return { status: "resolved" };
    case "Inbox Geral":
    default:
      return {};
  }
}

/** Map real channel_type to display label */
function channelLabel(channelType: string): string {
  switch (channelType) {
    case "whatsapp":         return "WhatsApp";
    case "instagram_dm":     return "Instagram";
    case "instagram_comment":return "Instagram";
    case "facebook_dm":      return "Facebook";
    case "facebook_comment": return "Facebook";
    default:                 return channelType;
  }
}

/** Map real channel_type to colour classes */
function channelColorClass(_channelType: string): string {
  return "text-muted-foreground bg-muted";
}

/** Map real conversation status to a readable label */
function statusLabel(status: string): string {
  switch (status) {
    case "open":           return "Aberta";
    case "bot_active":     return "Agente IA";
    case "waiting_human":  return "Aguardando";
    case "human_active":   return "Em Atendimento";
    case "resolved":       return "Resolvida";
    case "closed":         return "Fechada";
    default:               return status;
  }
}

/** Derive a preview text from the last message or status */
function conversationPreview(conv: Conversation): string {
  return conv.last_message_preview ?? statusLabel(conv.status);
}

export default function WhatsApp() {
  const { profile, organizationId } = useAuth();
  // Na área interna, o usuário é um agente — não um cliente externo.
  // KPIs são carregados sem filtro de cliente (mostra toda a organização).
  const clientId: string | null = null;

  // ── Inbox real ──────────────────────────────────────────────────────────────
  const {
    conversations,
    conversationsLoading,
    filters,
    setFilters,
    activeConversationId,
    setActiveConversation,
    activeConversation,
    messages,
    messagesLoading,
    hasMoreMessages,
    loadMoreMessages,
    sendMessage,
    sendingMessage,
    myStatus,
    setMyStatus,
    assignConversation,
    transferConversation: transferConvReal,
    resolveConversation,
    toggleBotForConversation,
    unreadCount,
    waitingCount,
  } = useOmnichannelInbox({
    clientId: null,
    orgId: organizationId,
    userId: profile?.id ?? null,
    slug: "",
    agencyMode: true,
  });

  // ── KPIs reais ──────────────────────────────────────────────────────────────
  const { trend: trendData, totals: kpiTotals, byAgent, isLoading: kpisLoading } =
    useClientConversationKpis(organizationId ?? undefined, clientId ?? undefined);

  // ── UI state ────────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab]       = useState<"inbox" | "supervision" | "ia">("inbox");
  const [activeFolder, setActiveFolder] = useState<string>("Minhas Conversas");
  const [searchQuery, setSearchQuery]   = useState<string>("");
  // Channel kept as local page state so that folder changes don't clobber it
  const [channelFilter, setChannelFilter] = useState<InboxFilters["channel"] | null>(null);
  const [msgInput, setMsgInput]         = useState("");
  const [isIntelligenceOpen, setIsIntelligenceOpen] = useState(false);

  // Notas internas por conversa (frontend-only, armazenadas na sessão)
  const [internalNotes, setInternalNotes] = useState<
    Record<string, { id: string; text: string; createdAt: string }[]>
  >({});
  const [noteInput, setNoteInput] = useState("");

  // Transfer modal state
  const [isTransferOpen,  setIsTransferOpen]  = useState(false);
  const [transferTarget,  setTransferTarget]  = useState("");
  const [transferReason,  setTransferReason]  = useState("");

  // Distribution rule (UI-only toggle, informative)
  const [distributionRule, setDistributionRule] = useState<string>("Round Robin");

  const scrollRef = useRef<HTMLDivElement>(null);

  // Check role-based folder visibility
  const canSeeInboxGeral = ["owner", "admin", "manager", "supervisor"].includes(profile?.role || "");
  const visibleFolders = INBOX_FOLDERS.filter(folder => {
    if (folder === "Inbox Geral") return canSeeInboxGeral;
    return true;
  });

  // Sync folder + channel → filters
  useEffect(() => {
    const userId = profile?.id ?? null;
    const partial = folderToFilters(activeFolder, userId);
    setFilters({
      ...partial,
      search:  searchQuery || undefined,
      channel: channelFilter ?? undefined,
    });
  }, [activeFolder, searchQuery, channelFilter, profile?.id]);

  // Guard: if current folder is Inbox Geral and user lost permission
  useEffect(() => {
    if (activeFolder === "Inbox Geral" && !canSeeInboxGeral) {
      setActiveFolder("Minhas Conversas");
    } else if (!INBOX_FOLDERS.includes(activeFolder)) {
      setActiveFolder("Minhas Conversas");
    }
  }, [activeFolder, canSeeInboxGeral]);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, activeConversationId]);

  // Conversations with bot_active = true go to the IA tab
  const iaConversations = conversations.filter(c => c.bot_active && c.status !== "resolved" && c.status !== "closed");

  // Lead Intelligence — uses real phone to lookup CRM client
  // TODO(tech-debt): Message[] from useOmnichannelInbox is not compatible with
  // TimelineItem[] expected by useLeadIntelligence. Until a type adapter is built,
  // timeline is passed as empty and the Engajamento dimension (0/40) is always zero.
  // Tracked: conversas-mock-removal-review.md issue #4
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const intelligence = useLeadIntelligence(activeConversation?.contact_phone, [] as any);

  // ── Actions ─────────────────────────────────────────────────────────────────

  const handleSend = () => {
    if (!msgInput.trim() || !activeConversationId) return;
    sendMessage({ conversationId: activeConversationId, content: msgInput });
    setMsgInput("");
  };

  const handleAssignAgent = async (agentId: string | null) => {
    if (!activeConversationId) return;
    if (!agentId) return;
    try {
      await assignConversation(activeConversationId, agentId);
      toast.success("Conversa atribuída.");
    } catch {
      toast.error("Erro ao atribuir conversa.");
    }
  };

  const handleTransfer = async () => {
    if (!activeConversationId || !transferTarget) {
      toast.error("Selecione o destinatário.");
      return;
    }
    try {
      await transferConvReal(activeConversationId, transferTarget, transferReason || undefined);
      setIsTransferOpen(false);
      setTransferReason("");
      toast.success("Conversa transferida.");
    } catch {
      toast.error("Erro ao transferir conversa.");
    }
  };

  const handleResolve = async () => {
    if (!activeConversationId) return;
    try {
      await resolveConversation(activeConversationId);
      toast.success("Conversa resolvida.");
    } catch {
      toast.error("Erro ao resolver conversa.");
    }
  };

  // ── Render helpers ───────────────────────────────────────────────────────────

  /** Render a single message bubble */
  function renderMessage(msg: Message, idx: number) {
    const isInbound  = msg.direction === "inbound";
    const isInternal = msg.is_internal;

    let bubbleBg   = isInbound ? "bg-muted text-foreground" : "bg-primary text-primary-foreground";
    let bubbleAlign = isInbound ? "justify-start" : "justify-end";
    let borderStyle = "";

    if (isInternal) {
      bubbleBg    = "bg-muted/60 text-foreground";
      borderStyle = "border border-border/40";
    }

    const senderDisplay = msg.sender_name ?? (isInbound ? "Contato" : "Atendente");

    return (
      <div key={msg.id ?? idx} className={`flex ${bubbleAlign}`}>
        <div className={`max-w-md rounded-lg p-3.5 ${bubbleBg} ${borderStyle} shadow-sm space-y-1`}>
          <div className="flex items-center justify-between gap-6">
            <span className={`text-[10px] font-bold uppercase ${
              isInternal ? "text-muted-foreground"
              : isInbound ? "text-muted-foreground"
              : "text-primary-foreground/80"
            }`}>
              {senderDisplay}
              {msg.sender_type === "bot" && (
                <span className="ml-1 opacity-60">(IA)</span>
              )}
              {isInternal && (
                <span className="ml-1 opacity-70">[interno]</span>
              )}
            </span>
            <span className="text-[9px] opacity-40 font-mono">
              {new Date(msg.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
            </span>
          </div>

          {msg.content && (
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
          )}

          {msg.media_url && (
            <div className="mt-2 p-2 rounded bg-background/50 border border-border flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 overflow-hidden">
                <FileText className="h-4 w-4 text-indigo-500 shrink-0" />
                <span className="text-xs truncate text-foreground">
                  {msg.media_caption ?? msg.media_url.split("/").pop() ?? "Arquivo"}
                </span>
              </div>
              <a
                href={msg.media_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Baixar
              </a>
            </div>
          )}

          {isInternal && (
            <div className="mt-1.5 pt-1.5 border-t border-yellow-400/10 flex items-center gap-1 text-[9px] text-yellow-600 dark:text-yellow-400 opacity-85">
              <EyeOff className="h-3 w-3" />
              <span>Nota interna (invisível ao cliente)</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  /** Shared conversation list item */
  function renderConversationItem(conv: Conversation) {
    const isSelected  = conv.id === activeConversationId;
    const chanColor   = channelColorClass(conv.channel_type);
    const preview     = conversationPreview(conv);
    const displayName = conv.contact_name ?? conv.contact_phone ?? "Contato";
    const timeLabel   = conv.last_message_at
      ? new Date(conv.last_message_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
      : "";

    return (
      <div
        key={conv.id}
        onClick={() => setActiveConversation(conv.id)}
        className={`p-3.5 cursor-pointer transition-colors flex gap-3 ${isSelected ? "bg-muted border-l-4 border-primary" : "hover:bg-muted/30"}`}
      >
        <div className="relative shrink-0">
          <Avatar className="h-10 w-10 border border-border">
            {conv.contact_avatar ? (
              <img src={conv.contact_avatar} alt={displayName} className="h-full w-full object-cover rounded-full" />
            ) : (
              <AvatarFallback className="bg-muted text-foreground text-xs font-bold uppercase">
                {displayName.substring(0, 2)}
              </AvatarFallback>
            )}
          </Avatar>
          <span className={`absolute -bottom-1 -right-1 p-0.5 rounded-full border border-background ${chanColor}`}>
            <MessageCircle className="h-3.5 w-3.5" />
          </span>
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-foreground truncate max-w-[120px]">{displayName}</span>
            <span className="text-xs text-muted-foreground">{timeLabel}</span>
          </div>

          <p className="text-xs text-muted-foreground truncate">{preview}</p>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 font-bold text-muted-foreground">
                {conv.bot_active ? "IA" : conv.assigned_agent_id ? "Atribuído" : "Fila"}
              </Badge>
              <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 font-bold text-muted-foreground">
                {channelLabel(conv.channel_type)}
              </Badge>
            </div>
            <div className="flex items-center gap-1">
              {conv.unread_count > 0 && (
                <span className="h-4.5 min-w-[18px] px-1 rounded-full bg-primary text-[10px] font-bold text-primary-foreground flex items-center justify-center">
                  {conv.unread_count}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /** Chat panel — shared between inbox and IA tabs */
  function renderChatPanel(conv: Conversation) {
    const displayName = conv.contact_name ?? conv.contact_phone ?? "Contato";

    return (
      <>
        {/* Chat Header */}
        <div className="px-6 py-3.5 border-b border-border bg-card/45 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <Avatar className="h-10 w-10 border border-border">
              {conv.contact_avatar ? (
                <img src={conv.contact_avatar} alt={displayName} className="h-full w-full object-cover rounded-full" />
              ) : (
                <AvatarFallback className="bg-muted text-foreground font-bold text-xs">
                  {displayName.substring(0, 2).toUpperCase()}
                </AvatarFallback>
              )}
            </Avatar>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-foreground">{displayName}</h2>
                <Badge variant="outline" className="text-[9px] px-1.5 h-4">
                  {statusLabel(conv.status)}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5" /> {conv.contact_phone ?? "—"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Bot toggle */}
            <div className="flex items-center gap-1.5 border border-border rounded px-2.5 py-1">
              <Bot className="h-3.5 w-3.5 text-indigo-500" />
              <span className="text-xs text-muted-foreground">Bot</span>
              <Switch
                checked={conv.bot_active}
                onCheckedChange={v => toggleBotForConversation(conv.id, v)}
                className="scale-75"
              />
            </div>

            {/* Transfer */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsTransferOpen(true)}
              className="text-xs font-semibold h-8"
            >
              Transferir
            </Button>

            {/* Lead Intelligence */}
            <Button
              onClick={() => setIsIntelligenceOpen(true)}
              variant="outline"
              size="sm"
              className="gap-1.5 font-semibold text-xs h-8"
            >
              <UserCheck className="h-4 w-4" />
              Lead Intelligence
            </Button>

            {/* Resolve */}
            {conv.status !== "resolved" && conv.status !== "closed" && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleResolve}
                className="text-xs h-8"
              >
                Finalizar
              </Button>
            )}
          </div>
        </div>

        {/* Internal notes banner */}
        {(internalNotes[conv.id] ?? []).length > 0 && (
          <div
            className="flex items-center justify-between px-4 py-2 bg-yellow-50 dark:bg-yellow-900/20 border-b border-yellow-300/60 dark:border-yellow-700/40 cursor-pointer hover:bg-yellow-100 dark:hover:bg-yellow-900/30 transition-colors"
            onClick={() => setIsIntelligenceOpen(true)}
          >
            <div className="flex items-center gap-2 text-[11px] text-yellow-700 dark:text-yellow-400">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span>
                <strong>{(internalNotes[conv.id] ?? []).length}</strong>{" "}
                {(internalNotes[conv.id] ?? []).length === 1 ? "nota interna salva" : "notas internas salvas"}{" "}
                para este lead
              </span>
            </div>
            <span className="text-[11px] font-semibold text-yellow-700 dark:text-yellow-400 underline underline-offset-2">
              Ver notas →
            </span>
          </div>
        )}

        {/* Message list */}
        <ScrollArea className="flex-1 p-6 bg-muted/10" ref={scrollRef}>
          {/* Load more older messages */}
          {hasMoreMessages && (
            <div className="flex justify-center mb-4">
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-muted-foreground"
                onClick={() => loadMoreMessages()}
              >
                Carregar mensagens anteriores
              </Button>
            </div>
          )}

          {messagesLoading ? (
            <div className="flex justify-center py-8 text-muted-foreground text-xs">
              Carregando histórico…
            </div>
          ) : messages.length === 0 ? (
            <div className="flex justify-center py-8 text-muted-foreground text-xs">
              Sem mensagens ainda.
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((msg, idx) => renderMessage(msg, idx))}
            </div>
          )}
        </ScrollArea>

        {/* Input editor */}
        <div className="p-4 border-t border-border bg-card/10 flex flex-col gap-2 shrink-0">
          <div className="flex gap-2.5">
            <Textarea
              placeholder="Digite uma mensagem para o cliente..."
              value={msgInput}
              onChange={e => setMsgInput(e.target.value)}
              className="flex-1 bg-background border-input text-sm text-foreground placeholder:text-muted-foreground min-h-[44px] h-11 py-2 focus-visible:ring-slate-300 focus-visible:ring-offset-0 resize-none"
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
            />
            <Button
              onClick={handleSend}
              disabled={sendingMessage || !msgInput.trim()}
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold h-11 w-12 flex items-center justify-center shrink-0"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </>
    );
  }

  // ── Main render ──────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full -m-6 overflow-hidden">

      {/* ── HEADER ── */}
      <div className="flex items-center justify-between shrink-0 px-6 pt-6 pb-4">
        <div className="flex items-center gap-3">
          <MessageCircle className="h-6 w-6 text-primary" />
          <div>
            <h1 className="font-display text-2xl font-bold text-foreground">Conversas</h1>
            <p className="text-sm text-muted-foreground">
              Módulo Omnichannel de atendimento comercial, suporte e automações de IA
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center bg-muted p-1 rounded-lg border border-border">
            {(["inbox", "supervision", "ia"] as const).map(tab => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-all ${
                  activeTab === tab
                    ? "bg-background text-foreground shadow-sm font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab === "inbox" ? "Atendimento" : tab === "supervision" ? "Supervisão" : "Conversas IA"}
              </button>
            ))}
          </div>

          {/* Agent status indicator */}
          <div className="flex items-center gap-1.5 border border-border rounded px-2.5 py-1 text-xs">
            <span className={`h-2 w-2 rounded-full ${myStatus === "online" ? "bg-emerald-500" : myStatus === "busy" ? "bg-amber-500" : "bg-muted-foreground"}`} />
            <span className="text-muted-foreground capitalize">{myStatus}</span>
          </div>
        </div>
      </div>

      {/* ── INBOX TAB ── */}
      {activeTab === "inbox" ? (
        <div className="flex flex-1 mx-6 mb-0 border border-border rounded-t-lg bg-card overflow-hidden shadow-sm relative min-h-0">

          {/* Sidebar */}
          <aside className="w-80 border-r border-border bg-muted/10 flex flex-col shrink-0">
            {/* Search & filters */}
            <div className="p-4 border-b border-border flex flex-col gap-3">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar conversa..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="pl-9 bg-background border-input text-sm h-9"
                />
              </div>

              {/* Channel filter */}
              <Select
                value={channelFilter ?? "all"}
                onValueChange={v => setChannelFilter(v === "all" ? null : v as InboxFilters["channel"])}
              >
                <SelectTrigger className="bg-background border-input text-xs h-7 px-2">
                  <SelectValue placeholder="Canais" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os canais</SelectItem>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="instagram_dm">Instagram DM</SelectItem>
                  <SelectItem value="facebook_dm">Facebook Messenger</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Folder tabs */}
            <div className="px-2 py-2 border-b border-border bg-muted/20 shrink-0 overflow-x-auto">
              <div className="flex gap-1.5 px-2">
                {visibleFolders.map(folder => {
                  const isSelected = activeFolder === folder;
                  return (
                    <button
                      key={folder}
                      onClick={() => setActiveFolder(folder)}
<<<<<<< HEAD
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-all whitespace-nowrap ${isSelected ? "bg-foreground text-background border-foreground" : "bg-background border-border text-muted-foreground hover:text-foreground"}`}
=======
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-all whitespace-nowrap ${
                      isSelected
                          ? "bg-foreground text-background border-foreground"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
>>>>>>> maestria/main
                    >
                      {folder}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Conversation list */}
            <ScrollArea className="flex-1">
              {conversationsLoading ? (
                <div className="flex flex-col items-center justify-center p-8 text-muted-foreground gap-2 h-48">
                  <MessageCircle className="h-8 w-8 opacity-25 animate-pulse" />
                  <p className="text-xs">Carregando conversas…</p>
                </div>
              ) : conversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-8 text-center text-muted-foreground gap-2 h-48">
                  <MessageCircle className="h-8 w-8 opacity-25" />
                  <p className="text-xs">Nenhuma conversa encontrada.</p>
                </div>
              ) : (
                <div className="divide-y divide-border/60">
<<<<<<< HEAD
                  {conversations.map(conv => {
                    const isSelected = conv.id === selectedConversationId;
                    const chanColor = "text-muted-foreground bg-muted";
                    const SentimentIcon = conv.sentiment === "positivo" ? Smile : conv.sentiment === "negativo" ? Frown : Meh;
                    const sentimentColor = "text-muted-foreground";

                    return (
                      <div
                        key={conv.id}
                        onClick={() => setSelectedConversationId(conv.id)}
                        className={`p-3.5 cursor-pointer transition-colors flex gap-3 ${isSelected ? "bg-muted border-l-4 border-primary" : "hover:bg-muted/30"}`}
                      >
                        <div className="relative shrink-0">
                          <Avatar className="h-10 w-10 border border-border">
                            <AvatarFallback className="bg-muted text-foreground text-xs font-bold uppercase">
                              {conv.contact_name.substring(0, 2)}
                            </AvatarFallback>
                          </Avatar>
                          <span className={`absolute -bottom-1 -right-1 p-0.5 rounded-full border border-background ${chanColor}`}>
                            <MessageCircle className="h-3.5 w-3.5" />
                          </span>
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold text-foreground truncate max-w-[120px]">{conv.contact_name}</span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(conv.last_message_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                          
                          <p className="text-xs text-muted-foreground truncate">{conv.last_message}</p>

                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <SentimentIcon className={`h-4 w-4 ${sentimentColor}`} />
                              {conv.lead_score > 70 && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0 h-4 font-bold">
                                  Score: {conv.lead_score}
                                </Badge>
                              )}
                              <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 font-bold">
                                {conv.assigned_user ?? "Fila"}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-1">
                              {conv.is_vip && (
                                <Badge variant="outline" className="text-muted-foreground text-[9px] h-4 font-medium">
                                  VIP
                                </Badge>
                              )}
                              {conv.unread_count > 0 && (
                                <span className="h-4.5 min-w-[18px] px-1 rounded-full bg-primary text-[10px] font-bold text-primary-foreground flex items-center justify-center">
                                  {conv.unread_count}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
=======
                  {conversations.map(conv => renderConversationItem(conv))}
>>>>>>> maestria/main
                </div>
              )}
            </ScrollArea>
          </aside>

          {/* Chat area */}
          <main className="flex-1 bg-background flex flex-col min-w-0">
            {activeConversation ? (
<<<<<<< HEAD
              <>
                {/* Chat Header */}
                <div className="px-6 py-3.5 border-b border-border bg-card/45 flex items-center justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10 border border-border">
                      <AvatarFallback className="bg-muted text-foreground font-bold text-xs">
                        {activeConversation.contact_name.substring(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-foreground">{activeConversation.contact_name}</h2>
                        {activeConversation.is_vip && (
                          <span className="inline-flex items-center gap-0.5 border border-border text-muted-foreground text-[10px] font-medium px-1.5 py-0.5 rounded-full">
                            VIP
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5" /> {activeConversation.phone}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* SLA countdown */}
                    <div className="flex items-center bg-muted border border-border rounded px-2.5 py-1 gap-1 text-xs text-foreground font-medium h-8">
                      <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                      <span>SLA: {activeConversation.sla_limit_mins}m</span>
                    </div>

                    {/* Quick Transfer */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setIsTransferOpen(true)}
                      className="text-xs font-semibold h-8"
                    >
                      Transferir
                    </Button>

                    {/* Assign Agent */}
                    <Select
                      value={activeConversation.assigned_user || "Fila"}
                      onValueChange={v => assignAgent(v === "Fila" ? null : v)}
                    >
                      <SelectTrigger className="w-40 bg-background border-input text-xs h-8">
                        <SelectValue placeholder="Responsável" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Fila">Sem Responsável (Fila)</SelectItem>
                        <SelectItem value="Carlos">Carlos (Closer)</SelectItem>
                        <SelectItem value="Ana">Ana (SDR)</SelectItem>
                        <SelectItem value="Pedro">Pedro (Suporte)</SelectItem>
                        <SelectItem value="IA">Agente IA</SelectItem>
                      </SelectContent>
                    </Select>

                    {/* Lead Intelligence Overlay Trigger Button */}
                    <Button
                      onClick={() => setIsIntelligenceOpen(true)}
                      variant="outline"
                      size="sm"
                      className="gap-1.5 font-semibold text-xs h-8"
                    >
                      <UserCheck className="h-4 w-4" />
                      Lead Intelligence
                    </Button>

                    {activeConversation.status !== "encerrada" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={closeConversation}
                        className="text-xs h-8"
                      >
                        Finalizar
                      </Button>
                    )}
                  </div>
                </div>

                {/* Aviso + toggle de mensagens internas */}

                {/* Alerta de notas internas quando houver notas para esta conversa */}
                {activeConversation && (internalNotes[activeConversation.id] ?? []).length > 0 && (
                  <div
                    className="flex items-center justify-between px-4 py-2 bg-yellow-50 dark:bg-yellow-900/20 border-b border-yellow-300/60 dark:border-yellow-700/40 cursor-pointer hover:bg-yellow-100 dark:hover:bg-yellow-900/30 transition-colors"
                    onClick={() => setIsIntelligenceOpen(true)}
                  >
                    <div className="flex items-center gap-2 text-[11px] text-yellow-700 dark:text-yellow-400">
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        <strong>{(internalNotes[activeConversation.id] ?? []).length}</strong>{" "}
                        {(internalNotes[activeConversation.id] ?? []).length === 1
                          ? "nota interna salva"
                          : "notas internas salvas"}{" "}
                        para este lead
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-yellow-700 dark:text-yellow-400 underline underline-offset-2">
                      Ver notas →
                    </span>
                  </div>
                )}

                {/* Timeline de Mensagens */}
                <ScrollArea className="flex-1 p-6 bg-muted/10" ref={scrollRef}>
                  <div className="space-y-4">
                    {activeTimeline.filter(item => {
                      if (item.type === "event") return true;
                      const msg = item as ChatMessage;
                      // Oculta whisper e nota — não aparecem mais na thread
                      return msg.message_type === "regular";
                    }).map((item, idx) => {
                      if (item.type === "event") {
                        const ev = item as TimelineEvent;
                        return (
                          <div key={ev.id || idx} className="flex justify-center">
                            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-muted/80 border border-border text-xs text-muted-foreground">
                              <Zap className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                              <span>
                                <strong>[{ev.actor}]</strong> {ev.metadata}
                              </span>
                              <span className="opacity-60">
                                • {new Date(ev.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </div>
                          </div>
                        );
                      } else {
                        const msg = item as ChatMessage;
                        const isInbound = msg.direction === "inbound";
                        const isWhisper = msg.message_type === "whisper";
                        const isNote = msg.message_type === "note";

                        let bubbleBg = isInbound ? "bg-muted text-foreground" : "bg-primary text-primary-foreground";
                        let bubbleAlign = isInbound ? "justify-start" : "justify-end";
                        let borderStyle = "";

                        if (isWhisper) {
                          bubbleBg = "bg-amber-500/5 text-amber-900 dark:text-amber-300";
                          borderStyle = "border border-amber-500/20";
                        } else if (isNote) {
                          bubbleBg = "bg-yellow-500/5 text-yellow-900 dark:text-yellow-300";
                          borderStyle = "border border-yellow-550/20";
                        }

                        return (
                          <div key={msg.id || idx} className={`flex ${bubbleAlign}`}>
                            <div className={`max-w-md rounded-lg p-3.5 ${bubbleBg} ${borderStyle} shadow-sm space-y-1`}>
                              <div className="flex items-center justify-between gap-6">
                                <span className={`text-[10px] font-bold uppercase ${isWhisper ? "text-amber-600 dark:text-amber-400" : isNote ? "text-yellow-600 dark:text-yellow-400" : isInbound ? "text-indigo-650 dark:text-indigo-400" : "text-primary-foreground/80"}`}>
                                  {msg.sender}
                                </span>
                                <span className="text-[9px] opacity-40 font-mono">
                                  {new Date(msg.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                                </span>
                              </div>

                              <p className="text-sm leading-relaxed">{msg.text}</p>

                              {msg.media_url && (
                                <div className="mt-2 p-2 rounded bg-background/50 border border-border flex items-center justify-between gap-4">
                                  <div className="flex items-center gap-2 overflow-hidden">
                                    <FileText className="h-4 w-4 text-indigo-500 shrink-0" />
                                    <span className="text-xs truncate text-foreground">{msg.media_url.split("/").pop()}</span>
                                  </div>
                                  <a
                                    href={msg.media_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                  >
                                    Baixar
                                  </a>
                                </div>
                              )}

                              {isNote && msg.checklist && (
                                <div className="mt-2 pt-2 border-t border-yellow-500/10 space-y-1.5">
                                  <p className="text-[10px] font-bold uppercase text-yellow-600 dark:text-yellow-400">Sub-tarefas:</p>
                                  {msg.checklist.map((task, taskIdx) => (
                                    <div
                                      key={taskIdx}
                                      onClick={() => toggleChecklistItem(msg.id, taskIdx)}
                                      className="flex items-center gap-2 cursor-pointer hover:bg-yellow-500/5 p-1 rounded"
                                    >
                                      <span className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${task.done ? "bg-yellow-500 border-yellow-400 text-white" : "border-yellow-550/40 text-transparent"}`}>
                                        <CheckIcon className="h-3 w-3 font-bold" />
                                      </span>
                                      <span className={`text-xs ${task.done ? "line-through opacity-50" : ""}`}>{task.text}</span>
                                    </div>
                                  ))}
                                  <div className="flex gap-1.5 pt-1">
                                    <Input
                                      placeholder="Nova sub-tarefa..."
                                      value={newCheckText[msg.id] || ""}
                                      onChange={e => setNewCheckText(prev => ({ ...prev, [msg.id]: e.target.value }))}
                                      className="h-7 text-xs bg-background border-yellow-500/20 text-foreground"
                                      onKeyDown={e => {
                                        if (e.key === "Enter") {
                                          addChecklistItem(msg.id, newCheckText[msg.id]);
                                          setNewCheckText(prev => ({ ...prev, [msg.id]: "" }));
                                        }
                                      }}
                                    />
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        addChecklistItem(msg.id, newCheckText[msg.id]);
                                        setNewCheckText(prev => ({ ...prev, [msg.id]: "" }));
                                      }}
                                      className="h-7 bg-yellow-550 hover:bg-yellow-600 text-white text-xs px-2 font-bold"
                                    >
                                      Add
                                    </Button>
                                  </div>
                                </div>
                              )}

                              {isWhisper && (
                                <div className="mt-1.5 pt-1.5 border-t border-amber-500/10 flex items-center gap-1 text-[9px] text-amber-600 dark:text-amber-400 opacity-85">
                                  <EyeOff className="h-3 w-3" />
                                  <span>Whisper Mode (Invisível ao cliente)</span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }
                    })}
                  </div>
                </ScrollArea>

                {/* AI Suggestions Quick bar — oculto */}
                {/* <div className="px-6 py-2 bg-muted/20 border-t border-border flex flex-wrap gap-2 shrink-0">
                  <span className="text-xs text-muted-foreground flex items-center gap-1 font-semibold"><Sparkles className="h-3.5 w-3.5 text-amber-500" /> Sugestões AI:</span>
                  {[
                    "Olá! Como posso te ajudar?",
                    "Agendei um diagnóstico: calendly.com/briefing",
                    "Aceitamos cartão e emitimos NFSe.",
                    "Vou transferir para o especialista."
                  ].map((sug, idx) => (
                    <button
                      key={idx}
                      onClick={() => setMsgInput(sug)}
                      className="text-xs bg-card hover:bg-muted text-foreground border border-border px-2.5 py-1 rounded transition-all truncate max-w-[200px]"
                    >
                      {sug}
                    </button>
                  ))}
                </div> */}

                {/* Input Editor */}
                <div className="p-4 border-t border-border bg-card/10 flex flex-col gap-2 shrink-0">
                  <div className="flex gap-2.5">
                    <Textarea
                      placeholder="Digite uma mensagem para o cliente..."
                      value={msgInput}
                      onChange={e => setMsgInput(e.target.value)}
                      className="flex-1 bg-background border-input text-sm text-foreground placeholder:text-muted-foreground min-h-[44px] h-11 py-2 focus-visible:ring-slate-300 focus-visible:ring-offset-0 resize-none"
                      onKeyDown={e => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                    />
                    <Button
                      onClick={handleSend}
                      className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold h-11 w-12 flex items-center justify-center shrink-0"
                    >
                      <Send className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </>
=======
              renderChatPanel(activeConversation)
>>>>>>> maestria/main
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8 text-center gap-3">
                <MessageCircle className="h-12 w-12 opacity-20 text-primary animate-pulse" />
                <p className="text-sm">Selecione uma conversa para iniciar o atendimento.</p>
              </div>
            )}
          </main>
        </div>

      ) : activeTab === "ia" ? (
        /* ── IA TAB ── */
        <div className="flex flex-1 mx-6 mb-0 border border-border rounded-t-lg bg-card overflow-hidden shadow-sm relative min-h-0">
          {/* Sidebar */}
          <aside className="w-80 border-r border-border bg-muted/10 flex flex-col shrink-0">
            <div className="p-4 border-b border-border">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar conversa IA..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="pl-9 bg-background border-input text-sm h-7"
                />
              </div>
            </div>

            <ScrollArea className="flex-1">
              {iaConversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-8 text-center text-muted-foreground gap-2 h-48">
                  <Bot className="h-8 w-8 opacity-25" />
                  <p className="text-xs">Nenhuma conversa com IA ativa.</p>
                </div>
              ) : (
                <div className="divide-y divide-border/60">
<<<<<<< HEAD
                  {iaConversations.map(conv => {
                    const isSelected = conv.id === selectedConversationId;
                    const chanColor = "text-muted-foreground bg-muted";
                    const SentimentIcon = conv.sentiment === "positivo" ? Smile : conv.sentiment === "negativo" ? Frown : Meh;
                    const sentimentColor = "text-muted-foreground";

                    return (
                      <div
                        key={conv.id}
                        onClick={() => setSelectedConversationId(conv.id)}
                        className={`p-3.5 cursor-pointer transition-colors flex gap-3 ${isSelected ? "bg-muted border-l-4 border-primary" : "hover:bg-muted/30"}`}
                      >
                        <div className="relative shrink-0">
                          <Avatar className="h-10 w-10 border border-border">
                            <AvatarFallback className="bg-muted text-foreground text-xs font-bold uppercase">
                              {conv.contact_name.substring(0, 2)}
                            </AvatarFallback>
                          </Avatar>
                          <span className={`absolute -bottom-1 -right-1 p-0.5 rounded-full border border-background ${chanColor}`}>
                            <MessageCircle className="h-3.5 w-3.5" />
                          </span>
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold text-foreground truncate max-w-[120px]">{conv.contact_name}</span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(conv.last_message_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                          
                          <p className="text-xs text-muted-foreground truncate">{conv.last_message}</p>

                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <SentimentIcon className={`h-4 w-4 ${sentimentColor}`} />
                              {conv.lead_score > 70 && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0 h-4 font-bold">
                                  Score: {conv.lead_score}
                                </Badge>
                              )}
                              <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 font-bold">
                                IA
                              </Badge>
                            </div>
                            <div className="flex items-center gap-1">
                              {conv.is_vip && (
                                <Badge variant="outline" className="text-muted-foreground text-[9px] h-4 font-medium">
                                  VIP
                                </Badge>
                              )}
                              {conv.unread_count > 0 && (
                                <span className="h-4.5 min-w-[18px] px-1 rounded-full bg-primary text-[10px] font-bold text-primary-foreground flex items-center justify-center">
                                  {conv.unread_count}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
=======
                  {iaConversations.map(conv => renderConversationItem(conv))}
>>>>>>> maestria/main
                </div>
              )}
            </ScrollArea>
          </aside>

          {/* Chat area */}
          <main className="flex-1 bg-background flex flex-col min-w-0">
            {activeConversation ? (
<<<<<<< HEAD
              <>
                {/* Chat Header */}
                <div className="px-6 py-3.5 border-b border-border bg-card/45 flex items-center justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10 border border-border">
                      <AvatarFallback className="bg-muted text-foreground font-bold text-xs">
                        {activeConversation.contact_name.substring(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-foreground">{activeConversation.contact_name}</h2>
                        {activeConversation.is_vip && (
                          <span className="inline-flex items-center gap-0.5 border border-border text-muted-foreground text-[10px] font-medium px-1.5 py-0.5 rounded-full">
                            VIP
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5" /> {activeConversation.phone}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Quick Transfer to Human */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setIsTransferOpen(true)}
                      className="text-xs font-semibold h-8"
                    >
                      Transferir para Humano
                    </Button>
                  </div>
                </div>

                {/* Aviso + toggle de mensagens internas (aba IA) */}

                {/* Alerta de notas internas (aba IA) */}
                {activeConversation && (internalNotes[activeConversation.id] ?? []).length > 0 && (
                  <div
                    className="flex items-center justify-between px-4 py-2 bg-yellow-50 dark:bg-yellow-900/20 border-b border-yellow-300/60 dark:border-yellow-700/40 cursor-pointer hover:bg-yellow-100 dark:hover:bg-yellow-900/30 transition-colors"
                    onClick={() => setIsIntelligenceOpen(true)}
                  >
                    <div className="flex items-center gap-2 text-[11px] text-yellow-700 dark:text-yellow-400">
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        <strong>{(internalNotes[activeConversation.id] ?? []).length}</strong>{" "}
                        {(internalNotes[activeConversation.id] ?? []).length === 1
                          ? "nota interna salva"
                          : "notas internas salvas"}{" "}
                        para este lead
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-yellow-700 dark:text-yellow-400 underline underline-offset-2">
                      Ver notas →
                    </span>
                  </div>
                )}

                {/* Timeline de Mensagens */}
                <ScrollArea className="flex-1 p-6 bg-muted/10" ref={scrollRef}>
                  <div className="space-y-4">
                    {activeTimeline.filter(item => {
                      if (item.type === "event") return true;
                      const msg = item as ChatMessage;
                      return msg.message_type === "regular";
                    }).map((item, idx) => {
                      if (item.type === "event") {
                        const ev = item as TimelineEvent;
                        return (
                          <div key={ev.id || idx} className="flex justify-center">
                            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-muted/80 border border-border text-xs text-muted-foreground">
                              <Zap className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                              <span>
                                <strong>[{ev.actor}]</strong> {ev.metadata}
                              </span>
                              <span className="opacity-60">
                                • {new Date(ev.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </div>
                          </div>
                        );
                      } else {
                        const msg = item as ChatMessage;
                        const isInbound = msg.direction === "inbound";
                        const isWhisper = msg.message_type === "whisper";
                        const isNote = msg.message_type === "note";

                        let bubbleBg = isInbound ? "bg-muted text-foreground" : "bg-primary text-primary-foreground";
                        let bubbleAlign = isInbound ? "justify-start" : "justify-end";
                        let borderStyle = "";

                        if (isWhisper) {
                          bubbleBg = "bg-amber-500/5 text-amber-900 dark:text-amber-300";
                          borderStyle = "border border-amber-500/20";
                        } else if (isNote) {
                          bubbleBg = "bg-yellow-500/5 text-yellow-900 dark:text-yellow-300";
                          borderStyle = "border border-yellow-550/20";
                        }

                        return (
                          <div key={msg.id || idx} className={`flex ${bubbleAlign}`}>
                            <div className={`max-w-md rounded-lg p-3.5 ${bubbleBg} ${borderStyle} shadow-sm space-y-1`}>
                              <div className="flex items-center justify-between gap-6">
                                <span className={`text-[10px] font-bold uppercase ${isWhisper ? "text-amber-600 dark:text-amber-400" : isNote ? "text-yellow-600 dark:text-yellow-400" : isInbound ? "text-indigo-650 dark:text-indigo-400" : "text-primary-foreground/80"}`}>
                                  {msg.sender}
                                </span>
                                <span className="text-[9px] opacity-40 font-mono">
                                  {new Date(msg.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                                </span>
                              </div>

                              <p className="text-sm leading-relaxed">{msg.text}</p>

                              {msg.media_url && (
                                <div className="mt-2 p-2 rounded bg-background/50 border border-border flex items-center justify-between gap-4">
                                  <div className="flex items-center gap-2 overflow-hidden">
                                    <FileText className="h-4 w-4 text-indigo-500 shrink-0" />
                                    <span className="text-xs truncate text-foreground">{msg.media_url.split("/").pop()}</span>
                                  </div>
                                  <a
                                    href={msg.media_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                  >
                                    Baixar
                                  </a>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }
                    })}
                  </div>
                </ScrollArea>

                {/* Input Editor — apenas mensagens ao cliente, sem tipos internos */}
                <div className="p-4 border-t border-border bg-card/10 flex flex-col gap-2 shrink-0">
                  <div className="flex gap-2.5">
                    <Textarea
                      placeholder="Digite uma mensagem como IA..."
                      value={msgInput}
                      onChange={e => setMsgInput(e.target.value)}
                      className="flex-1 bg-background border-input text-sm text-foreground placeholder:text-muted-foreground min-h-[44px] h-11 py-2 focus-visible:ring-slate-300 focus-visible:ring-offset-0 resize-none"
                      onKeyDown={e => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                    />
                    <Button
                      onClick={handleSend}
                      className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold h-11 w-12 flex items-center justify-center shrink-0"
                    >
                      <Send className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </>
=======
              renderChatPanel(activeConversation)
>>>>>>> maestria/main
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8 text-center gap-3">
                <Bot className="h-12 w-12 opacity-25 text-indigo-500" />
                <p className="text-sm">Selecione uma conversa com IA para visualizar.</p>
              </div>
            )}
          </main>
        </div>

      ) : (
        /* ── SUPERVISION TAB ── */
        <div className="flex-1 overflow-y-auto space-y-6 bg-background min-h-0 px-6 pb-6">

          {/* KPI cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                title: "Conversas Ativas",
                value: conversations.filter(c => c.status !== "resolved" && c.status !== "closed").length,
                sub: "Na fila de atendimento",
                icon: MessageCircle,
                color: "text-blue-500",
              },
              {
                title: "Atendimentos IA",
                value: iaConversations.length,
                sub: "Respostas automatizadas",
                icon: Bot,
                color: "text-indigo-500",
              },
              {
                title: "Aguardando Humano",
                value: waitingCount,
                sub: "Precisam de atendente",
                icon: ShieldAlert,
                color: "text-amber-500",
              },
              {
                title: "Taxa de Automação",
                value: kpisLoading ? "—" : `${kpiTotals.automation_rate.toFixed(0)}%`,
                sub: "Bot resolveu sem humano",
                icon: Clock,
                color: "text-emerald-500",
              },
            ].map((card, idx) => {
              const Icon = card.icon;
              return (
                <Card key={idx} className="bg-card border border-border">
                  <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
                    <CardTitle className="text-sm font-semibold text-muted-foreground uppercase">{card.title}</CardTitle>
                    <Icon className={`h-4 w-4 ${card.color}`} />
                  </CardHeader>
                  <CardContent>
                    <p className="text-2xl font-bold text-foreground">{card.value}</p>
                    <p className="text-xs text-muted-foreground mt-1">{card.sub}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Agent performance table */}
            <Card className="lg:col-span-2 border border-border bg-card shadow-sm rounded-xl">
              <CardHeader className="border-b border-border pb-3.5">
                <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Users className="h-4 w-4 text-indigo-500" />
                  Performance de Atendentes (período atual)
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {kpisLoading ? (
                  <div className="flex justify-center py-8 text-muted-foreground text-xs">
                    Carregando dados…
                  </div>
                ) : byAgent.length === 0 ? (
                  <div className="flex justify-center py-8 text-muted-foreground text-xs">
                    Sem dados de atendentes no período.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {byAgent.map((agent, idx) => (
                      <div key={idx} className="p-3.5 flex items-center justify-between gap-6 hover:bg-muted/30 transition-colors">
                        <div className="flex items-center gap-3">
                          <Avatar className="h-9 w-9 border border-border">
                            <AvatarFallback className="bg-muted text-foreground text-xs font-bold">
                              {agent.agent_name.substring(0, 2)}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="text-sm font-semibold text-foreground">{agent.agent_name}</p>
                          </div>
                        </div>

                        <div className="w-36 space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Iniciadas:</span>
                            <span className="font-semibold text-foreground">{agent.conversations_started}</span>
                          </div>
                          <Progress
                            value={byAgent[0].conversations_started > 0 ? (agent.conversations_started / byAgent[0].conversations_started) * 100 : 0}
                            className="h-1.5 bg-muted"
                          />
                        </div>

                        <div className="text-right">
                          <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                            {agent.conversion_rate.toFixed(0)}% conv.
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {agent.conversions} conversões
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Distribution rules card */}
            <Card className="border border-border bg-card shadow-sm rounded-xl">
              <CardHeader className="border-b border-border pb-3.5">
                <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Compass className="h-4 w-4 text-indigo-500" />
                  Distribuição Inbound
                </CardTitle>
                <CardDescription className="text-[11px] text-muted-foreground">
                  Visualização apenas — configure a regra ativa diretamente no n8n.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 space-y-4">
                <div className="space-y-2">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Regra Ativa no n8n:</p>
                  <div className="grid grid-cols-1 gap-2">
                    {[
                      { key: "Round Robin",     label: "Round Robin",     desc: "Distribui igualmente entre atendentes" },
                      { key: "Least Load",       label: "Menor Carga",     desc: "Direciona para quem tiver menos conversas" },
                      { key: "Best Conversion",  label: "Melhor Conversão", desc: "Prioriza closers com mais vendas" },
                    ].map(rule => {
                      const isActive = distributionRule === rule.key;
                      return (
                        <div
                          key={rule.key}
                          onClick={() => {
                            setDistributionRule(rule.key);
                            toast.info(`Visualização: ${rule.label} — para aplicar, altere no n8n.`);
                          }}
                          className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
                            isActive
                              ? "bg-indigo-500/10 border-indigo-500 text-indigo-600 dark:text-indigo-400"
                              : "bg-background border-border hover:border-muted-foreground"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-bold">{rule.label}</p>
                            {isActive && <CheckCircle className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">{rule.desc}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-border space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-foreground">Transbordar para IA</p>
                      <p className="text-xs text-muted-foreground">IA assume se demorar &gt; 5m</p>
                    </div>
                    <Switch checked={true} onCheckedChange={() => {}} disabled />
                  </div>
                  <p className="text-[10px] text-muted-foreground italic">
                    Configuração gerenciada pelo workflow n8n.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Trend chart — real data from useClientConversationKpis */}
          <Card className="border border-border bg-card shadow-sm rounded-xl">
            <CardHeader className="pb-3.5 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-foreground">Fluxo de Conversas & Leads</CardTitle>
                <CardDescription className="text-xs text-muted-foreground">Volume operacional por dia</CardDescription>
              </div>
              <Badge variant="outline" className="text-muted-foreground border-border text-xs py-0.5">Período atual</Badge>
            </CardHeader>
            <CardContent className="pt-6">
              {kpisLoading ? (
                <div className="flex justify-center py-8 text-muted-foreground text-xs">Carregando…</div>
              ) : trendData.length === 0 ? (
                <div className="flex justify-center py-8 text-muted-foreground text-xs">
                  Sem dados de KPIs no período. Configure a integração n8n para começar a registrar métricas.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={240}>
                  <AreaChart data={trendData}>
                    <defs>
                      <linearGradient id="colorConversations" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorLeads" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorConversions" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.15)" />
                    <XAxis dataKey="date" fontSize={11} tick={{ fill: "currentColor" }} />
                    <YAxis fontSize={11} tick={{ fill: "currentColor" }} />
                    <RechartsTooltip
                      contentStyle={{ background: "var(--background)", border: "1px solid var(--border)", borderRadius: 8 }}
                      labelStyle={{ fontWeight: "bold" }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11, paddingTop: 10 }} />
                    <Area type="monotone" dataKey="conversations" name="Conversas" stroke="#6366f1" fillOpacity={1} fill="url(#colorConversations)" strokeWidth={1.5} />
                    <Area type="monotone" dataKey="leads_identified" name="Leads" stroke="#3b82f6" fillOpacity={1} fill="url(#colorLeads)" strokeWidth={1.5} />
                    <Area type="monotone" dataKey="conversions" name="Vendas" stroke="#10b981" fillOpacity={1} fill="url(#colorConversions)" strokeWidth={1.5} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── DRAWERS ── */}

      {/* 1. Lead Intelligence */}
      <Sheet open={isIntelligenceOpen} onOpenChange={setIsIntelligenceOpen}>
        <SheetContent className="bg-card border-l border-border text-foreground max-w-md w-full overflow-y-auto">
          <SheetHeader className="pb-4 border-b border-border">
            <SheetTitle className="text-foreground text-sm font-bold flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-indigo-500" />
              Lead Intelligence & AI Copilot
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              Histórico do lead, probabilidade de fechamento, score de vendas e copiloto de objeções.
            </SheetDescription>
          </SheetHeader>

          {activeConversation && (
            <div className="py-4 space-y-6">

              {/* Profile */}
              <div className="flex items-center gap-4 p-3 bg-muted/40 border border-border rounded-xl">
                <Avatar className="h-12 w-12 border border-border">
                  {activeConversation.contact_avatar ? (
                    <img src={activeConversation.contact_avatar} alt="" className="h-full w-full object-cover rounded-full" />
                  ) : (
                    <AvatarFallback className="bg-muted text-foreground text-sm font-bold">
                      {(activeConversation.contact_name ?? "C").substring(0, 2).toUpperCase()}
                    </AvatarFallback>
                  )}
                </Avatar>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-foreground truncate">
                    {activeConversation.contact_name ?? "Contato"}
                  </h4>
                  {activeConversation.contact_phone && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                      <Phone className="h-3.5 w-3.5 shrink-0" /> {activeConversation.contact_phone}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                    <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                    {channelLabel(activeConversation.channel_type)} · {statusLabel(activeConversation.status)}
                  </p>
                </div>
              </div>

              {/* Lead score */}
              <div className="space-y-3 p-4 bg-muted/20 border border-border rounded-xl">
                <p className="text-xs uppercase font-bold text-muted-foreground tracking-wider">Indicadores & Valores:</p>

                {intelligence.isLoading ? (
                  <p className="text-xs text-muted-foreground animate-pulse">Calculando indicadores…</p>
                ) : (
                  <div className="space-y-3 text-xs text-muted-foreground">

                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center">
                        <span className="font-semibold text-foreground">Lead Score Total</span>
                        <span className={`text-base font-black ${
                          intelligence.leadScore >= 70 ? "text-emerald-600 dark:text-emerald-400"
                          : intelligence.leadScore >= 40 ? "text-amber-600 dark:text-amber-400"
                          : "text-muted-foreground"
                        }`}>
                          {intelligence.leadScore}<span className="text-[10px] font-normal">/100</span>
                        </span>
                      </div>
                      <div className="w-full bg-muted rounded-full h-2">
                        <div
                          className={`h-2 rounded-full transition-all duration-500 ${
                            intelligence.leadScore >= 70 ? "bg-emerald-500"
                            : intelligence.leadScore >= 40 ? "bg-amber-500"
                            : "bg-slate-400"
                          }`}
                          style={{ width: `${intelligence.leadScore}%` }}
                        />
                      </div>
                      {intelligence.scoreBreakdown.decayLabel && (
                        <p className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                          ⚠ {intelligence.scoreBreakdown.decayLabel}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2 pt-2 border-t border-border/60">
                      {[
                        { label: "Perfil",       color: "bg-blue-500",   dim: intelligence.scoreBreakdown.perfil },
                        { label: "Engajamento",  color: "bg-violet-500", dim: intelligence.scoreBreakdown.engajamento },
                        { label: "Estágio",      color: "bg-emerald-500",dim: intelligence.scoreBreakdown.estagio },
                      ].map(({ label, color, dim }) => (
                        <div key={label} className="space-y-0.5">
                          <div className="flex justify-between items-center">
                            <span className="text-[11px]">{label}</span>
                            <span className="text-[11px] font-semibold text-foreground">{dim.score}/{dim.max}</span>
                          </div>
                          <div className="w-full bg-muted rounded-full h-1">
                            <div
                              className={`h-1 rounded-full transition-all ${color}`}
                              style={{ width: `${(dim.score / dim.max) * 100}%` }}
                            />
                          </div>
                          {dim.reasons.length > 0 && (
                            <div className="space-y-0.5 pl-1">
                              {dim.reasons.map((r, i) => (
                                <p key={i} className="text-[10px] text-muted-foreground">• {r}</p>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 space-y-2 border-t border-border/60">
                      <div className="flex justify-between">
                        <span>Prob. Fechamento:</span>
                        <span className={`font-semibold ${
                          intelligence.closeProbability >= 75 ? "text-emerald-600 dark:text-emerald-400"
                          : intelligence.closeProbability >= 40 ? "text-amber-600 dark:text-amber-400"
                          : "text-muted-foreground"
                        }`}>
                          {intelligence.closeProbability}%
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>LTV Estimado:</span>
                        <span className={`font-bold ${
                          intelligence.estimatedLtv > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                        }`}>
                          {intelligence.estimatedLtv > 0
                            ? `R$ ${intelligence.estimatedLtv.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`
                            : "—"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Estágio do Funil:</span>
                        <span className="text-foreground font-semibold">{intelligence.pipelineLabel}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border/60">
                      {intelligence.hasContract && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                          ✓ Contrato
                        </span>
                      )}
                      {intelligence.hasApprovedProposal && !intelligence.hasContract && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
                          ✓ Proposta Aprovada
                        </span>
                      )}
                      {intelligence.hasProposal && !intelligence.hasApprovedProposal && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                          ⏳ Proposta Enviada
                        </span>
                      )}
                      {!intelligence.hasProposal && !intelligence.isLoading && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">
                          Sem proposta
                        </span>
                      )}
                      {!intelligence.client && !intelligence.isLoading && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">
                          Lead não encontrado no CRM
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Notas Internas */}
              <div className="space-y-3 pt-4 border-t border-border">
                <p className="text-xs uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-yellow-500" />
                  Notas Internas
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Visíveis apenas para a equipe. Nunca enviadas ao cliente.
                </p>

                <div className="flex gap-2">
                  <Textarea
                    placeholder="Adicionar nota interna sobre este lead..."
                    value={noteInput}
                    onChange={e => setNoteInput(e.target.value)}
                    className="flex-1 bg-background border-input text-xs text-foreground placeholder:text-muted-foreground min-h-[60px] py-2 resize-none"
                    onKeyDown={e => {
                      if (e.key === "Enter" && e.ctrlKey) {
                        e.preventDefault();
                        if (!noteInput.trim() || !activeConversation) return;
                        const convId = activeConversation.id;
                        setInternalNotes(prev => ({
                          ...prev,
                          [convId]: [...(prev[convId] ?? []), { id: Date.now().toString(), text: noteInput.trim(), createdAt: new Date().toISOString() }],
                        }));
                        setNoteInput("");
                        toast.success("Nota interna salva.");
                      }
                    }}
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full h-8 text-xs font-semibold border-yellow-400/40 text-yellow-700 dark:text-yellow-400 hover:bg-yellow-500/10"
                  onClick={() => {
                    if (!noteInput.trim() || !activeConversation) return;
                    const convId = activeConversation.id;
                    setInternalNotes(prev => ({
                      ...prev,
                      [convId]: [...(prev[convId] ?? []), { id: Date.now().toString(), text: noteInput.trim(), createdAt: new Date().toISOString() }],
                    }));
                    setNoteInput("");
                    toast.success("Nota interna salva.");
                  }}
                >
                  + Salvar nota (Ctrl+Enter)
                </Button>

                {activeConversation && (internalNotes[activeConversation.id] ?? []).length > 0 && (
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {(internalNotes[activeConversation.id] ?? [])
                      .slice()
                      .reverse()
                      .map(note => (
                        <div key={note.id} className="p-2.5 bg-yellow-500/5 border border-yellow-400/20 rounded-lg space-y-1">
                          <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap">{note.text}</p>
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(note.createdAt).toLocaleString("pt-BR", {
                                day: "2-digit", month: "2-digit", year: "2-digit",
                                hour: "2-digit", minute: "2-digit",
                              })}
                            </span>
                            <button
                              onClick={() => {
                                const convId = activeConversation.id;
                                setInternalNotes(prev => ({
                                  ...prev,
                                  [convId]: (prev[convId] ?? []).filter(n => n.id !== note.id),
                                }));
                              }}
                              className="text-[10px] text-red-400 hover:text-red-600 font-semibold"
                            >
                              Remover
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
                {activeConversation && (internalNotes[activeConversation.id] ?? []).length === 0 && (
                  <p className="text-[11px] text-muted-foreground text-center py-2 italic">
                    Nenhuma nota interna para esta conversa.
                  </p>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* 2. Transfer modal */}
      <Sheet open={isTransferOpen} onOpenChange={setIsTransferOpen}>
        <SheetContent className="bg-card border-l border-border text-foreground max-w-sm w-full">
          <SheetHeader className="pb-3 border-b border-border">
            <SheetTitle className="text-foreground text-sm font-bold flex items-center gap-1.5">
              <ArrowRight className="h-4 w-4 text-indigo-500" />
              Transferir Conversa
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              Insira o ID do agente de destino.
            </SheetDescription>
          </SheetHeader>

          <div className="py-4 space-y-4">
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">ID do Agente de Destino (UUID):</label>
              <Input
                value={transferTarget}
                onChange={e => setTransferTarget(e.target.value)}
                placeholder="uuid do agente..."
                className="bg-background border-input text-xs h-8"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">Motivo:</label>
              <Textarea
                placeholder="Qual o motivo?"
                value={transferReason}
                onChange={e => setTransferReason(e.target.value)}
                className="bg-background border-input text-xs h-16 resize-none py-1.5"
              />
            </div>

            <Button
              onClick={handleTransfer}
              className="w-full bg-primary hover:bg-primary/95 text-primary-foreground font-semibold text-xs h-9 rounded"
            >
              Confirmar Transferência
            </Button>
          </div>
        </SheetContent>
      </Sheet>

    </div>
  );
}
