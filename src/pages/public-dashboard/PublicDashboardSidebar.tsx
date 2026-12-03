/**
 * PublicDashboardSidebar
 *
 * Todos os grupos têm accordion expansível (clica no label, expande/recolhe).
 * CRM, Agenda, IA e Configurações começam abertos.
 * Resultados começa aberto e tem toggle.
 *
 * Mudanças:
 *  - Bot Online: exibe apenas quando algum canal tem bot_ia ativado (is_enabled=true
 *    em agent_channel_configs). Inclui sanfona para mostrar quais canais estão ativos.
 *  - Atendimento: status simplificado para online/offline, sincronizado com a
 *    caixa de entrada via useAgentAttendance. Persiste no banco para o n8n.
 *  - Meta App Review removido do menu Configurações.
 */

import { useState, useCallback, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  LayoutDashboard, BarChart3, MessageCircle, MessageSquare,
  Settings, Users, GitMerge, Package,
  Bot, ChevronDown, ChevronRight, Link2, CreditCard,
  ShieldCheck, CalendarCheck, ListChecks, Link as LinkIcon,
  Inbox, BookOpen, Instagram, Phone, Facebook, ImagePlay, FileText, GitBranch, Globe,
} from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup,
  SidebarGroupContent, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from "@/components/ui/sidebar";
import { useClientAuth } from "@/hooks/useClientAuth";
import { useDynamicClient } from "@/hooks/useDynamicClient";
import { cn } from "@/lib/utils";
import { AgentStatusToggle } from "@/components/omnichannel/AgentStatusToggle";
import { useAgentAttendance } from "@/hooks/useAgentAttendance";
import { supabase } from "@/lib/supabase";

// ─── Nav definitions ──────────────────────────────────────────────────────────

const RESULTADOS_NAV = [
  { title: "Performance Anúncios",   url: "performance",          icon: BarChart3 },
  { title: "Performance Orgânico",   url: "performance-organico", icon: Globe },
  { title: "Atendimento",            url: "atendimento",          icon: MessageCircle },
];

const CRM_NAV = [
  { title: "Clientes",          url: "crm/clientes",              icon: Users },
  { title: "Funis de Vendas",   url: "crm/pipeline",              icon: GitMerge },
  { title: "Produtos/Serviços", url: "crm/produtos",              icon: Package },
  { title: "Campos",            url: "crm/campos",                icon: Settings },
  { title: "Formulários",       url: "configuracoes/formularios", icon: ListChecks },
];

const AGENDA_NAV = [
  { title: "Agendamentos", url: "agenda",               icon: CalendarCheck },
  { title: "Configurar",   url: "agenda/configuracoes", icon: ListChecks },
  { title: "Link Público", url: "agenda/link",          icon: LinkIcon },
];

const MENSAGENS_NAV = [
  { title: "Caixa de Entrada",      url: "mensagens",           icon: Inbox },
  { title: "Histórico",             url: "mensagens/historico", icon: MessageSquare },
  { title: "Templates WhatsApp",    url: "mensagens/templates", icon: MessageCircle },
];

const CHATBOT_NAV = [
  { title: "Canais",       url: "chatbot/canais",       icon: Instagram },
  { title: "Meu Agente",   url: "chatbot/agente",       icon: Bot },
  { title: "Conhecimento", url: "chatbot/conhecimento", icon: BookOpen },
  { title: "Fluxos",       url: "chatbot/fluxos",       icon: GitBranch },
];

const CONTENT_OPS_NAV = [
  { title: "Visão Geral",   url: "conteudo",              icon: ImagePlay },
  { title: "Aprovações",    url: "conteudo/aprovacoes",   icon: ShieldCheck },
  { title: "Calendário",    url: "conteudo/calendario",   icon: CalendarCheck },
  { title: "Briefings",     url: "conteudo/briefings",    icon: FileText },
  { title: "Entregáveis",   url: "conteudo/entregaveis",  icon: Package },
];

// Meta App Review removido do menu Configurações conforme solicitado
const CONFIG_NAV = [
  { title: "Configurações",     url: "configuracoes",                       icon: Settings },
  { title: "Usuários",          url: "configuracoes/usuarios",              icon: Users },
  { title: "Pagamentos",        url: "configuracoes/pagamentos",            icon: CreditCard },
  { title: "Integrações",       url: "configuracoes/integracoes",           icon: Link2 },
];

// ─── Tipos de canais com bot IA ───────────────────────────────────────────────

interface BotChannel {
  channel_type: string;
  label: string;
  icon: React.ElementType;
}

