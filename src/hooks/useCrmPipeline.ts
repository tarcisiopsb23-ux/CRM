import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export interface CrmPipelineStage {
  id: string;
  client_id: string;
  name: string;
  order: number;
  color: string;
  created_at: string;
  pipeline_id?: string | null;
}

export interface CrmPipeline {
  id: string;
  client_id: string;
  organization_id: string;
  name: string;
  description: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
  conversion_stage_id: string | null;
}

export interface CrmDeal {
  id: string;
  client_id: string;
  contact_id: string | null;
  product_id: string | null;
  stage_id: string | null;
  title: string | null;
  value: number;
  status: "open" | "won" | "lost";
  notes: string | null;
  expected_close_date: string | null;
  created_at: string;
  updated_at: string;
  // joins opcionais
  contact?: { name: string } | null;
  product?: { name: string; price: number } | null;
}

/**
 * Etapas padrão provisionadas para todo novo funil / novo cliente (Banco A).
 */
export const DEFAULT_STAGES: Array<Omit<CrmPipelineStage, "id" | "created_at">> = [
  { client_id: "", name: "Leads",        color: "#3b82f6", order: 0 },
  { client_id: "", name: "Qualificados", color: "#8b5cf6", order: 1 },
  { client_id: "", name: "Proposta",     color: "#f59e0b", order: 2 },
  { client_id: "", name: "Negocia\u00e7\u00e3o",   color: "#f97316", order: 3 },
  { client_id: "", name: "Fechado",      color: "#22c55e", order: 4 },
  { client_id: "", name: "Sem Sucesso",  color: "#ef4444", order: 5 },
];

/** Resolve o organization_id do cliente (explicito, ou a partir das tabelas do Banco A) */
async function resolveOrgId(clientId: string, explicit?: string | null): Promise<string> {
  if (explicit) return explicit;
  const { data: pipe } = await supabase
    .from("client_crm_pipelines")
    .select("organization_id")
    .eq("client_id", clientId)
    .limit(1)
    .maybeSingle();
  if (pipe?.organization_id) return pipe.organization_id as string;
  const { data: client } = await supabase
    .from("clients")
    .select("organization_id")
    .eq("id", clientId)
    .maybeSingle();
  if (client?.organization_id) return client.organization_id as string;
  throw new Error("organization_id não encontrado para o cliente");
}

