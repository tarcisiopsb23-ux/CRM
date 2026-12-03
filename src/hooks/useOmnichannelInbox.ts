/**
 * useOmnichannelInbox
 *
<<<<<<< HEAD
 * Hook principal do módulo de chat omnichannel do C8 Control.
 * Substitui o mock useOmnichannelChat.ts e conecta ao Banco A real.
 *
 * Responsabilidades:
 *   • Carrega conversas com filtros (canal, status, busca, minhas conversas)
 *   • Escuta Realtime em client_channel_conversations e client_channel_messages
 *   • Carrega mensagens da conversa ativa com paginação por cursor
 *   • Envia mensagens via Edge Function send-message
 *   • Gerencia status do agente via set_agent_status RPC
 *   • Atribui, transfere e resolve conversas via assign_client_conversation RPC
=======
 * Hook principal do módulo de chat omnichannel.
 * Suporta dois modos de operação:
 *
 *   • agencyMode: false (padrão, portal cliente C8 Control)
 *       → tabelas: client_channel_conversations, client_channel_messages
 *       → filtro:  client_id
 *       → contato: client_channel_contacts (via contact_id)
 *
 *   • agencyMode: true (CRM interno Maestr.IA — agência)
 *       → tabelas: omni_conversations, omni_messages
 *       → filtro:  organization_id
 *       → contato: omni_contacts (via omni_contact_id)
 *       → status:  coluna omni_status (enum omni_conv_status)
>>>>>>> maestria/main
 *
 * Banco: APENAS Banco A (supabase de @/lib/supabase). Não usa useDynamicClient.
 */

<<<<<<< HEAD
import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { useClientAuth } from "@/hooks/useClientAuth";
=======
import { useState, useEffect, useCallback, useRef, useContext } from "react";
import { supabase } from "@/lib/supabase";
import { ClientAuthContext } from "@/contexts/ClientAuthContext";
>>>>>>> maestria/main

// ─── Tipos públicos ───────────────────────────────────────────────────────────

/** @deprecated use AttendanceStatus from useAgentAttendance */
export type AgentStatus = "online" | "offline";

export interface InboxFilters {
  channel?: "whatsapp" | "instagram_dm" | "facebook_dm" | "instagram_comment" | "facebook_comment" | null;
  status?: "open" | "bot_active" | "waiting_human" | "human_active" | "resolved" | "closed" | null;
  assignedToMe?: boolean;
<<<<<<< HEAD
  urgentOnly?: boolean;   // filtra comentários negativos (instagram_comment / facebook_comment)
  finalized?: boolean;    // filtra status IN (resolved, closed)
  unassigned?: boolean;   // filtra assigned_agent_id IS NULL e status ativo
  botActive?: boolean;    // filtra bot_active = true e status ativo
=======
>>>>>>> maestria/main
  search?: string;
}

export interface Conversation {
  id: string;
<<<<<<< HEAD
  client_id: string;
=======
  client_id: string | null;
>>>>>>> maestria/main
  organization_id: string;
  channel_type: string;
  meta_connection_id: string | null;
  contact_id: string | null;
<<<<<<< HEAD
  /** Preenchido futuramente quando client_channel_conversations tiver a coluna omni_contact_id.
   *  Por ora fica undefined para que o ContactSheet use contact_id como fallback. */
  omni_contact_id?: string | null;
  status: string;
  priority: string;
  bot_active: boolean;
  assigned_agent_id: string | null;
  last_message_at: string | null;
  // JOIN com client_channel_contacts
  contact_name: string | null;
  contact_phone: string | null;
  contact_avatar: string | null;
  // Preview calculado pelo frontend (último conteúdo disponível)
=======
  omni_contact_id?: string | null;
  /** status normalizado — mapeado de omni_status (agência) ou status (cliente) */
  status: string;
  priority: string;
  /** Disponível apenas no modo cliente (client_channel_conversations).
   *  No modo agência, o controle de bot é via omni_status ('bot_active'). */
  bot_active: boolean;
  assigned_agent_id: string | null;
  last_message_at: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_avatar: string | null;
>>>>>>> maestria/main
  last_message_preview: string | null;
  unread_count: number;
}

