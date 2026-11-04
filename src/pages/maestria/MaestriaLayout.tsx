/**
 * MaestriaLayout
 *
 * Layout compartilhado para todas as sub-páginas do módulo Maestr.IA.
 * Configura o bot da própria agência — sem seletor de cliente.
 * - Role guard: apenas owner / admin / manager têm acesso
 * - Sub-nav com links para as 5 seções
 * - Passa organizationId via Outlet context
 */

import { Outlet } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/hooks/useOrganization";
import { NavLink } from "@/components/NavLink";
import { Bot, BookOpen, GitBranch, MessageSquare, Zap, ShieldOff } from "lucide-react";
import { cn } from "@/lib/utils";

export type MaestriaOutletContext = {
  organizationId: string;
};

const NAV_ITEMS = [
  { to: "/maestria/bot",           label: "Config. do Bot",        icon: Bot },
  { to: "/maestria/knowledge",     label: "Base de Conhecimento",  icon: BookOpen },
  { to: "/maestria/flow",          label: "Flow Builder",          icon: GitBranch },
  { to: "/maestria/templates",     label: "Templates WhatsApp",    icon: MessageSquare },
  { to: "/maestria/quick-replies", label: "Respostas Rápidas",     icon: Zap },
];

export function MaestriaLayout() {
  const { profile } = useAuth();
  const organizationId = useOrganization();

  // Role guard
  const role = profile?.role;
  const allowed = role === "owner" || role === "admin" || role === "manager";

  if (!allowed) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <ShieldOff className="h-12 w-12 text-muted-foreground opacity-40" />
        <h2 className="text-lg font-semibold">Acesso negado</h2>
        <p className="text-sm text-muted-foreground text-center max-w-xs">
          Apenas proprietários, administradores e gerentes podem acessar as
          configurações do Maestr.IA.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Cabeçalho ── */}
      <div>
        <h1 className="font-display text-2xl font-bold text-foreground flex items-center gap-2">
          <Bot className="h-6 w-6 text-primary" />
          Maestr.IA
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Configurações do Agente — canais da agência
        </p>
      </div>

      {/* ── Sub-nav ── */}
      <nav className="flex gap-1 border-b border-border/60 pb-0 overflow-x-auto">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={cn(
              "flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-muted-foreground",
              "whitespace-nowrap rounded-t-md border-b-2 border-transparent",
              "hover:text-foreground hover:bg-muted/40 transition-colors",
            )}
            activeClassName="text-foreground border-b-2 border-primary bg-muted/40"
            end={false}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </NavLink>
        ))}
      </nav>

      {/* ── Conteúdo ── */}
      {organizationId ? (
        <Outlet context={{ organizationId } satisfies MaestriaOutletContext} />
      ) : (
        <div className="text-center py-16 text-muted-foreground">
          <p className="text-sm">Organização não encontrada.</p>
        </div>
      )}
    </div>
  );
}