const BOT_CHANNEL_META: Record<string, { label: string; icon: React.ElementType }> = {
  whatsapp:          { label: "WhatsApp",  icon: Phone     },
  instagram_dm:      { label: "Instagram", icon: Instagram },
  instagram_comment: { label: "Instagram (comentários)", icon: Instagram },
  facebook_dm:       { label: "Facebook",  icon: Facebook  },
  facebook_comment:  { label: "Facebook (comentários)",  icon: Facebook  },
};

// ─── Hook: canais com bot IA ativo ────────────────────────────────────────────

function useBotActiveChannels(clientId: string) {
  const dc = useDynamicClient();
  const [channels, setChannels] = useState<BotChannel[]>([]);

  useEffect(() => {
    if (!dc || !clientId) { setChannels([]); return; }

    // Canais dummy: nunca existirão em produção
    if (
      clientId === "00000000-0000-0000-0000-000000000099" ||
      clientId === "00000000-0000-0000-0000-000000000000"
    ) {
      setChannels([{ channel_type: "whatsapp", label: "WhatsApp", icon: Phone }]);
      return;
    }

    dc.from("agent_channel_configs")
      .select("channel_type")
      .eq("client_id", clientId)
      .eq("is_enabled", true)
      .then(({ data }) => {
        const result: BotChannel[] = (data ?? []).map((row: { channel_type: string }) => {
          const meta = BOT_CHANNEL_META[row.channel_type] ?? {
            label: row.channel_type,
            icon: Bot,
          };
          return { channel_type: row.channel_type, label: meta.label, icon: meta.icon };
        });
        setChannels(result);
      })
      .catch(() => setChannels([]));
  }, [dc, clientId]); // eslint-disable-line react-hooks/exhaustive-deps

  return channels;
}

// ─── BotStatusSection ─────────────────────────────────────────────────────────
// Exibe "Bot Online" com indicador pulsante apenas se algum canal tem bot IA ativo.
// Inclui sanfona para mostrar quais canais estão ativos.

