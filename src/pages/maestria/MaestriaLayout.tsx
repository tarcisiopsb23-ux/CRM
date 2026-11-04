/**
 * MaestriaLayout
 *
 * Layout compartilhado para todas as sub-páginas do módulo Maestr.IA.
 * - Client picker via ?client= URL param
 * - Role guard: apenas owner / admin / manager têm acesso
 * - Sub-nav com links para as 5 seções
 * - Passa clientId + organizationId via Outlet context
 */

import { useSearchParams, Outlet, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useClients } from "@/hooks/useClients";
import { useOrganization } from "@/hooks/useOrganization";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NavLink } from "@/components/NavLink";
import { Bot, BookOpen, GitBranch, MessageSquare, Zap, ShieldOff } from "lucide-react";
import { cn } from "@/lib/utils";

export type MaestriaOutletContext = {
  clientId: string;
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
  const { data: clients = [] } = useClients(organizationId);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  // Role guard
  const role = profile?.role;
  const allowed = role === "owner" || role === "admin" || role === "manager";

  // Current client from URL; default to first client when not set
  const clientIdParam = searchParams.get("client");
  const clientId = clientIdParam ?? (clients[0]?.id ?? "");

  useEffect(() => {
    if (!clientIdParam && clients.length > 0) {
      const next = new URLSearchParams(searchParams);
      next.set("client", clients[0].id);
      setSearchParams(next, { replace: true });
    }
  }, [clientIdParam, clients, searchParams, setSearchParams]);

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

  function handleClientChange(value: string) {
    const next = new URLSearchParams(searchParams);
    next.set("client", value);
    setSearchParams(next, { replace: true });
  }

  return (
    <div className="space-y-6">
      {/* ── Cabeçalho ── */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1">
          <h1 className="font-display text-2xl font-bold text-foreground flex items-center gap-2">
            <Bot className="h-6 w-6 text-primary" />
            Maestr.IA
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configurações do agente de IA por cliente
          </p>
        </div>

        {/* Client picker */}
        {clients.length > 0 && (
          <div className="w-full sm:w-64">
            <Select value={clientId} onValueChange={handleClientChange}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione o cliente" />
              </SelectTrigger>
              <SelectContent>
                {clients.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.company || c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* ── Sub-nav ── */}
      <nav className="flex gap-1 border-b border-border/60 pb-0 overflow-x-auto">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={`${to}${clientId ? `?client=${clientId}` : ""}`}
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
      {clientId && organizationId ? (
        <Outlet context={{ clientId, organizationId } satisfies MaestriaOutletContext} />
      ) : (
        <div className="text-center py-16 text-muted-foreground">
          <p className="text-sm">Nenhum cliente encontrado.</p>
          <p className="text-xs mt-1">
            Cadastre um cliente primeiro para configurar o Maestr.IA.
          </p>
        </div>
      )}
    </div>
  );
}