export interface Message {
  id: string;
  conversation_id: string;
  direction: "inbound" | "outbound";
  sender_type: string;
  sender_name: string | null;
  channel_type: string;
  message_type: string;
  content: string | null;
  media_url: string | null;
  media_type: string | null;
  media_caption: string | null;
  delivery_status: string;
  created_at: string;
  is_internal: boolean;
}

export interface SendMessageParams {
  conversationId: string;
  content: string;
  messageType?: "text" | "image" | "audio" | "document" | "template";
  mediaUrl?: string;
  mediaType?: string;
  mediaCaption?: string;
  templateName?: string;
  templateParams?: Record<string, string>;
  isInternal?: boolean;
}

export interface UseOmnichannelInboxReturn {
  conversations: Conversation[];
  conversationsLoading: boolean;
  filters: InboxFilters;
  setFilters: (f: InboxFilters) => void;
  activeConversationId: string | null;
  setActiveConversation: (id: string | null) => void;
  activeConversation: Conversation | null;
  messages: Message[];
  messagesLoading: boolean;
  hasMoreMessages: boolean;
  loadMoreMessages: () => void;
  sendMessage: (params: SendMessageParams) => Promise<void>;
  sendingMessage: boolean;
  assignConversation: (conversationId: string, agentId: string) => Promise<void>;
  transferConversation: (conversationId: string, agentId: string, reason?: string) => Promise<void>;
  resolveConversation: (conversationId: string) => Promise<void>;
  toggleBotForConversation: (conversationId: string, botActive: boolean) => Promise<void>;
  unreadCount: number;
  waitingCount: number;
}

// ─── Constantes ───────────────────────────────────────────────────────────────

const PAGE_SIZE = 30;

<<<<<<< HEAD
=======
// ─── Identidade externa (para uso fora do ClientAuthProvider) ─────────────────

/**
 * Permite usar useOmnichannelInbox fora do ClientAuthProvider.
 * Passe quando o hook for usado no contexto da agência (CRM interno),
 * onde não existe ClientAuthProvider na árvore.
 *
 * - clientId: ID do cliente em `clients` (null = modo agência)
 * - orgId: organization_id da organização logada
 * - userId: ID do usuário logado (para filtros e status de agente)
 * - slug: slug da organização (usado para ler token de sessão do cliente; pode ser "" no modo agência)
 * - agencyMode: true = filtra conversas por organization_id em vez de client_id
 */
export interface InboxIdentity {
  clientId: string | null;
  orgId: string | null;
  userId: string | null;
  slug: string;
  agencyMode?: boolean;
}

>>>>>>> maestria/main
// ─── Helper: lê token JWT da sessão do cliente C8 Control ─────────────────────

function getSessionToken(slug: string): string {
  try {
<<<<<<< HEAD
=======
    // Modo agência: usar token da sessão Supabase corrente (anon/service)
    if (!slug) {
      return supabase.auth.getSession().then(() => "").toString();
    }
>>>>>>> maestria/main
    const raw = sessionStorage.getItem(`client_auth_v2_${slug}`);
    if (!raw) throw new Error("Sem sessão");
    const parsed = JSON.parse(raw);
    return parsed?.session?.access_token ?? "";
  } catch {
    return "";
  }
}

