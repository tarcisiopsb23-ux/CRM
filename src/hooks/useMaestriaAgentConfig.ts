/**
 * useMaestriaAgentConfig
 *
 * Hook para buscar e persistir configurações do agente IA da própria agência.
 * Opera sobre as tabelas:
 *   - agency_bot_configs       → configuração base (1 linha por organização)
 *   - agency_channel_configs   → override por canal (1 linha por canal por organização)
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

export interface AgencyBotConfig {
  id: string;
  organization_id: string;
  agent_name: string | null;
  agent_role: string | null;
  agent_description: string | null;
  tone: AgentTone | null;
  formality: string | null;
  use_emojis: boolean;
  response_length: AgentResponseLength | null;
  objective: AgentObjective | null;
  instructions: string | null;
  behavior_use_knowledge: boolean;
  behavior_collect_data: boolean;
  behavior_handoff: boolean;
  handoff_keywords: string[] | null;
  handoff_after_mins: number;
  is_active: boolean;
  auto_assign: boolean;
  fallback_assign_after_mins: number;
  created_at: string;
  updated_at: string;
}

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
  behavior_handoff: boolean | null;
  handoff_keywords: string[] | null;
  handoff_after_mins: number | null;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

// ── Inputs das mutations ──────────────────────────────────────────────────────

export type AgencyBotConfigInput = Partial<
  Omit<AgencyBotConfig, 'id' | 'organization_id' | 'created_at' | 'updated_at'>
>;

export type AgencyChannelConfigInput = Partial<
  Omit<AgencyChannelConfig, 'id' | 'organization_id' | 'created_at' | 'updated_at'>
> & { channel_type: ChannelType };

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useMaestriaAgentConfig() {
  const qc = useQueryClient();
  const organizationId = useOrganization();

  // ── Configuração base ──────────────────────────────────────────────────────
  const configQuery = useQuery<AgencyBotConfig | null>({
    queryKey: ['agency_bot_config', organizationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('agency_bot_configs')
        .select('*')
        .eq('organization_id', organizationId!)
        .maybeSingle();
      if (error) throw error;
      return (data as AgencyBotConfig | null) ?? null;
    },
    enabled: !!organizationId,
    staleTime: 30_000,
  });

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

  /** Retorna a config de um canal específico (ou undefined se não existir). */
  const fetchChannelConfig = (channelType: ChannelType): AgencyChannelConfig | undefined =>
    channelConfigsQuery.data?.find((c) => c.channel_type === channelType);

  // ── Mutation: salvar configuração base ────────────────────────────────────
  const save = useMutation({
    mutationFn: async (input: AgencyBotConfigInput) => {
      if (!organizationId) throw new Error('organization_id obrigatório');
      const { error } = await supabase
        .from('agency_bot_configs')
        .upsert({ ...input, organization_id: organizationId }, { onConflict: 'organization_id' });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agency_bot_config', organizationId] });
    },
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
    organizationId,
    config:         configQuery.data ?? null,
    channelConfigs: channelConfigsQuery.data ?? [],
    fetchChannelConfig,
    loading:        configQuery.isLoading || channelConfigsQuery.isLoading,
    error:          configQuery.error ?? channelConfigsQuery.error ?? null,
    save,
    saveChannel,
  };
}