function BotStatusSection({ slug: _slug, clientId }: { slug: string; clientId: string }) {
  const channels = useBotActiveChannels(clientId);
  const [expanded, setExpanded] = useState(false);

  if (channels.length === 0) return null;

  return (
    <div className="flex flex-col gap-1">
      {/* Linha principal: indicador + label + botão sanfona */}
      <button
        onClick={() => setExpanded(o => !o)}
        className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-xs font-semibold transition-colors bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
        title="Expandir para ver canais com bot ativo"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 bg-emerald-500" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        <Bot className="h-3.5 w-3.5 shrink-0" />
        <span className="flex-1 text-left truncate">Bot Online</span>
        <ChevronDown
          className={cn(
            "h-3 w-3 ml-auto shrink-0 opacity-70 transition-transform duration-200",
            expanded && "rotate-180"
          )}
        />
      </button>

      {/* Sanfona: lista de canais ativos */}
      <div
        className={cn(
          "overflow-hidden transition-all duration-200 ease-out",
          expanded ? "max-h-48 opacity-100" : "max-h-0 opacity-0"
        )}
      >
        <div className="pl-2 space-y-0.5 mt-0.5 border-l border-emerald-500/30 ml-3">
          {channels.map((ch) => (
            <div
              key={ch.channel_type}
              className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-emerald-400/80"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
              <ch.icon className="h-3 w-3 shrink-0" />
              <span className="truncate">{ch.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── AccordionGroup ───────────────────────────────────────────────────────────
// Grupo reutilizável com toggle accordion. Quando a sidebar está colapsada
// (modo ícone), sempre mostra os itens sem label.

interface AccordionGroupProps {
  label: string;
  collapsed: boolean;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

function AccordionGroup({ label, collapsed, defaultOpen = true, children }: AccordionGroupProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <SidebarGroup>
      {!collapsed && (
        <button
          onClick={() => setOpen(o => !o)}
          className="flex items-center justify-between w-full px-2 py-1 group"
        >
          <span className="text-xs font-semibold uppercase tracking-widest text-sidebar-foreground/50 group-hover:text-sidebar-foreground/80 transition-colors">
            {label}
          </span>
          {open
            ? <ChevronDown className="h-3 w-3 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/60 transition-colors" />
            : <ChevronRight className="h-3 w-3 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/60 transition-colors" />
          }
        </button>
      )}
      {(open || collapsed) && (
        <SidebarGroupContent>
          {children}
        </SidebarGroupContent>
      )}
    </SidebarGroup>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

export function PublicDashboardSidebar() {
  const { auth, slug } = useClientAuth();
  const { state } = useSidebar();
  const collapsed  = state === "collapsed";
  const location   = useLocation();

  const clientId = auth?.user?.client_id ?? auth?.id ?? "";

  // Status de atendimento — compartilhado com OmnichannelInboxPage via hook
  const { status: attendanceStatus, setStatus: setAttendanceStatus } = useAgentAttendance();

  const handleAgentStatusChange = useCallback(async (next: "online" | "offline") => {
    await setAttendanceStatus(next);
  }, [setAttendanceStatus]);

  const modules              = auth?.modules_config;
  const crmEnabled           = modules?.crm_enabled          === true;
  const agendaEnabled        = modules?.agenda_enabled        === true;
  const messagingEnabled     = modules?.messaging_enabled     === true;
  const chatbotEnabled       = modules?.automation_enabled    === true;
  const contentOpsEnabled    = modules?.content_ops_enabled   === true;
  const iaLegacyEnabled      = auth?.show_ia_content === true && !chatbotEnabled;
  const performanceOrganicoEnabled = modules?.performance_organico_enabled === true;

  const userRole      = auth?.user?.role ?? "viewer";
  const isSupportUser = !!(auth?.user?.email?.match(/^[a-z0-9]{10}@[a-z0-9.-]+\.[a-z]{2,}$/));

  const isActive = (url: string) => {
    const full = `/${slug}${url ? `/${url}` : ""}`;
    if (url === "") return location.pathname === `/${slug}`;
    return location.pathname === full || location.pathname.startsWith(full + "/");
  };

  const isInGroup = (urls: string[]) =>
    urls.some(url => isActive(url) || location.pathname.startsWith(`/${slug}/${url}`));

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">

      {/* ── Header ── */}
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex items-center gap-3 px-2 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-700 overflow-hidden">
            <img src="/icon.png" alt="C8 Logo" className="h-7 w-7 object-contain" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold leading-tight text-sidebar-foreground truncate">
                {auth?.company || auth?.name}
              </p>
              {!isSupportUser && (
                <p className="truncate text-xs text-muted-foreground">
                  {auth?.user?.full_name ?? auth?.user?.email ?? "Dashboard"}
                </p>
              )}
            </div>
          )}
        </div>
        {isSupportUser && !collapsed && (
          <div className="mx-2 mb-2 flex items-center gap-2 rounded-md bg-violet-600/40 border border-violet-400/70 px-3 py-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-violet-200" />
            <p className="text-sm font-bold text-white tracking-wide">Acesso de Suporte</p>
          </div>
        )}
      </SidebarHeader>

      <SidebarContent>

        {/* ── Dashboard ── */}
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isActive("")} tooltip="Dashboard">
                  <Link to={`/${slug}`} className="flex items-center gap-3">
                    <LayoutDashboard className="h-4 w-4" />
                    <span>Dashboard</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* ── Resultados ── */}
        <AccordionGroup label="Resultados" collapsed={collapsed} defaultOpen={true}>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={isActive("performance")} tooltip="Performance Anúncios">
                <Link to={`/${slug}/performance`} className="flex items-center gap-3">
                  <BarChart3 className="h-4 w-4" />
                  <span>Performance Anúncios</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>

            {performanceOrganicoEnabled && (
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isActive("performance-organico")} tooltip="Performance Orgânico">
                  <Link to={`/${slug}/performance-organico`} className="flex items-center gap-3">
                    <Globe className="h-4 w-4" />
                    <span>Performance Orgânico</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )}

            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={isActive("atendimento")} tooltip="Atendimento">
                <Link to={`/${slug}/atendimento`} className="flex items-center gap-3">
                  <MessageCircle className="h-4 w-4" />
                  <span>Atendimento</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </AccordionGroup>

        {/* ── CRM ── */}
        {crmEnabled && (
          <AccordionGroup
            label="CRM"
            collapsed={collapsed}
            defaultOpen={isInGroup(CRM_NAV.map(i => i.url))}
          >
            <SidebarMenu>
              {CRM_NAV.map(item => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={`/${slug}/${item.url}`} className="flex items-center gap-3">
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </AccordionGroup>
        )}

        {/* ── Agenda ── */}
        {agendaEnabled && (
          <AccordionGroup
            label="Agenda"
            collapsed={collapsed}
            defaultOpen={isInGroup(AGENDA_NAV.map(i => i.url))}
          >
            <SidebarMenu>
              {AGENDA_NAV.map(item => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={`/${slug}/${item.url}`} className="flex items-center gap-3">
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </AccordionGroup>
        )}

        {/* ── Mensagens ── */}
        {messagingEnabled && (
          <AccordionGroup
            label="Mensagens"
            collapsed={collapsed}
            defaultOpen={isInGroup(MENSAGENS_NAV.map(i => i.url))}
          >
            <SidebarMenu>
              {MENSAGENS_NAV.map(item => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={`/${slug}/${item.url}`} className="flex items-center gap-3">
                      <item.icon className="h-4 w-4 text-emerald-400" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </AccordionGroup>
        )}

        {/* ── Chatbot ── */}
        {chatbotEnabled && (
          <AccordionGroup
            label="Chatbot"
            collapsed={collapsed}
            defaultOpen={isInGroup(CHATBOT_NAV.map(i => i.url))}
          >
            <SidebarMenu>
              {CHATBOT_NAV.map(item => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={`/${slug}/${item.url}`} className="flex items-center gap-3">
                      <item.icon className="h-4 w-4 text-violet-400" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </AccordionGroup>
        )}

        {/* ── Conteúdo (Content Operations) ── */}
        {contentOpsEnabled && (
          <AccordionGroup
            label="Conteúdo"
            collapsed={collapsed}
            defaultOpen={isInGroup(CONTENT_OPS_NAV.map(i => i.url))}
          >
            <SidebarMenu>
              {CONTENT_OPS_NAV.map(item => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={`/${slug}/${item.url}`} className="flex items-center gap-3">
                      <item.icon className="h-4 w-4 text-violet-400" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </AccordionGroup>
        )}

        {/* ── Conteúdo IA (legado — apenas quando chatbot não está ativo) ── */}
        {iaLegacyEnabled && (
          <AccordionGroup
            label="Conteúdo IA"
            collapsed={collapsed}
            defaultOpen={false}
          >
            <SidebarMenu>
              {[
                { title: "Eventos",    url: "eventos",   icon: LayoutDashboard },
                { title: "Promoções",  url: "promocoes", icon: LayoutDashboard },
                { title: "Sugestões",  url: "sugestoes", icon: LayoutDashboard },
                { title: "Avisos",     url: "avisos",    icon: LayoutDashboard },
              ].map(item => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={`/${slug}/${item.url}`} className="flex items-center gap-3">
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </AccordionGroup>
        )}

        {/* ── Configurações ── */}
        <AccordionGroup
          label="Configurações"
          collapsed={collapsed}
          defaultOpen={isInGroup(CONFIG_NAV.map(i => i.url))}
        >
          <SidebarMenu>
            {CONFIG_NAV.filter(item => {
              // Usuários e Pagamentos: apenas owner/admin
              if (
                item.url === "configuracoes/usuarios" ||
                item.url === "configuracoes/pagamentos"
              ) {
                return ["owner", "admin"].includes(userRole);
              }
              return true;
            }).map(item => (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                  <Link to={`/${slug}/${item.url}`} className="flex items-center gap-3">
                    <item.icon className="h-4 w-4" />
                    <span>{item.title}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </AccordionGroup>

      </SidebarContent>

      {/* ── Footer ── */}
      <SidebarFooter className="border-t border-sidebar-border space-y-2 py-3">

        {/* Bot Online — visível quando chatbot OU conteúdo IA legado estão ativos */}
        {(chatbotEnabled || iaLegacyEnabled) && !collapsed && clientId && (
          <div className="px-2">
            <BotStatusSection slug={slug} clientId={clientId} />
          </div>
        )}

        {/* Atendimento: online/offline — visível quando mensagens está ativo */}
        {messagingEnabled && !collapsed && (
          <div className="px-2">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-[10px] text-muted-foreground">Atendimento</span>
              <AgentStatusToggle
                status={attendanceStatus}
                onStatusChange={handleAgentStatusChange}
              />
            </div>
          </div>
        )}

        {/* Usuário / Suporte */}
        {isSupportUser ? (
          !collapsed ? (
            <div className="px-2">
              <div className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-xs font-semibold bg-violet-500/15 text-violet-400">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{auth?.user?.full_name || "Suporte"}</span>
                <ShieldCheck className="h-3 w-3 ml-auto shrink-0 opacity-60" />
              </div>
            </div>
          ) : (
            <div className="flex justify-center py-1">
              <ShieldCheck className="h-3.5 w-3.5 text-violet-400" title="Acesso de Suporte" />
            </div>
          )
        ) : (
          !collapsed ? (
            <div className="flex items-center gap-2 px-4">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              <p className="text-[10px] text-muted-foreground/60 capitalize truncate">
                {auth?.user?.role}
              </p>
            </div>
          ) : (
            <div className="flex justify-center py-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
            </div>
          )
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