<<<<<<< HEAD
// ─── Helper: mapeia linha raw do banco para Conversation ────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapConversation(row: any): Conversation {
  const contact = row.contact ?? {};
  // last_msg vem como array (limitado a 1) da subquery
  const lastMsgArr = Array.isArray(row.last_msg) ? row.last_msg : [];
  const lastMsg = lastMsgArr[0] ?? null;
  let preview: string | null = null;
  if (lastMsg) {
    if (lastMsg.content) {
      preview = lastMsg.content;
    } else if (lastMsg.message_type === "image") {
      preview = "🖼 Imagem";
    } else if (lastMsg.message_type === "audio") {
      preview = "🎵 Áudio";
    } else if (lastMsg.message_type === "document") {
      preview = "📄 Documento";
    } else {
      preview = "—";
    }
  }
  return {
    id: row.id,
    client_id: row.client_id,
=======
/**
 * Versão async para obter token — no modo agência, usa a sessão atual do Supabase.
 */
async function resolveToken(slug: string): Promise<string> {
  if (!slug) {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? "";
  }
  return getSessionToken(slug);
}

// ─── Helpers: mapeiam linhas raw do banco para Conversation ─────────────────

/** Modo cliente: client_channel_conversations */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapClientConversation(row: any): Conversation {
  const contact = row.contact ?? {};
  return {
    id: row.id,
    client_id: row.client_id ?? null,
>>>>>>> maestria/main
    organization_id: row.organization_id,
    channel_type: row.channel_type,
    meta_connection_id: row.meta_connection_id ?? null,
    contact_id: row.contact_id ?? null,
<<<<<<< HEAD
    status: row.status,
    priority: row.priority,
=======
    omni_contact_id: row.omni_contact_id ?? null,
    status: row.status,
    priority: row.priority ?? "medium",
>>>>>>> maestria/main
    bot_active: row.bot_active ?? true,
    assigned_agent_id: row.assigned_agent_id ?? null,
    last_message_at: row.last_message_at ?? null,
    contact_name: contact.display_name ?? null,
    contact_phone: contact.phone ?? null,
    contact_avatar: contact.metadata?.avatar_url ?? null,
<<<<<<< HEAD
    last_message_preview: preview,
=======
    last_message_preview: null,
    unread_count: 0,
  };
}

/** Modo agência: omni_conversations + omni_contacts */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapAgencyConversation(row: any): Conversation {
  const contact = row.omni_contact ?? {};
  return {
    id: row.id,
    client_id: row.client_id ?? null,
    organization_id: row.organization_id,
    channel_type: row.channel_type,
    meta_connection_id: row.meta_connection_id ?? null,
    // omni_conversations tem contact_id legado e omni_contact_id novo
    contact_id: row.contact_id ?? null,
    omni_contact_id: row.omni_contact_id ?? null,
    // omni_status é o campo real; mapeia para 'status' para manter interface uniforme
    status: row.omni_status ?? "open",
    priority: row.priority ?? "medium",
    // bot_active não existe em omni_conversations — inferido do status
    bot_active: (row.omni_status === "open" || row.omni_status === "bot_active"),
    assigned_agent_id: row.assigned_agent_id ?? null,
    last_message_at: row.last_message_at ?? null,
    contact_name: contact.display_name ?? null,
    contact_phone: contact.phone ?? null,
    contact_avatar: contact.metadata?.avatar_url ?? null,
    last_message_preview: null,
>>>>>>> maestria/main
    unread_count: 0,
  };
}

// ─── Helper: mapeia linha raw do banco para Message ─────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapMessage(row: any): Message {
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    direction: row.direction,
    sender_type: row.sender_type,
    sender_name: row.sender_name ?? null,
    channel_type: row.channel_type,
    message_type: row.message_type,
    content: row.content ?? null,
    media_url: row.media_url ?? null,
    media_type: row.media_type ?? null,
    media_caption: row.media_caption ?? null,
    delivery_status: row.delivery_status,
    created_at: row.created_at,
    is_internal: row.sender_type === "system" || !!(row.metadata?.is_internal),
  };
}

// ─── Hook principal ───────────────────────────────────────────────────────────