export function useCrmPipeline(clientId: string | undefined, organizationId?: string | null) {
  const qc = useQueryClient();
  const stagesQk  = ["client_crm_pipeline_stages", clientId];
  const dealsQk   = ["client_crm_deals", clientId];
  const pipesQk   = ["client_crm_pipelines", clientId];

  // ── Pipelines (funis) ──────────────────────────────────────────────────────

  const pipelinesQuery = useQuery<CrmPipeline[]>({
    queryKey: pipesQk,
    queryFn: async () => {
      if (!clientId) return [];
      const { data, error } = await supabase
        .from("client_crm_pipelines")
        .select("*")
        .eq("client_id", clientId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CrmPipeline[];
    },
    enabled: !!clientId,
    staleTime: 60_000,
  });

  // ── Stages ─────────────────────────────────────────────────────────────────

  const stagesQuery = useQuery<CrmPipelineStage[]>({
    queryKey: stagesQk,
    queryFn: async () => {
      if (!clientId) return [];
      const { data, error } = await supabase
        .from("client_crm_pipeline_stages")
        .select("*")
        .eq("client_id", clientId)
        .order("order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CrmPipelineStage[];
    },
    enabled: !!clientId,
    staleTime: 60_000,
  });

  // ── Auto-provisionamento do funil padrão ─────────────────────────────────
  // Quando não há etapas para o cliente, cria (uma única vez) o funil padrão
  // "Pipeline de Vendas" e as etapas DEFAULT_STAGES vinculadas a ele.
  const provisionAttemptedRef = useRef(false);

  const provisionDefault = useMutation({
    mutationFn: async (cid: string) => {
      // Re-confirma que não há etapas (evita duplicar em corrida de abas)
      const { count } = await supabase
        .from("client_crm_pipeline_stages")
        .select("id", { count: "exact", head: true })
        .eq("client_id", cid);
      if ((count ?? 0) > 0) return;

      const orgId = await resolveOrgId(cid, organizationId);

      // Reutiliza funil existente (padrão ou primeiro); senão cria
      const { data: existing } = await supabase
        .from("client_crm_pipelines")
        .select("id")
        .eq("client_id", cid)
        .order("is_default", { ascending: false })
        .limit(1)
        .maybeSingle();

      let pipelineId = existing?.id as string | undefined;
      if (!pipelineId) {
        const { data: created, error: pipeErr } = await supabase
          .from("client_crm_pipelines")
          .insert({
            client_id: cid,
            organization_id: orgId,
            name: "Funil de Vendas Padr\u00e3o",
            is_default: true,
          })
          .select("id")
          .single();
        if (pipeErr) throw pipeErr;
        pipelineId = created.id;
      }

      const payload = DEFAULT_STAGES.map(s => ({
        client_id: cid,
        organization_id: orgId,
        pipeline_id: pipelineId,
        name: s.name,
        color: s.color,
        order: s.order,
      }));
      const { error: stageErr } = await supabase
        .from("client_crm_pipeline_stages")
        .insert(payload);
      if (stageErr) throw stageErr;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: stagesQk });
      qc.invalidateQueries({ queryKey: pipesQk });
    },
  });

  useEffect(() => {
    if (!clientId || provisionAttemptedRef.current) return;
    if (!stagesQuery.data || stagesQuery.isLoading) return;
    if (stagesQuery.data.length === 0) {
      provisionAttemptedRef.current = true;
      provisionDefault.mutate(clientId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, stagesQuery.data, stagesQuery.isLoading]);

  const createStage = useMutation({
    mutationFn: async (input: {
      client_id: string;
      pipeline_id: string;
      name: string;
      order: number;
      color?: string;
      organization_id?: string | null;
    }) => {
      const orgId = input.organization_id ?? await resolveOrgId(input.client_id, organizationId);
      const { data, error } = await supabase
        .from("client_crm_pipeline_stages")
        .insert({
          client_id: input.client_id,
          organization_id: orgId,
          pipeline_id: input.pipeline_id,
          name: input.name,
          order: input.order,
          color: input.color ?? "#6366f1",
        })
        .select()
        .single();
      if (error) throw error;
      return data as CrmPipelineStage;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: stagesQk }),
  });

  const updateStage = useMutation({
    mutationFn: async ({ id, ...patch }: Partial<CrmPipelineStage> & { id: string }) => {
      const { error } = await supabase
        .from("client_crm_pipeline_stages")
        .update(patch)
        .eq("id", id)
        .eq("client_id", clientId ?? "");
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: stagesQk }),
  });

  const removeStage = useMutation({
    mutationFn: async (id: string) => {
      // Move deals órfãos para null antes de deletar
      await supabase
        .from("client_crm_deals")
        .update({ stage_id: null })
        .eq("stage_id", id);
      const { error } = await supabase
        .from("client_crm_pipeline_stages")
        .delete()
        .eq("id", id)
        .eq("client_id", clientId ?? "");
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: stagesQk });
      qc.invalidateQueries({ queryKey: dealsQk });
    },
  });

  // ── Deals ─────────────────────────────────────────────────────────────────

  const dealsQuery = useQuery<CrmDeal[]>({
    queryKey: dealsQk,
    queryFn: async () => {
      if (!clientId) return [];
      const { data, error } = await supabase
        .from("client_crm_deals")
        .select("*, contact:client_crm_contacts(name), product:client_crm_products(name, price)")
        .eq("client_id", clientId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as CrmDeal[];
    },
    enabled: !!clientId,
    staleTime: 30_000,
  });

  const createDeal = useMutation({
    mutationFn: async (input: {
      client_id: string;
      stage_id: string;
      title?: string;
      contact_id?: string | null;
      product_id?: string | null;
      value?: number;
    }) => {
      const orgId = await resolveOrgId(input.client_id, organizationId);
      const { data, error } = await supabase
        .from("client_crm_deals")
        .insert({
          client_id: input.client_id,
          organization_id: orgId,
          stage_id: input.stage_id,
          title: input.title ?? null,
          contact_id: input.contact_id ?? null,
          product_id: input.product_id ?? null,
          value: input.value ?? 0,
          status: "open",
        })
        .select()
        .single();
      if (error) throw error;
      return data as CrmDeal;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: dealsQk }),
  });

  const moveDeal = useMutation({
    mutationFn: async ({ id, stage_id }: { id: string; stage_id: string }) => {
      const { error } = await supabase
        .from("client_crm_deals")
        .update({ stage_id })
        .eq("id", id)
        .eq("client_id", clientId ?? "");
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: dealsQk }),
  });

  const updateDeal = useMutation({
    mutationFn: async ({ id, ...patch }: Partial<CrmDeal> & { id: string }) => {
      const { error } = await supabase
        .from("client_crm_deals")
        .update(patch)
        .eq("id", id)
        .eq("client_id", clientId ?? "");
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: dealsQk }),
  });

  const removeDeal = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("client_crm_deals")
        .delete()
        .eq("id", id)
        .eq("client_id", clientId ?? "");
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: dealsQk }),
  });

  const stagesData   = useMemo(() => stagesQuery.data ?? [], [stagesQuery.data]);
  const dealsData    = useMemo(() => dealsQuery.data ?? [], [dealsQuery.data]);
  const pipelinesData = useMemo(() => pipelinesQuery.data ?? [], [pipelinesQuery.data]);

  return {
    stages: stagesData,
    stagesLoading: stagesQuery.isLoading,
    deals: dealsData,
    dealsLoading: dealsQuery.isLoading,
    pipelines: pipelinesData,
    pipelinesLoading: pipelinesQuery.isLoading,
    createStage, updateStage, removeStage, provisionDefault,
    createDeal, moveDeal, updateDeal, removeDeal,
  };
}
