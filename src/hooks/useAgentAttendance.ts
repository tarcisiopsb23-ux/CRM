/**
 * useAgentAttendance
 *
 * Hook compartilhado para gerenciar o status de atendimento (online/offline)
 * do usuário CRM autenticado.
 *
 * - Lê o status atual do banco via RPC `get_crm_user_attendance`
 * - Persiste alterações via RPC `set_crm_user_attendance`
 * - Expõe `status` e `setStatus` para uso no sidebar e na caixa de entrada
 * - O n8n consulta a tabela `client_crm_user_attendance` para saber
 *   quais agentes podem receber conversas no hobin round
 */

import { useState, useEffect, useCallback } from "react";
import { useClientAuth } from "@/hooks/useClientAuth";
import { supabase } from "@/lib/supabase";

export type AttendanceStatus = "online" | "offline";

interface UseAgentAttendanceReturn {
  status: AttendanceStatus;
  setStatus: (s: AttendanceStatus) => Promise<void>;
  loading: boolean;
}

export function useAgentAttendance(): UseAgentAttendanceReturn {
  const { auth } = useClientAuth();
  const userId = auth?.user?.id ?? null;

  const [status, setStatusState] = useState<AttendanceStatus>("offline");
  const [loading, setLoading] = useState(true);

  // Carrega status persistido ao montar
  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }

    supabase
      .rpc("get_crm_user_attendance", { p_crm_user_id: userId })
      .then(({ data, error }) => {
        if (!error && (data === "online" || data === "offline")) {
          setStatusState(data as AttendanceStatus);
        }
      })
      .catch(() => {/* silencioso — mantém offline */})
      .finally(() => setLoading(false));
  }, [userId]);

  const setStatus = useCallback(
    async (next: AttendanceStatus) => {
      if (!userId) return;

      // Otimista: atualiza UI imediatamente
      setStatusState(next);

      const { error } = await supabase.rpc("set_crm_user_attendance", {
        p_status:       next,
        p_crm_user_id: userId,
      });

      if (error) {
        console.error("[useAgentAttendance] set_crm_user_attendance:", error);
        // Reverte em caso de erro
        setStatusState((prev) => (prev === next ? (next === "online" ? "offline" : "online") : prev));
      }
    },
    [userId]
  );

  return { status, setStatus, loading };
}
