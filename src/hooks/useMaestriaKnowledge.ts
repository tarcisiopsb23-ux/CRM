/**
 * useMaestriaKnowledge
 *
 * Hook para gerenciar a base de conhecimento do agente IA por cliente.
 * Cobre as quatro tabelas estruturadas:
 *   - client_knowledge_faqs
 *   - client_knowledge_policies
 *   - client_knowledge_services
 *   - client_knowledge_schedules
 *
 * Nota: client_quick_replies é gerenciado inline na QuickRepliesPage.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

// ── Tipos ─────────────────────────────────────────────────────────────────────

export interface KnowledgeFaq {
  id: string;
  client_id: string;
  organization_id: string;
  question: string;
  answer: string;
  keywords: string[];
  category: string | null;
  priority: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface KnowledgePolicy {
  id: string;
  client_id: string;
  organization_id: string;
  title: string;
  content: string;
  policy_type: 'devolucao' | 'entrega' | 'pagamento' | 'privacidade' | 'cancelamento' | 'geral';
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeService {
  id: string;
  client_id: string;
  organization_id: string;
  name: string;
  description: string;
  price_info: string | null;
  duration_info: string | null;
  availability: string | null;
  category: string | null;
  keywords: string[];
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeSchedule {
  id: string;
  client_id: string;
  organization_id: string;
  day_of_week: number; // 0 = Dom, 1 = Seg ... 6 = Sáb
  opens_at: string | null;
  closes_at: string | null;
  is_closed: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ── Inputs de insert/update ───────────────────────────────────────────────────

export type FaqInsert = Omit<KnowledgeFaq, 'id' | 'created_at' | 'updated_at'>;
export type FaqUpdate = Partial<Omit<KnowledgeFaq, 'id' | 'client_id' | 'organization_id' | 'created_at' | 'updated_at'>>;

export type PolicyInsert = Omit<KnowledgePolicy, 'id' | 'created_at' | 'updated_at'>;
export type PolicyUpdate = Partial<Omit<KnowledgePolicy, 'id' | 'client_id' | 'organization_id' | 'created_at' | 'updated_at'>>;

export type ServiceInsert = Omit<KnowledgeService, 'id' | 'created_at' | 'updated_at'>;
export type ServiceUpdate = Partial<Omit<KnowledgeService, 'id' | 'client_id' | 'organization_id' | 'created_at' | 'updated_at'>>;

export type ScheduleInsert = Omit<KnowledgeSchedule, 'id' | 'created_at' | 'updated_at'>;
export type ScheduleUpdate = Partial<Omit<KnowledgeSchedule, 'id' | 'client_id' | 'organization_id' | 'created_at' | 'updated_at'>>;

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useMaestriaKnowledge(
  clientId: string | undefined,
  organizationId: string | undefined
) {
  const qc = useQueryClient();

  const enabled = !!clientId;

  // ── FAQs ───────────────────────────────────────────────────────────────────
  const faqsQuery = useQuery<KnowledgeFaq[]>({
    queryKey: ['knowledge_faqs', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('client_knowledge_faqs')
        .select('*')
        .eq('client_id', clientId!)
        .order('priority', { ascending: false });
      if (error) throw error;
      return (data ?? []) as KnowledgeFaq[];
    },
    enabled,
    staleTime: 30_000,
  });

  const addFaq = useMutation({
    mutationFn: async (input: FaqInsert) => {
      const { error } = await supabase
        .from('client_knowledge_faqs')
        .insert(input);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_faqs', clientId] }),
  });

  const updateFaq = useMutation({
    mutationFn: async ({ id, ...fields }: { id: string } & FaqUpdate) => {
      const { error } = await supabase
        .from('client_knowledge_faqs')
        .update(fields)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_faqs', clientId] }),
  });

  const deleteFaq = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('client_knowledge_faqs')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_faqs', clientId] }),
  });

  // ── Políticas ──────────────────────────────────────────────────────────────
  const policiesQuery = useQuery<KnowledgePolicy[]>({
    queryKey: ['knowledge_policies', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('client_knowledge_policies')
        .select('*')
        .eq('client_id', clientId!);
      if (error) throw error;
      return (data ?? []) as KnowledgePolicy[];
    },
    enabled,
    staleTime: 30_000,
  });

  const addPolicy = useMutation({
    mutationFn: async (input: PolicyInsert) => {
      const { error } = await supabase
        .from('client_knowledge_policies')
        .insert(input);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_policies', clientId] }),
  });

  const updatePolicy = useMutation({
    mutationFn: async ({ id, ...fields }: { id: string } & PolicyUpdate) => {
      const { error } = await supabase
        .from('client_knowledge_policies')
        .update(fields)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_policies', clientId] }),
  });

  const deletePolicy = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('client_knowledge_policies')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_policies', clientId] }),
  });

  // ── Serviços ───────────────────────────────────────────────────────────────
  const servicesQuery = useQuery<KnowledgeService[]>({
    queryKey: ['knowledge_services', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('client_knowledge_services')
        .select('*')
        .eq('client_id', clientId!);
      if (error) throw error;
      return (data ?? []) as KnowledgeService[];
    },
    enabled,
    staleTime: 30_000,
  });

  const addService = useMutation({
    mutationFn: async (input: ServiceInsert) => {
      const { error } = await supabase
        .from('client_knowledge_services')
        .insert(input);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_services', clientId] }),
  });

  const updateService = useMutation({
    mutationFn: async ({ id, ...fields }: { id: string } & ServiceUpdate) => {
      const { error } = await supabase
        .from('client_knowledge_services')
        .update(fields)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_services', clientId] }),
  });

  const deleteService = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('client_knowledge_services')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_services', clientId] }),
  });

  // ── Horários ───────────────────────────────────────────────────────────────
  const schedulesQuery = useQuery<KnowledgeSchedule[]>({
    queryKey: ['knowledge_schedules', clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('client_knowledge_schedules')
        .select('*')
        .eq('client_id', clientId!)
        .order('day_of_week');
      if (error) throw error;
      return (data ?? []) as KnowledgeSchedule[];
    },
    enabled,
    staleTime: 30_000,
  });

  /**
   * saveSchedule: upsert por (client_id, day_of_week).
   * Se a linha já existe, faz update; caso contrário, insert.
   */
  const saveSchedule = useMutation({
    mutationFn: async (input: ScheduleInsert) => {
      const { error } = await supabase
        .from('client_knowledge_schedules')
        .upsert(input, { onConflict: 'client_id,day_of_week' });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_schedules', clientId] }),
  });

  const deleteSchedule = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('client_knowledge_schedules')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge_schedules', clientId] }),
  });

  // ── isLoading composto ─────────────────────────────────────────────────────
  const isLoading =
    faqsQuery.isLoading ||
    policiesQuery.isLoading ||
    servicesQuery.isLoading ||
    schedulesQuery.isLoading;

  return {
    // Data
    faqs:      faqsQuery.data      ?? [],
    policies:  policiesQuery.data  ?? [],
    services:  servicesQuery.data  ?? [],
    schedules: schedulesQuery.data ?? [],
    isLoading,

    // FAQ mutations
    addFaq,
    updateFaq,
    deleteFaq,

    // Policy mutations
    addPolicy,
    updatePolicy,
    deletePolicy,

    // Service mutations
    addService,
    updateService,
    deleteService,

    // Schedule mutations
    saveSchedule,
    deleteSchedule,
  };
}
