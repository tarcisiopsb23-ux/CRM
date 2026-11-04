/**
 * useMaestriaAgentConfig
 *
 * Hook para buscar e persistir configurações do agente IA por cliente.
 * Utiliza dois RPCs:
 *   - get_agent_config_for_client  → configuração base (SETOF agent_configs)
 *   - get_agent_channel_configs    → configurações por canal (JSONB keyed by channel_type)
 *   - upsert_agent_config          → salva configuração base
 *   - upsert_agent_channel_config  → salva configuração de canal específico
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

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

export interface AgentConfig {
  id: string;
  client_id: string;
  organization_id: string;
  is_active: boolean;
  agent_name: string;
  agent_role: string;
  agent_description: string | null;
  tone: AgentTone;
  formality: number;
  use_emojis: boolean;
  response_length: AgentResponseLength;
  objective: AgentObjective;
  instructions: string | null;
  behavior_use_knowledge: boolean;
  behavior_collect_data: boolean;
  behavior_update_crm: boolean;
  behavior_create_deal: boolean;
  behavior_handoff: boolean;
  handoff_keywords: string[];
  handoff_after_mins: number | null;
  respond_outside_hours: boolean;
  outside_hours_message: string | null;
  handles_whatsapp: boolean;
  handles_instagram: boolean;
  handles_facebook: boolean;
  handles_comments: boolean;
  created_at: string;
  updated_at: string;
}

export type ChannelType =
  | 'whatsapp'
  | 'instagram_dm'
  | 'instagram_comment'
  | 'facebook_dm'
  | 'facebook_comment';

export interface AgentChannelConfig {
  is_enabled: boolean;
  agent_name: string;
  agent_role: string;
  agent_description: string | null;
  tone: AgentTone;
  formality: number;
  use_emojis: boolean;
  response_length: AgentResponseLength;
  objective: AgentObjective;
  instructions: string | null;
  behavior_use_knowledge: boolean;
  behavior_collect_data: boolean;
  behavior_create_opportunity: boolean;
  behavior_handoff: boolean;
  handoff_keywords: string[];
  handoff_after_mins: number | null;
  respond_outside_hours: boolean;
  outside_hours_message: string | null;
}

export type ChannelConfigs = Partial<Record<ChannelType, AgentChannelConfig>>;

// ── Inputs das mutations ──────────────────────────────────────────────────────

export interface UpsertAgentConfigInput {
  p_agent_name: string;
  p_agent_role: string;
  p_agent_description: string | null;
  p_tone: AgentTone;
  p_formality: number;
  p_use_emojis: boolean;
  p_response_length: AgentResponseLength;
  p_objective: AgentObjective;
  p_instructions: string | null;
  p_behavior_use_knowledge: boolean;
  p_behavior_collect_data: boolean;
  p_behavior_update_crm: boolean;
  p_behavior_create_deal: boolean;
  p_behavior_handoff: boolean;
  p_handoff_keywords: string[];
  p_handoff_after_mins: number | null;
  p_respond_outside_hours: boolean;
  p_outside_hours_message: string | null;
  p_handles_whatsapp: boolean;
  p_handles_instagram: boolean;
  p_handles_facebook: boolean;
  p_handles_comments: boolean;
  p_is_active: boolean;
}

export interface UpsertAgentChannelConfigInput {
  p_channel_type: ChannelType;
  p_is_enabled: boolean;
  p_agent_name: string;
  p_agent_role: string;
  p_agent_description: string | null;
  p_tone: AgentTone;
  p_formality: number;
  p_use_emojis: boolean;
  p_response_length: AgentResponseLength;
  p_objective: AgentObjective;
  p_instructions: string | null;
  p_behavior_use_knowledge: boolean;
  p_behavior_collect_data: boolean;
  p_behavior_create_opportunity: boolean;
  p_behavior_handoff: boolean;
  p_handoff_keywords: string[];
  p_handoff_after_mins: number | null;
  p_respond_outside_hours: boolean;
  p_outside_hours_message: string | null;
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useMaestriaAgentConfig(
  clientId: string | undefined,
  organizationId: string | undefined
) {
  const qc = useQueryClient();

  // ── Configuração base ──────────────────────────────────────────────────────
  const agentConfigQuery = useQuery<AgentConfig | null>({
    queryKey: ['agent_config', clientId],
    queryFn: async () => {
      if (!clientId) return null;
      const { data, error } = await supabase.rpc('get_agent_config_for_client', {
        p_client_id: clientId,
      });
      if (error) throw error;
      const rows = data as AgentConfig[] | null;
      return rows && rows.length > 0 ? rows[0] : null;
    },
    enabled: !!clientId,
    staleTime: 30_000,
  });

  // ── Configurações por canal ────────────────────────────────────────────────
  const channelConfigsQuery = useQuery<ChannelConfigs>({
    queryKey: ['agent_channel_configs', clientId],
    queryFn: async () => {
      if (!clientId) return {};
      const { data, error } = await supabase.rpc('get_agent_channel_configs', {
        p_client_id: clientId,
      });
      if (error) throw error;
      return (data as ChannelConfigs) ?? {};
    },
    enabled: !!clientId,
    staleTime: 30_000,
  });

  // ── Mutation: salvar configuração base ────────────────────────────────────
  const save = useMutation({
    mutationFn: async (input: UpsertAgentConfigInput) => {
      if (!clientId || !organizationId) throw new Error('clientId e organizationId obrigatórios');
      const { error } = await supabase.rpc('upsert_agent_config', {
        p_client_id:               clientId,
        p_organization_id:         organizationId,
        p_agent_name:              input.p_agent_name,
        p_agent_role:              input.p_agent_role,
        p_agent_description:       input.p_agent_description,
        p_tone:                    input.p_tone,
        p_formality:               input.p_formality,
        p_use_emojis:              input.p_use_emojis,
        p_response_length:         input.p_response_length,
        p_objective:               input.p_objective,
        p_instructions:            input.p_instructions,
        p_behavior_use_knowledge:  input.p_behavior_use_knowledge,
        p_behavior_collect_data:   input.p_behavior_collect_data,
        p_behavior_update_crm:     input.p_behavior_update_crm,
        p_behavior_create_deal:    input.p_behavior_create_deal,
        p_behavior_handoff:        input.p_behavior_handoff,
        p_handoff_keywords:        input.p_handoff_keywords,
        p_handoff_after_mins:      input.p_handoff_after_mins,
        p_respond_outside_hours:   input.p_respond_outside_hours,
        p_outside_hours_message:   input.p_outside_hours_message,
        p_handles_whatsapp:        input.p_handles_whatsapp,
        p_handles_instagram:       input.p_handles_instagram,
        p_handles_facebook:        input.p_handles_facebook,
        p_handles_comments:        input.p_handles_comments,
        p_is_active:               input.p_is_active,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agent_config', clientId] });
    },
  });

  // ── Mutation: salvar configuração de canal ────────────────────────────────
  const saveChannel = useMutation({
    mutationFn: async (input: UpsertAgentChannelConfigInput) => {
      if (!clientId || !organizationId) throw new Error('clientId e organizationId obrigatórios');
      const { error } = await supabase.rpc('upsert_agent_channel_config', {
        p_client_id:                  clientId,
        p_organization_id:            organizationId,
        p_channel_type:               input.p_channel_type,
        p_is_enabled:                 input.p_is_enabled,
        p_agent_name:                 input.p_agent_name,
        p_agent_role:                 input.p_agent_role,
        p_agent_description:          input.p_agent_description,
        p_tone:                       input.p_tone,
        p_formality:                  input.p_formality,
        p_use_emojis:                 input.p_use_emojis,
        p_response_length:            input.p_response_length,
        p_objective:                  input.p_objective,
        p_instructions:               input.p_instructions,
        p_behavior_use_knowledge:     input.p_behavior_use_knowledge,
        p_behavior_collect_data:      input.p_behavior_collect_data,
        p_behavior_create_opportunity: input.p_behavior_create_opportunity,
        p_behavior_handoff:           input.p_behavior_handoff,
        p_handoff_keywords:           input.p_handoff_keywords,
        p_handoff_after_mins:         input.p_handoff_after_mins,
        p_respond_outside_hours:      input.p_respond_outside_hours,
        p_outside_hours_message:      input.p_outside_hours_message,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agent_channel_configs', clientId] });
    },
  });

  return {
    agentConfig:    agentConfigQuery.data ?? null,
    channelConfigs: channelConfigsQuery.data ?? {},
    isLoading:      agentConfigQuery.isLoading || channelConfigsQuery.isLoading,
    save,
    saveChannel,
  };
}
