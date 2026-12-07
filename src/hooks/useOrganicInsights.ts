import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useDynamicClient } from "@/hooks/useDynamicClient";

/**
 * useOrganicInsights
 *
 * Lê a tabela organic_insights (Banco A, modelo longo metric_name/value)
 * e agrega as métricas orgânicas de Facebook Page e Instagram Business
 * para o período informado, no padrão de useCampaignDemographics.
 *
 * Também lê a tabela organic_posts (Banco A via useDynamicClient) com
 * métricas por publicação para o componente Top Publicações.
 */

export interface OrganicRow {
  platform: string;
  asset_id: string;
  period_date: string;
  metric_name: string;
  metric_value: number;
}

export interface OrganicDailyPoint {
  date: string;
  alcance: number;
  impressoes: number;
  interacoes: number;
  cliques_perfil: number;
  seguidores: number;
}

export interface OrganicTotals extends Omit<OrganicDailyPoint, "date"> {
  engajamento: number;
  mensagens: number;
  video_views: number;
  website_clicks: number;
  contatos: number;
  taxa_engajamento: number;
  novos_seguidores: number;
}

export interface OrganicPost {
  id: string;
  platform: string;
  post_id: string;
  post_type: string | null;
  message: string | null;
  permalink: string | null;
  thumbnail_url: string | null;
  published_at: string | null;
  period_date: string;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  video_views: number;
  engagement_rate: number;
}

// Métricas da Graph API → campos agregados
const REACH         = ["page_reach", "reach"];
const IMPRESSIONS   = ["page_impressions", "impressions"];
const PROFILE_VIEWS = ["page_views_total", "profile_views"];
const ENGAGED       = ["page_post_engagements", "accounts_engaged", "page_engaged_users"];
const FOLLOWERS     = ["page_fan_adds", "follower_count"];
const MESSAGES      = ["text_message_clicks"];
const VIDEO         = ["page_video_views"];
const WEBSITE       = ["website_clicks"];
const CONTACTS      = ["email_contacts", "phone_call_clicks"];

function sumMetric(rows: OrganicRow[], names: string[]): number {
  return rows
    .filter(r => names.includes(r.metric_name))
    .reduce((acc, r) => acc + (r.metric_value ?? 0), 0);
}

export function useOrganicInsights(
  organizationId: string | undefined,
  clientId: string | undefined,
  range?: { from: string; to: string }
) {
  const dc = useDynamicClient();

  const { data: rows = [], isLoading } = useQuery<OrganicRow[]>({
    queryKey: ["organic_insights", organizationId, clientId, range?.from, range?.to],
    queryFn: async () => {
      if (!organizationId || !clientId) return [];
      let q = supabase
        .from("organic_insights")
        .select("platform,asset_id,period_date,metric_name,metric_value")
        .eq("organization_id", organizationId)
        .eq("client_id", clientId)
        .eq("period_type", "day")
        .order("period_date", { ascending: true });
      if (range?.from) q = q.gte("period_date", range.from);
      if (range?.to)   q = q.lte("period_date", range.to);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as OrganicRow[];
    },
    enabled: !!organizationId && !!clientId,
    staleTime: 5 * 60_000,
  });

  const { data: posts = [], isLoading: isLoadingPosts } = useQuery<OrganicPost[]>({
    queryKey: ["organic_posts", clientId, range?.from, range?.to],
    queryFn: async () => {
      if (!dc || !clientId) return [];
      let q = dc
        .from("organic_posts")
        .select("id,platform,post_id,post_type,message,permalink,thumbnail_url,published_at,period_date,reach,impressions,likes,comments,shares,saves,video_views,engagement_rate")
        .eq("client_id", clientId);
      if (range?.from) q = q.gte("period_date", range.from);
      if (range?.to)   q = q.lte("period_date", range.to);
      const { data, error } = await q;
      if (error) {
        // Tabela pode não existir ainda em bancos não provisionados
        console.warn("[useOrganicInsights] organic_posts:", error.message);
        return [];
      }
      return (data ?? []) as OrganicPost[];
    },
    enabled: !!dc && !!clientId,
    staleTime: 5 * 60_000,
  });

  const daily = useMemo<OrganicDailyPoint[]>(() => {
    const byDate: Record<string, OrganicRow[]> = {};
    for (const r of rows) {
      (byDate[r.period_date] ??= []).push(r);
    }
    return Object.entries(byDate)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, dayRows]) => ({
        date,
        alcance:        sumMetric(dayRows, REACH),
        impressoes:     sumMetric(dayRows, IMPRESSIONS),
        interacoes:     sumMetric(dayRows, ENGAGED),
        cliques_perfil: sumMetric(dayRows, PROFILE_VIEWS),
        seguidores:     sumMetric(dayRows, FOLLOWERS),
      }));
  }, [rows]);

  const totals = useMemo<OrganicTotals>(() => {
    const base = {
      alcance:        sumMetric(rows, REACH),
      impressoes:     sumMetric(rows, IMPRESSIONS),
      interacoes:     sumMetric(rows, ENGAGED),
      cliques_perfil: sumMetric(rows, PROFILE_VIEWS),
      seguidores:     sumMetric(rows, FOLLOWERS),
      mensagens:      sumMetric(rows, MESSAGES),
      video_views:    sumMetric(rows, VIDEO),
      website_clicks: sumMetric(rows, WEBSITE),
      contatos:       sumMetric(rows, CONTACTS),
      novos_seguidores: sumMetric(rows, FOLLOWERS),
    };
    return {
      ...base,
      engajamento: base.interacoes,
      taxa_engajamento: base.impressoes > 0
        ? (base.interacoes / base.impressoes) * 100
        : 0,
    };
  }, [rows]);

  return { rows, daily, totals, posts, isLoading, isLoadingPosts, hasData: rows.length > 0 };
}