<<<<<<< HEAD
export function useOmnichannelInbox(): UseOmnichannelInboxReturn {
  const { auth, slug } = useClientAuth();
  const clientId = auth?.id ?? null;
  const orgId = auth?.organization_id ?? null;
  const userId = auth?.user?.id ?? null;
=======
export function useOmnichannelInbox(identity?: InboxIdentity): UseOmnichannelInboxReturn {
  // Tenta ler do ClientAuthContext (portal cliente). No CRM da agência, o contexto
  // não existe — nesse caso usamos os valores passados via `identity`.
  const clientAuthCtx = useContext(ClientAuthContext);

  const clientId = identity?.clientId ?? clientAuthCtx?.auth?.id ?? null;
  const orgId    = identity?.orgId    ?? clientAuthCtx?.auth?.organization_id ?? null;
  const userId   = identity?.userId   ?? clientAuthCtx?.auth?.user?.id ?? null;
  const slug     = identity?.slug     ?? clientAuthCtx?.slug ?? "";
  // agencyMode: true quando operando no contexto interno da agência (sem client_id)
  const agencyMode = identity?.agencyMode ?? false;

  // Chave de realtime e filtro de query: em modo agência filtra por org; caso contrário por client
  const realtimeKey = agencyMode ? `org-${orgId}` : `client-${clientId}`;
  const hasIdentity = agencyMode ? !!orgId : !!clientId;
>>>>>>> maestria/main

  // ── Estado ─────────────────────────────────────────────────────────────────

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [filters, setFiltersState] = useState<InboxFilters>({});
  const [activeConversationId, setActiveConversationIdState] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [hasMoreMessages, setHasMore] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  // Status de atendimento: delegado para useAgentAttendance (compartilhado com sidebar)
  const { status: myStatus, setStatus: setMyStatus } = useAgentAttendance();

  // Ref para cursor de paginação de mensagens (created_at da mensagem mais antiga)
  const oldestMessageTimestampRef = useRef<string | null>(null);

  // ── Carregar conversas ─────────────────────────────────────────────────────

  const fetchConversations = useCallback(async () => {
<<<<<<< HEAD
    if (!clientId) return;
    setConversationsLoading(true);
    try {
      let query = supabase
        .from("client_channel_conversations")
        .select(`
          id, client_id, organization_id, channel_type, meta_connection_id,
          contact_id, status, priority, bot_active, assigned_agent_id,
          last_message_at,
          contact:client_channel_contacts!client_channel_conversations_contact_id_fkey(
            display_name, phone, metadata
          ),
          last_msg:client_channel_messages(content, message_type, direction, created_at)
        `)
        .eq("client_id", clientId)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false, referencedTable: "last_msg" })
        .limit(1, { referencedTable: "last_msg" });

      if (filters.channel) {
        // Normaliza canal canônico para incluir variantes _dm e _comment
        if (filters.channel === "instagram") {
          query = query.in("channel_type", ["instagram", "instagram_dm", "instagram_comment"]);
        } else if (filters.channel === "facebook") {
          query = query.in("channel_type", ["facebook", "facebook_dm", "facebook_comment"]);
        } else {
          query = query.eq("channel_type", filters.channel);
        }
      }
      if (filters.status) {
        query = query.eq("status", filters.status);
      }
      if (filters.assignedToMe && userId) {
        query = query.eq("assigned_agent_id", userId);
      }
      if (filters.unassigned) {
        query = query.is("assigned_agent_id", null)
          .not("status", "in", '("resolved","closed")');
      }
      if (filters.botActive) {
        query = query.eq("bot_active", true)
          .not("status", "in", '("resolved","closed")');
      }
      if (filters.urgentOnly) {
        // Urgentes = comentários (instagram_comment / facebook_comment) — gerados por interação pública
        query = query.in("channel_type", ["instagram_comment", "facebook_comment"])
          .not("status", "in", '("resolved","closed")');
      }
      if (filters.finalized) {
        query = query.in("status", ["resolved", "closed"]);
      }

      const { data, error } = await query;

      if (error) {
        console.error("[useOmnichannelInbox] fetchConversations error:", error);
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let mapped = (data ?? []).map((row: any) => mapConversation(row));

      // Filtro de busca por nome/telefone (client-side pois ILIKE em join não é trivial via PostgREST)
      if (filters.search) {
        const search = filters.search.toLowerCase();
        mapped = mapped.filter(
          (c) =>
            c.contact_name?.toLowerCase().includes(search) ||
            c.contact_phone?.toLowerCase().includes(search)
        );
      }

      setConversations(mapped);
    } finally {
      setConversationsLoading(false);
    }
  }, [clientId, userId, filters]);
=======
    if (!hasIdentity) return;
    setConversationsLoading(true);
    try {
      if (agencyMode && orgId) {
        // ── MODO AGÊNCIA: omni_conversations + omni_contacts ──────────────────
        let query = supabase
          .from("omni_conversations")
          .select(`
            id, client_id, organization_id, channel_type, meta_connection_id,
            contact_id, omni_contact_id, omni_status, priority,
            assigned_agent_id, last_message_at,
            omni_contact:omni_contacts!omni_contact_id(
              display_name, phone, metadata
            )
          `)
          .eq("organization_id", orgId)
          .not("omni_status", "in", '("resolved","closed")')
          .order("last_message_at", { ascending: false, nullsFirst: false });

        if (filters.channel) {
          query = query.eq("channel_type", filters.channel);
        }
        if (filters.status) {
          // status no filtro mapeia para omni_status
          query = query.eq("omni_status", filters.status);
        }
        if (filters.assignedToMe && userId) {
          query = query.eq("assigned_agent_id", userId);
        }

        const { data, error } = await query;
        if (error) {
          console.error("[useOmnichannelInbox/agency] fetchConversations error:", error);
          return;
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let mapped = (data ?? []).map((row: any) => mapAgencyConversation(row));

        if (filters.search) {
          const search = filters.search.toLowerCase();
          mapped = mapped.filter(
            (c) =>
              c.contact_name?.toLowerCase().includes(search) ||
              c.contact_phone?.toLowerCase().includes(search)
          );
        }

        setConversations(mapped);
      } else {
        // ── MODO CLIENTE: client_channel_conversations + client_channel_contacts ─
        let query = supabase
          .from("client_channel_conversations")
          .select(`
            id, client_id, organization_id, channel_type, meta_connection_id,
            contact_id, omni_contact_id, status, priority, bot_active,
            assigned_agent_id, last_message_at,
            contact:client_channel_contacts!client_channel_conversations_contact_id_fkey(
              display_name, phone, metadata
            )
          `)
          .order("last_message_at", { ascending: false, nullsFirst: false });

        if (clientId) {
          query = query.eq("client_id", clientId);
        }

        if (filters.channel) {
          query = query.eq("channel_type", filters.channel);
        }
        if (filters.status) {
          query = query.eq("status", filters.status);
        }
        if (filters.assignedToMe && userId) {
          query = query.eq("assigned_agent_id", userId);
        }

        const { data, error } = await query;
        if (error) {
          console.error("[useOmnichannelInbox/client] fetchConversations error:", error);
          return;
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let mapped = (data ?? []).map((row: any) => mapClientConversation(row));

        if (filters.search) {
          const search = filters.search.toLowerCase();
          mapped = mapped.filter(
            (c) =>
              c.contact_name?.toLowerCase().includes(search) ||
              c.contact_phone?.toLowerCase().includes(search)
          );
        }

        setConversations(mapped);
      }
    } finally {
      setConversationsLoading(false);
    }
  }, [hasIdentity, agencyMode, orgId, clientId, userId, filters]);
>>>>>>> maestria/main

  // Fetch inicial e ao mudar filtros
  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  // ── Realtime: conversas ────────────────────────────────────────────────────

  useEffect(() => {
<<<<<<< HEAD
    if (!clientId) return;

    const channel = supabase
      .channel(`conversations-${clientId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "client_channel_conversations",
          filter: `client_id=eq.${clientId}`,
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (payload: any) => {
          if (payload.eventType === "INSERT") {
            const newConv = mapConversation(payload.new);
            setConversations((prev) => [newConv, ...prev]);
            // Enriquecer com dados do contato via query pontual
            if (payload.new.contact_id && clientId) {
              supabase
                .from('client_channel_contacts')
                .select('display_name, phone, metadata')
                .eq('id', payload.new.contact_id)
                .eq('client_id', clientId)
                .maybeSingle()
                .then(({ data: contactData }) => {
                  if (contactData) {
                    setConversations((prev) => prev.map((c) =>
                      c.id === newConv.id
                        ? {
                            ...c,
                            contact_name: contactData.display_name ?? null,
                            contact_phone: contactData.phone ?? null,
                            contact_avatar: (contactData.metadata as { avatar_url?: string } | null)?.avatar_url ?? null,
                          }
                        : c
                    ));
                  }
                });
            }
=======
    if (!hasIdentity) return;

    const table = agencyMode ? "omni_conversations" : "client_channel_conversations";
    const realtimeFilter = agencyMode && orgId
      ? `organization_id=eq.${orgId}`
      : clientId
        ? `client_id=eq.${clientId}`
        : null;

    if (!realtimeFilter) return;

    const channel = supabase
      .channel(`conversations-${realtimeKey}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: realtimeFilter },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (payload: any) => {
          if (payload.eventType === "INSERT") {
            const newConv = agencyMode
              ? mapAgencyConversation(payload.new)
              : mapClientConversation(payload.new);
            setConversations((prev) => [newConv, ...prev]);
>>>>>>> maestria/main
          } else if (payload.eventType === "UPDATE") {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === payload.new.id
<<<<<<< HEAD
                  ? { ...c, ...mapConversation({ ...payload.new, contact: null }) }
=======
                  ? {
                      ...c,
                      ...(agencyMode
                        ? mapAgencyConversation({ ...payload.new, omni_contact: null })
                        : mapClientConversation({ ...payload.new, contact: null })),
                    }
>>>>>>> maestria/main
                  : c
              )
            );
          }
        }
      )
      .subscribe();

