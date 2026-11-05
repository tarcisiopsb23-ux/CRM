/**
 * useMaestriaAgentConfig
 *
 * Hook para buscar e persistir configurações do agente IA da própria agência.
 * Opera sobre a tabela agency_channel_configs — uma config completa e
 * independente por canal (1 linha por canal por organização). Não existe mais
 * config base/geral: cada canal é autossuficiente (padrão ChatbotAgentePage).
 *
 * O organization_id é obtido automaticamente do contexto de autenticação.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useOrganization } from '@/hooks/useOrganization';

// ── Tipos ─────────────────────────────────────────────────────────────────────

export type AgentTone = 'amigavel' | 'profissional' | 'descontraido' | 'tecnico';
export type AgentResponseLength = 'curto' | 'medio' | 'longo';
export type AgentObjective =
  | 'atendimento'
  | 'qualificacao'
  | 'vendas'
  | 'agendamento'
  | 'suporte'
  | 'personalizado';

export type ChannelType =
  | 'whatsapp'
  | 'instagram_dm'
  | 'instagram_comment'
  | 'facebook_dm'
  | 'facebook_comment';

export interface AgencyChannelConfig {
  id: string;
  organization_id: string;
  channel_type: ChannelType;
  agent_name: string | null;
  agent_role: string | null;
  agent_description: string | null;
  tone: AgentTone | null;
  formality: string | null;
  use_emojis: boolean | null;
  response_length: AgentResponseLength | null;
  objective: AgentObjective | null;
  instructions: string | null;
  behavior_use_knowledge: boolean | null;
  behavior_collect_data: boolean | null;
  behavior_create_opportunity: boolean | null;
  behavior_handoff: boolean | null;
  handoff_keywords: string[] | null;
  handoff_after_mins: number | null;
  is_enabled: boolean;
  respond_outside_hours: boolean | null;
  outside_hours_message: string | null;
  created_at: string;
  updated_at: string;
}

// ── Input da mutation ─────────────────────────────────────────────────────────

export type AgencyChannelConfigInput = Partial<
  Omit<AgencyChannelConfig, 'id' | 'organization_id' | 'created_at' | 'updated_at'>
> & { channel_type: ChannelType };

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useMaestriaAgentConfig() {
  const qc = useQueryClient();
  const organizationId = useOrganization();

  // ── Configurações por canal ────────────────────────────────────────────────
  const channelConfigsQuery = useQuery<AgencyChannelConfig[]>({
    queryKey: ['agency_channel_configs', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('agency_channel_configs')
        .select('*')
        .eq('organization_id', organizationId!);
      if (error) throw error;
      return (data as AgencyChannelConfig[]) ?? [];
    },
    enabled: !!organizationId,
    staleTime: 30_000,
  });

  // ── Mutation: salvar configuração de canal ────────────────────────────────
  const saveChannel = useMutation({
    mutationFn: async (input: AgencyChannelConfigInput) => {
      if (!organizationId) throw new Error('organization_id obrigatório');
      const { error } = await supabase
        .from('agency_channel_configs')
        .upsert(
          { ...input, organization_id: organizationId },
          { onConflict: 'organization_id,channel_type' }
        );
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agency_channel_configs', organizationId] });
    },
  });

  return {
    channelConfigs: channelConfigsQuery.data ?? [],
    saveChannel,
    loading: channelConfigsQuery.isLoading,
    error: channelConfigsQuery.error ?? null,
  };
}
