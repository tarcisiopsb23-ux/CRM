/**
 * PublicDashboardSidebar
 *
 * Todos os grupos têm accordion expansível (clica no label, expande/recolhe).
 * CRM, Agenda, IA e Configurações começam abertos.
 * Resultados começa aberto e tem toggle.
 */

import { useState, useCallback, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  LayoutDashboard, BarChart3, MessageCircle, MessageSquare,
  Settings, Users, GitMerge, Package,
  Bot, ChevronDown, ChevronRight, Link2, CreditCard,
  ShieldCheck, CalendarCheck, ListChecks, Link as LinkIcon,
  Inbox, BookOpen, Instagram, Wifi, ImagePlay, FileText, GitBranch, Globe,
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

// ─── Nav definitions ──────────────────────────────────────────────────────────

const RESULTADOS_NAV = [
  { title: "Performance Anúncios",   url: "performance",          icon: BarChart3 },
  { title: "Performance Orgânico",   url: "performance-organico", icon: Globe },
  { title: "Atendimento",            url: "atendimento",          icon: MessageCircle },
];

const CRM_NAV = [
  { title: "Clientes",          url: "crm/clientes",  icon: Users },
  { title: "Pipeline",           url: "crm/pipeline",  icon: GitMerge },
  { title: "Produtos/Serviços", url: "crm/produtos",  icon: Package },
  { title: "Formulários",       url: "configuracoes/formularios", icon: ListChecks },
];

const CRM_CONFIG_NAV = [
  { title: "Campos",   url: "crm/campos",   icon: Settings },
  { title: "Funis",    url: "crm/funis",    icon: GitMerge },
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

const CONFIG_NAV = [
  { title: "Configurações",     url: "configuracoes",                       icon: Settings },
  { title: "Usuários",          url: "configuracoes/usuarios",              icon: Users },
  { title: "Pagamentos",        url: "configuracoes/pagamentos",            icon: CreditCard },
  { title: "Integrações",       url: "configuracoes/integracoes",           icon: Link2 },
  { title: "Meta App Review",   url: "meta-review",                         icon: ShieldCheck },
];

// ─── Bot Toggle (footer rápido) ───────────────────────────────────────────────
// Toggle compacto no footer da sidebar — lê/escreve bot_active em client_ai_settings.
// ─── BotStatusIndicator ──────────────────────────────────────────────────────
// Lê agent_configs (mesma tabela que a página Canais usa via get_agent_channel_config).
// Somente leitura — a configuração é feita na página Canais.

function BotStatusIndicator() {
  const dc = useDynamicClient();
  const { auth } = useClientAuth();
  const clientId = auth?.user?.client_id ?? auth?.id ?? "";
  const [channels, setChannels] = useState<string[]>([]);
  const [hasRecord, setHasRecord] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const CHANNEL_LABELS: Record<string, string> = {
    whatsapp:  "WhatsApp",
    instagram: "Instagram",
    facebook:  "Facebook",
  };

  const load = useCallback(() => {
    if (!dc || !clientId) return;
    dc.from("agent_configs")
      .select("handles_whatsapp, handles_instagram, handles_facebook")
      .eq("client_id", clientId)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) { setHasRecord(false); setChannels([]); return; }
        setHasRecord(true);
        const active: string[] = [];
        if (data.handles_whatsapp)  active.push("whatsapp");
        if (data.handles_instagram) active.push("instagram");
        if (data.handles_facebook)  active.push("facebook");
        setChannels(active);
      })
      .catch(() => { setHasRecord(false); setChannels([]); });
  }, [dc, clientId]);

  useEffect(() => { load(); }, [load]);

  // Realtime
  useEffect(() => {
    if (!dc || !clientId) return;
    const ch = dc.channel(`bot-status-${clientId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_configs", filter: `client_id=eq.${clientId}` }, () => load())
      .subscribe();
    return () => { dc.removeChannel(ch); };
  }, [dc, clientId, load]);

  // Não mostra nada se não houver registro algum (cliente sem chatbot configurado)
  if (!hasRecord) return null;

  const isActive = channels.length > 0;

  return (
    <div className="flex flex-col gap-1">
      <button
        onClick={() => isActive && setExpanded(o => !o)}
        className={cn(
          "flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-xs font-semibold transition-colors",
          isActive
            ? "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
            : "bg-slate-500/15 text-slate-400"
        )}
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {isActive && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 bg-emerald-500" />}
          <span className={cn("relative inline-flex h-2 w-2 rounded-full", isActive ? "bg-emerald-500" : "bg-slate-500")} />
        </span>
        <Bot className="h-3.5 w-3.5 shrink-0" />
        <span className="flex-1 text-left truncate">{isActive ? "Bot Ativo" : "Bot Desativado"}</span>
        {isActive && <Wifi className="h-3 w-3 ml-auto shrink-0" />}
        {isActive && <ChevronDown className={cn("h-3 w-3 shrink-0 opacity-70 transition-transform duration-200", expanded && "rotate-180")} />}
      </button>
      {isActive && expanded && (
        <div className="pl-2 space-y-0.5 border-l border-emerald-500/30 ml-3">
          {channels.map(ch => (
            <div key={ch} className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-emerald-400/80">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
              <span className="truncate">{CHANNEL_LABELS[ch] ?? ch}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── CrmConfigSubGroup ───────────────────────────────────────────────────────
// Sub-grupo "Configurações" dentro do CRM com Campos, Etapas e Funis.

function CrmConfigSubGroup({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const isActive = (url: string) => location.pathname.includes(url);

  return (
    <SidebarMenuItem>
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-3 w-full px-2 py-1.5 rounded-md text-sm text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors"
      >
        <Settings className="h-4 w-4 shrink-0" />
        <span className="flex-1 text-left">Configurações</span>
        <ChevronDown className={cn("h-3 w-3 opacity-60 transition-transform duration-200", open && "rotate-180")} />
      </button>
      {open && (
        <div className="ml-6 mt-0.5 space-y-0.5 border-l border-sidebar-border pl-2">
          {CRM_CONFIG_NAV.map(item => (
            <Link
              key={item.title}
              to={`/${slug}/${item.url}`}
              className={cn(
                "flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors",
                isActive(item.url)
                  ? "bg-sidebar-accent text-sidebar-foreground font-medium"
                  : "text-sidebar-foreground/60 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
              )}
            >
              <item.icon className="h-3.5 w-3.5 shrink-0" />
              <span>{item.title}</span>
            </Link>
          ))}
        </div>
      )}
    </SidebarMenuItem>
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
  const collapsed = state === "collapsed";
  const location  = useLocation();

  const { status: agentStatus, setStatus: handleAgentStatusChange } = useAgentAttendance();

  const modules       = auth?.modules_config;
  const crmEnabled       = modules?.crm_enabled    === true;
  const agendaEnabled    = modules?.agenda_enabled  === true;
  const messagingEnabled = modules?.messaging_enabled === true;
  const chatbotEnabled   = modules?.automation_enabled === true;
  // Legado: mostrar Conteúdo IA apenas se show_ia_content=true E chatbot não estiver ativo
  const contentOpsEnabled  = modules?.content_ops_enabled  === true;
  const iaLegacyEnabled  = auth?.show_ia_content === true && !chatbotEnabled;
  const performanceOrganicoEnabled = modules?.performance_organico_enabled === true;

  const userRole      = auth?.user?.role ?? "viewer";

  const isSupportUser = !!(auth?.user?.email?.match(/^[a-z0-9]{10}@[a-z0-9.-]+\.[a-z]{2,}$/));

  const isActive = (url: string) => {
    const full = `/${slug}${url ? `/${url}` : ""}`;
    if (url === "") return location.pathname === `/${slug}`;
    return location.pathname === full || location.pathname.startsWith(full + "/");
  };

  // Detecta qual grupo tem a rota ativa para abrir automaticamente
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

        {/* ── Dashboard (item avulso, fora de qualquer grupo) ── */}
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

        {/* ── Performance ── */}
        <AccordionGroup label="Performance" collapsed={collapsed} defaultOpen={true}>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={isActive("performance")} tooltip="Anúncios">
                <Link to={`/${slug}/performance`} className="flex items-center gap-3">
                  <BarChart3 className="h-4 w-4" />
                  <span>Anúncios</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>

            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={isActive("performance-organico")} tooltip="Orgânico">
                <Link to={`/${slug}/performance-organico`} className="flex items-center gap-3">
                  <Globe className="h-4 w-4" />
                  <span>Orgânico</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>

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
              {/* Sub-grupo Configurações */}
              {!collapsed && (
                <CrmConfigSubGroup slug={slug} />
              )}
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

        {/* ── Mensagens (novo) ── */}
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

        {/* ── Chatbot (novo) ── */}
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

        {/* ── Conteúdo IA (legado — exibido apenas quando chatbot não está ativo) ── */}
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
              if (item.url === "configuracoes/usuarios" || item.url === "configuracoes/pagamentos") {
                if (!["owner", "admin"].includes(userRole)) return false;
              }
              // Pagamentos: oculto para clientes com acesso gratuito
              if (item.url === "configuracoes/pagamentos" && auth?.c8_free_access === true) {
                return false;
              }
              // Meta App Review: apenas admin/owner
              if (item.url === "meta-review") {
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
        {/* Bot status — somente leitura, reflete agent_channel_configs */}
        {!collapsed && (
          <div className="px-2">
            <BotStatusIndicator />
          </div>
        )}
        {/* Atendimento: status do agente — visível quando messaging ativo e sidebar expandida */}
        {messagingEnabled && !collapsed && (
          <div className="px-2">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-[10px] text-muted-foreground">Atendimento</span>
              <AgentStatusToggle status={agentStatus} onStatusChange={handleAgentStatusChange} />
            </div>
          </div>
        )}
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
        ) : null}
      </SidebarFooter>
    </Sidebar>
  );
}