<<<<<<< HEAD
    return () => {
      supabase.removeChannel(channel);
    };
  }, [clientId]);
=======
    return () => { supabase.removeChannel(channel); };
  }, [hasIdentity, agencyMode, orgId, clientId, realtimeKey]);
>>>>>>> maestria/main

  // ── Carregar mensagens da conversa ativa ───────────────────────────────────

  const fetchMessages = useCallback(async (conversationId: string) => {
    setMessagesLoading(true);
    oldestMessageTimestampRef.current = null;
<<<<<<< HEAD
    try {
      const { data, error } = await supabase
        .from("client_channel_messages")
=======
    const msgTable = agencyMode ? "omni_messages" : "client_channel_messages";
    try {
      const { data, error } = await supabase
        .from(msgTable)
>>>>>>> maestria/main
        .select(
          "id, conversation_id, direction, sender_type, sender_name, channel_type, message_type, content, media_url, media_type, media_caption, delivery_status, created_at, metadata"
        )
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(PAGE_SIZE);

      if (error) {
        console.error("[useOmnichannelInbox] fetchMessages error:", error);
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ordered = (data ?? []).map((r: any) => mapMessage(r)).reverse();
      setMessages(ordered);
      setHasMore((data?.length ?? 0) === PAGE_SIZE);
      if (ordered.length > 0) {
        oldestMessageTimestampRef.current = ordered[0].created_at;
      }
    } finally {
      setMessagesLoading(false);
    }
<<<<<<< HEAD
  }, []);
=======
  }, [agencyMode]);
