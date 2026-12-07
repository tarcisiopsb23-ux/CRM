/**
 * useAgentAttendance
 *
 * Hook compartilhado para gerenciar o status de atendimento (online/offline).
 * Escuta mudanças em realtime para que sidebar e caixa de entrada fiquem
 * sempre sincronizados sem refresh.
 */

import { useState, useEffect, useCallback } from "react";
import { useClientAuth } from "@/hooks/useClientAuth";
import { useDynamicClient } from "@/hooks/useDynamicClient";

export type AttendanceStatus = "online" | "offline";

interface UseAgentAttendanceReturn {
  status: AttendanceStatus;
  setStatus: (s: AttendanceStatus) => Promise<void>;
  loading: boolean;
}

export function useAgentAttendance(): UseAgentAttendanceReturn {
  const { auth } = useClientAuth();
  const dc = useDynamicClient();
  const userId = auth?.user?.id ?? null;
  const clientId = auth?.user?.client_id ?? null;

  const [status, setStatusState] = useState<AttendanceStatus>("offline");
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    if (!userId || !dc) { setLoading(false); return; }
    dc.rpc("get_crm_user_attendance", { p_crm_user_id: userId })
      .then(({ data, error }) => {
        if (!error && (data === "online" || data === "offline")) {
          setStatusState(data as AttendanceStatus);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [userId, dc]);

  useEffect(() => { load(); }, [load]);

  // Realtime: sincroniza entre sidebar e inbox
  useEffect(() => {
    if (!userId || !dc || !clientId) return;
    const channel = dc
      .channel(`attendance-${userId}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "client_crm_user_attendance",
        filter: `client_id=eq.${clientId}`,
      }, () => load())
      .subscribe();
    return () => { dc.removeChannel(channel); };
  }, [userId, dc, clientId, load]);

  const setStatus = useCallback(
    async (next: AttendanceStatus) => {
      if (!userId || !dc) return;
      setStatusState(next);
      const { error } = await dc.rpc("set_crm_user_attendance", {
        p_status:       next,
        p_crm_user_id: userId,
      });
      if (error) {
        console.error("[useAgentAttendance] erro:", error);
        setStatusState((prev) => prev === next ? (next === "online" ? "offline" : "online") : prev);
      }
    },
    [userId, dc]
  );

  return { status, setStatus, loading };
}
