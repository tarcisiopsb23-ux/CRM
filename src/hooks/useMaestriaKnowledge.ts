/**
 * useMaestriaKnowledge
 *
 * Hook para gerenciar a base de conhecimento do agente IA da própria agência.
 * Cobre as tabelas:
 *   - agency_knowledge_faqs
 *   - agency_knowledge_policies
 *
 * O organization_id é obtido automaticamente do contexto de autenticação.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useOrganization } from '@/hooks/useOrganization';

// ── Tipos ─────────────────────────────────────────────────────────────────────

export interface AgencyKnowledgeFaq {
  id: string;
  organization_id: string;
  question: string;
  answer: string;
  category: string | null;
  priority: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AgencyKnowledgePolicy {
  id: string;
  organization_id: string;
  title: string;
  content: string;
  policy_type: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

// ── Inputs de insert/update ───────────────────────────────────────────────────

export type FaqInsert = Omit<AgencyKnowledgeFaq, 'id' | 'organization_id' | 'created_at' | 'updated_at'>;
export type FaqUpdate = Partial<Omit<AgencyKnowledgeFaq, 'id' | 'organization_id' | 'created_at' | 'updated_at'>>;

export type PolicyInsert = Omit<AgencyKnowledgePolicy, 'id' | 'organization_id' | 'created_at' | 'updated_at'>;
export type PolicyUpdate = Partial<Omit<AgencyKnowledgePolicy, 'id' | 'organization_id' | 'created_at' | 'updated_at'>>;

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useMaestriaKnowledge() {
  const qc = useQueryClient();
  const organizationId = useOrganization();

  const enabled = !!organizationId;

  // ── FAQs ───────────────────────────────────────────────────────────────────
  const faqsQuery = useQuery<AgencyKnowledgeFaq[]>({
    queryKey: ['agency_knowledge_faqs', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('agency_knowledge_faqs')
        .select('*')
        .eq('organization_id', organizationId!)
        .order('priority', { ascending: false });
      if (error) throw error;
      return (data ?? []) as AgencyKnowledgeFaq[];
    },
    enabled,
    staleTime: 30_000,
  });

  const addFaq = useMutation({
    mutationFn: async (input: FaqInsert) => {
      if (!organizationId) throw new Error('organization_id obrigatório');
      const { error } = await supabase
        .from('agency_knowledge_faqs')
        .insert({ ...input, organization_id: organizationId });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agency_knowledge_faqs', organizationId] }),
  });

  const updateFaq = useMutation({
    mutationFn: async ({ id, ...fields }: { id: string } & FaqUpdate) => {
      if (!organizationId) throw new Error('organization_id obrigatório');
      const { error } = await supabase
        .from('agency_knowledge_faqs')
        .update(fields)
        .eq('id', id)
        .eq('organization_id', organizationId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agency_knowledge_faqs', organizationId] }),
  });

  const deleteFaq = useMutation({
    mutationFn: async (id: string) => {
      if (!organizationId) throw new Error('organization_id obrigatório');
      const { error } = await supabase
        .from('agency_knowledge_faqs')
        .delete()
        .eq('id', id)
        .eq('organization_id', organizationId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agency_knowledge_faqs', organizationId] }),
  });

  // ── Políticas ──────────────────────────────────────────────────────────────
  const policiesQuery = useQuery<AgencyKnowledgePolicy[]>({
    queryKey: ['agency_knowledge_policies', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('agency_knowledge_policies')
        .select('*')
        .eq('organization_id', organizationId!);
      if (error) throw error;
      return (data ?? []) as AgencyKnowledgePolicy[];
    },
    enabled,
    staleTime: 30_000,
  });

  const addPolicy = useMutation({
    mutationFn: async (input: PolicyInsert) => {
      if (!organizationId) throw new Error('organization_id obrigatório');
      const { error } = await supabase
        .from('agency_knowledge_policies')
        .insert({ ...input, organization_id: organizationId });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agency_knowledge_policies', organizationId] }),
  });

  const updatePolicy = useMutation({
    mutationFn: async ({ id, ...fields }: { id: string } & PolicyUpdate) => {
      if (!organizationId) throw new Error('organization_id obrigatório');
      const { error } = await supabase
        .from('agency_knowledge_policies')
        .update(fields)
        .eq('id', id)
        .eq('organization_id', organizationId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agency_knowledge_policies', organizationId] }),
  });

  const deletePolicy = useMutation({
    mutationFn: async (id: string) => {
      if (!organizationId) throw new Error('organization_id obrigatório');
      const { error } = await supabase
        .from('agency_knowledge_policies')
        .delete()
        .eq('id', id)
        .eq('organization_id', organizationId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agency_knowledge_policies', organizationId] }),
  });

  // ── isLoading composto ─────────────────────────────────────────────────────
  const loading = faqsQuery.isLoading || policiesQuery.isLoading;
  const error   = faqsQuery.error    ?? policiesQuery.error    ?? null;

  return {
    organizationId,

    // Data
    faqs:     faqsQuery.data     ?? [],
    policies: policiesQuery.data ?? [],
    loading,
    error,

    // FAQ mutations
    addFaq,
    updateFaq,
    deleteFaq,

    // Policy mutations
    addPolicy,
    updatePolicy,
    deletePolicy,
  };
}