>>>>>>> maestria/main

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      setHasMore(false);
      oldestMessageTimestampRef.current = null;
      return;
    }
    fetchMessages(activeConversationId);
  }, [activeConversationId, fetchMessages]);

  // ── Realtime: mensagens da conversa ativa ─────────────────────────────────

  useEffect(() => {
    if (!activeConversationId) return;

<<<<<<< HEAD
=======
    const msgTable = agencyMode ? "omni_messages" : "client_channel_messages";

>>>>>>> maestria/main
    const msgChannel = supabase
      .channel(`messages-${activeConversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
<<<<<<< HEAD
          table: "client_channel_messages",
=======
          table: msgTable,
>>>>>>> maestria/main
          filter: `conversation_id=eq.${activeConversationId}`,
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (payload: any) => {
          const newMsg = mapMessage(payload.new);
          setMessages((prev) => {
<<<<<<< HEAD
            // Evitar duplicatas (mensagem própria já pode ter sido adicionada otimisticamente)
=======
>>>>>>> maestria/main
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
        }
      )
      .subscribe();

<<<<<<< HEAD
    return () => {
      supabase.removeChannel(msgChannel);
    };
  }, [activeConversationId]);
=======
    return () => { supabase.removeChannel(msgChannel); };
  }, [activeConversationId, agencyMode]);
>>>>>>> maestria/main

  // ── Paginação: carregar mais mensagens (mais antigas) ─────────────────────

  const loadMoreMessages = useCallback(async () => {
    if (!activeConversationId || !oldestMessageTimestampRef.current) return;

<<<<<<< HEAD
    const { data, error } = await supabase
      .from("client_channel_messages")
=======
    const msgTable = agencyMode ? "omni_messages" : "client_channel_messages";

    const { data, error } = await supabase
      .from(msgTable)
>>>>>>> maestria/main
      .select(
        "id, conversation_id, direction, sender_type, sender_name, channel_type, message_type, content, media_url, media_type, media_caption, delivery_status, created_at, metadata"
      )
      .eq("conversation_id", activeConversationId)
      .lt("created_at", oldestMessageTimestampRef.current)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);

    if (error) {
      console.error("[useOmnichannelInbox] loadMoreMessages error:", error);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const older = (data ?? []).map((r: any) => mapMessage(r)).reverse();
    setMessages((prev) => [...older, ...prev]);
    setHasMore((data?.length ?? 0) === PAGE_SIZE);
    if (older.length > 0) {
      oldestMessageTimestampRef.current = older[0].created_at;
    }
<<<<<<< HEAD
  }, [activeConversationId]);
=======
  }, [activeConversationId, agencyMode]);
>>>>>>> maestria/main

  // ── Envio de mensagem ──────────────────────────────────────────────────────

  const sendMessage = useCallback(
    async (params: SendMessageParams) => {
      const activeConv = conversations.find((c) => c.id === params.conversationId);
<<<<<<< HEAD
      if (!activeConv || !clientId || !orgId) return;
=======
      if (!activeConv || !orgId) return;
>>>>>>> maestria/main

      setSendingMessage(true);
      try {
        // Buscar recipient_id (external_user_id da identidade do contato no canal)
<<<<<<< HEAD
        const { data: identity, error: identityError } = await supabase
          .from("client_contact_identities")
          .select("external_user_id")
          .eq("client_id", clientId)
          .eq("contact_id", activeConv.contact_id)
          .eq("channel_type", activeConv.channel_type)
          .maybeSingle();

        if (identityError || !identity) {
          throw new Error("Identidade do contato não encontrada");
        }

        const token = getSessionToken(slug);
=======
        // Modo agência → omni_contact_identities (por omni_contact_id ou contact_id)
        // Modo cliente → client_contact_identities (por contact_id + client_id)
        let recipientId: string | null = null;

        if (agencyMode) {
          const omniContactId = activeConv.omni_contact_id ?? activeConv.contact_id;
          if (omniContactId) {
            const { data: identity } = await supabase
              .from("omni_contact_identities")
              .select("external_user_id")
              .eq("contact_id", omniContactId)
              .eq("channel_type", activeConv.channel_type)
              .eq("organization_id", orgId)
              .maybeSingle();
            recipientId = identity?.external_user_id ?? null;
          }
        } else {
          let identityQuery = supabase
            .from("client_contact_identities")
            .select("external_user_id")
            .eq("contact_id", activeConv.contact_id)
            .eq("channel_type", activeConv.channel_type);
          if (clientId) identityQuery = identityQuery.eq("client_id", clientId);
          const { data: identity } = await identityQuery.maybeSingle();
          recipientId = identity?.external_user_id ?? null;
        }

        if (!recipientId) {
          throw new Error("Identidade do contato não encontrada");
        }

        const token = await resolveToken(slug);
>>>>>>> maestria/main
        if (!token) throw new Error("Token de sessão não disponível");

        const response = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-message`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              connection_id: activeConv.meta_connection_id,
              organization_id: orgId,
              channel_type: activeConv.channel_type,
<<<<<<< HEAD
              recipient_id: identity.external_user_id,
=======
              recipient_id: recipientId,
>>>>>>> maestria/main
              message_type: params.messageType ?? "text",
              content: params.mediaUrl ?? params.content,
              conversation_id: params.conversationId,
              client_id: clientId,
              template_name: params.templateName,
              template_params: params.templateParams,
            }),
          }
        );

        if (!response.ok) {
          const err = await response.json();
          throw new Error((err as { error?: string }).error ?? "Erro ao enviar mensagem");
        }
        // O Realtime adicionará a mensagem à thread automaticamente após persistência
      } finally {
        setSendingMessage(false);
      }
    },
