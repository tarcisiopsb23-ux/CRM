/**
 * C8ControlDomainRouter
 *
 * Lida com acessos vindos de c8control.com.br.
 * As rotas do cliente já estão mapeadas diretamente em App.tsx como /:slug/*,
 * portanto não há necessidade de redirecionar para /public/dashboard/.
 *
 * Este componente apenas normaliza casos especiais de domínio custom:
 *   - Raiz sem slug → /login
 *   - Qualquer rota /public/dashboard/slug → /:slug (compatibilidade retroativa)
 */

import { useEffect } from "react";
import { useNavigate, useLocation, Outlet } from "react-router-dom";

const C8_CONTROL_HOSTNAMES = [
  "app.c8control.com.br",
];

function isC8ControlDomain(): boolean {
  return C8_CONTROL_HOSTNAMES.includes(window.location.hostname);
}

export function C8ControlDomainRouter() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const pathname = location.pathname;

<<<<<<< HEAD
    // Rota legada: /public/dashboard/<slug>[/...] → redireciona para /<slug>[/...]
    if (pathname.startsWith("/public/dashboard/")) {
      const withoutPrefix = pathname.replace(/^\/public\/dashboard/, "");
      navigate(withoutPrefix || "/", { replace: true });
=======
    // Já está numa rota /public/dashboard — não redireciona novamente
    if (pathname.startsWith("/public/dashboard")) return;

    // Rotas internas do próprio domínio — não redirecionar
    if (pathname === "/c8-login" || pathname.startsWith("/c8-login")) return;
    if (pathname === "/c8control-home") return;

    // /login no domínio c8control → tela de login genérica do cliente
    if (pathname === "/login") {
      navigate("/c8-login", { replace: true });
      return;
    }

    // Extrai o slug do primeiro segmento do path
    const parts = pathname.replace(/^\//, "").split("/");
    const slug  = parts[0];
    const rest  = parts.slice(1).join("/");

    if (!slug) {
      navigate("/c8control-home", { replace: true });
>>>>>>> maestria/main
      return;
    }

    if (!isC8ControlDomain()) return;

    // Raiz do domínio custom sem slug → login geral
    if (pathname === "/" || pathname === "") {
      navigate("/login", { replace: true });
    }
  }, [location.pathname, navigate]);

  return <Outlet />;
}

/**
 * Hook para uso em componentes que precisam saber se estão
 * sendo acessados pelo domínio c8control.com.br.
 */
export function useIsC8ControlDomain(): boolean {
  return isC8ControlDomain();
}
