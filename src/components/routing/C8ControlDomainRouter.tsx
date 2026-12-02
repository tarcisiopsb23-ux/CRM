/**
 * C8ControlDomainRouter
 *
 * No domínio app.c8control.com.br, /login aponta para a tela
 * genérica C8LoginPage. As demais rotas já usam /:slug/* diretamente.
 */

import { useEffect } from "react";
import { useNavigate, useLocation, Outlet } from "react-router-dom";

const C8_CONTROL_HOSTNAMES = ["app.c8control.com.br"];

function isC8ControlDomain(): boolean {
  return C8_CONTROL_HOSTNAMES.includes(window.location.hostname);
}

export function C8ControlDomainRouter() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!isC8ControlDomain()) return;
    // Neste projeto /login já é a C8LoginPage — nada a fazer
  }, [location.pathname, navigate]);

  return <Outlet />;
}

export function useIsC8ControlDomain(): boolean {
  return isC8ControlDomain();
}