<<<<<<< HEAD
    [conversations, clientId, orgId, slug]
=======
    [conversations, hasIdentity, agencyMode, clientId, orgId, slug]
>>>>>>> maestria/main
  );

  // ── Ações de conversa ──────────────────────────────────────────────────────

  const assignConversation = useCallback(
    async (conversationId: string, agentId: string) => {
      const { error } = await supabase.rpc("assign_client_conversation", {
        p_conversation_id: conversationId,
        p_agent_id: agentId,
      });
      if (error) {
        console.error("[useOmnichannelInbox] assignConversation error:", error);
      }
    },
    []
  );

  const transferConversation = useCallback(
    async (conversationId: string, agentId: string, reason?: string) => {
      // assign_client_conversation aceita: p_conversation_id, p_agent_id, p_from_bot, p_reason, p_summary
      const { error } = await supabase.rpc("assign_client_conversation", {
        p_conversation_id: conversationId,
        p_agent_id: agentId,
        p_from_bot: false,
        p_reason: reason ?? null,
      });
      if (error) {
        console.error("[useOmnichannelInbox] transferConversation error:", error);
      }
    },
    []
  );

  const resolveConversation = useCallback(
    async (conversationId: string) => {
<<<<<<< HEAD
      if (!clientId) return;
=======
      if (!hasIdentity) return;
>>>>>>> maestria/main
      // Usa RPC resolve_conversation — encerra a conversa, reseta bot_active=true
      // para que a próxima mensagem do mesmo contato seja atendida pelo bot.
      // Não afeta outras conversas.
      const { data, error } = await supabase.rpc("resolve_conversation", {
        p_conversation_id: conversationId,
        p_source:          "client",
        p_resolved_by:     userId ?? null,
      });
      if (error) {
        console.error("[useOmnichannelInbox] resolveConversation error:", error);
        return;
      }
      const result = data as { success: boolean; reason?: string } | null;
      if (result && !result.success) {
        console.warn("[useOmnichannelInbox] resolveConversation:", result.reason);
      }
    },
<<<<<<< HEAD
    [clientId, userId]
=======
    [hasIdentity, userId]
>>>>>>> maestria/main
  );

  const toggleBotForConversation = useCallback(
    async (conversationId: string, botActive: boolean) => {
<<<<<<< HEAD
      if (!clientId) return;
      const { error } = await supabase
        .from("client_channel_conversations")
        .update({ bot_active: botActive })
        .eq("id", conversationId)
        .eq("client_id", clientId);
      if (error) {
        console.error("[useOmnichannelInbox] toggleBotForConversation error:", error);
      }
    },
    [clientId]
=======
      if (!hasIdentity) return;

      if (agencyMode && orgId) {
        // omni_conversations não tem bot_active — controla via omni_status
        const newStatus = botActive ? "bot_active" : "waiting_human";
        const { error } = await supabase
          .from("omni_conversations")
          .update({ omni_status: newStatus })
          .eq("id", conversationId)
          .eq("organization_id", orgId);
        if (error) console.error("[useOmnichannelInbox] toggleBot/agency error:", error);
      } else {
        let updateQuery = supabase
          .from("client_channel_conversations")
          .update({ bot_active: botActive })
          .eq("id", conversationId);
        if (clientId) updateQuery = updateQuery.eq("client_id", clientId);
        const { error } = await updateQuery;
        if (error) console.error("[useOmnichannelInbox] toggleBot/client error:", error);
      }
    },
    [hasIdentity, agencyMode, orgId, clientId]
>>>>>>> maestria/main
  );

  // ── Filtros ─────────────────────────────────────────────────────────────────

  const setFilters = useCallback((f: InboxFilters) => {
    setFiltersState(f);
  }, []);

  // ── Conversa ativa ─────────────────────────────────────────────────────────

  const setActiveConversation = useCallback((id: string | null) => {
    setActiveConversationIdState(id);
  }, []);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;

  // ── Badges de contagem ─────────────────────────────────────────────────────

  const unreadCount = conversations.filter(
    (c) => c.status !== "resolved" && c.status !== "closed"
  ).length;

  const waitingCount = conversations.filter((c) => c.status === "waiting_human").length;

<<<<<<< HEAD
  // ── Guard: sem clientId retorna estado vazio ─────────────────────────────

  if (!clientId) {
=======
  // ── Guard: sem identidade retorna estado vazio ───────────────────────────

  if (!hasIdentity) {
>>>>>>> maestria/main
    return {
      conversations: [],
      conversationsLoading: false,
      filters,
      setFilters,
      activeConversationId: null,
      setActiveConversation,
      activeConversation: null,
      messages: [],
      messagesLoading: false,
      hasMoreMessages: false,
      loadMoreMessages: async () => {},
      sendMessage: async () => {},
      sendingMessage: false,
      myStatus: "offline",
      setMyStatus: async () => {},
      assignConversation: async () => {},
      transferConversation: async () => {},
      resolveConversation: async () => {},
      toggleBotForConversation: async () => {},
      unreadCount: 0,
      waitingCount: 0,
    };
  }

  return {
    conversations,
    conversationsLoading,
    filters,
    setFilters,
    activeConversationId,
    setActiveConversation,
    activeConversation,
    messages,
    messagesLoading,
    hasMoreMessages,
    loadMoreMessages,
    sendMessage,
    sendingMessage,
    myStatus,
    setMyStatus,
    assignConversation,
    transferConversation,
    resolveConversation,
    toggleBotForConversation,
    unreadCount,
    waitingCount,
  };
}
