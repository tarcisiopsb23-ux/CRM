/**
 * useOmnichannelInbox — versão agência (Maestr.IA)
 *
 * Hook do inbox omnichannel para o CRM interno da agência.
 * Usa tabelas omni_* (agência) e useAuth (não useClientAuth do C8 Control).
 *
 * Tabelas: omni_conversations, omni_messages, omni_contacts
 * Auth: useAuth do AuthContext da agência
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/hooks/useOrganization";

// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface InboxFilters {
  channel?: string | null;
  status?: string | null;
  search?: string;
  assignedToMe?: boolean;
  urgentOnly?: boolean;
  finalized?: boolean;
  unassigned?: boolean;
  botActive?: boolean;
}

export interface Conversation {
  id: string;
  client_id: string | null;
  organization_id: string;
  channel_type: string;
  meta_connection_id: string | null;
  contact_id: string | null;
  omni_contact_id?: string | null;
  status: string;
  priority: string;
  bot_active: boolean;
  assigned_agent_id: string | null;
  last_message_at: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_avatar: string | null;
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
  resolveConversation: (conversationId: string) => Promise<void>;
  unreadCount: number;
  waitingCount: number;
}

// ─── Constantes ───────────────────────────────────────────────────────────────

const PAGE_SIZE = 30;

// ─── Helpers ─────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapConversation(row: any): Conversation {
  const contact = row.contact ?? {};
  const lastMsgArr = Array.isArray(row.last_msg) ? row.last_msg : [];
  const lastMsg = lastMsgArr[0] ?? null;
  let preview: string | null = null;
  if (lastMsg) {
    if (lastMsg.content) preview = lastMsg.content;
    else if (lastMsg.message_type === "image") preview = "🖼 Imagem";
    else if (lastMsg.message_type === "audio") preview = "🎵 Áudio";
    else if (lastMsg.message_type === "document") preview = "📄 Documento";
    else preview = "—";
  }
  return {
    id: row.id,
    client_id: row.client_id ?? null,
    organization_id: row.organization_id,
    channel_type: row.channel_type,
    meta_connection_id: row.meta_connection_id ?? null,
    contact_id: row.contact_id ?? row.omni_contact_id ?? null,
    omni_contact_id: row.omni_contact_id ?? null,
    status: row.omni_status ?? row.status ?? "open",
    priority: row.priority ?? "medium",
    bot_active: row.bot_active ?? true,
    assigned_agent_id: row.assigned_agent_id ?? null,
    last_message_at: row.last_message_at ?? null,
    contact_name: contact.display_name ?? null,
    contact_phone: contact.phone ?? null,
    contact_avatar: contact.metadata?.avatar_url ?? null,
    last_message_preview: preview,
    unread_count: 0,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapMessage(row: any): Message {
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    direction: row.direction,
    sender_type: row.sender_type,
    sender_name: row.sender_name ?? null,
    channel_type: row.channel_type ?? "whatsapp",
    message_type: row.message_type ?? "text",
    content: row.content ?? null,
    media_url: row.media_url ?? null,
    media_type: row.media_type ?? null,
    media_caption: row.media_caption ?? null,
    delivery_status: row.delivery_status ?? "sent",
    created_at: row.created_at,
    is_internal: row.sender_type === "system" || !!(row.metadata?.is_internal),
  };
}

// ─── Hook principal ───────────────────────────────────────────────────────────

export function useOmnichannelInbox(): UseOmnichannelInboxReturn {
  const { profile } = useAuth();
  const orgId = useOrganization();
  const userId = profile?.id ?? null;

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [filters, setFiltersState] = useState<InboxFilters>({});
  const [activeConversationId, setActiveConversationIdState] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [hasMoreMessages, setHasMore] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);

  const oldestMessageTimestampRef = useRef<string | null>(null);

  // ── Carregar conversas ─────────────────────────────────────────────────────

  const fetchConversations = useCallback(async () => {
    if (!orgId) return;
    setConversationsLoading(true);
    try {
      // omni_conversations usa omni_status em vez de status
      let query = supabase
        .from("omni_conversations")
        .select(`
          id, organization_id, client_id, channel_type, meta_connection_id,
          contact_id, omni_contact_id, omni_status, priority, bot_active,
          assigned_agent_id, last_message_at,
          contact:omni_contacts!omni_conversations_omni_contact_id_fkey(
            display_name, phone, metadata
          )
        `)
        .eq("organization_id", orgId)
        .order("last_message_at", { ascending: false, nullsFirst: false });

      if (filters.channel) {
        const ch = filters.channel;
        if (ch === "instagram") {
          query = query.in("channel_type", ["instagram", "instagram_dm", "instagram_comment"]);
        } else if (ch === "facebook") {
          query = query.in("channel_type", ["facebook", "facebook_dm", "facebook_comment"]);
        } else {
          query = query.eq("channel_type", ch);
        }
      }
      if (filters.status) {
        query = query.eq("omni_status", filters.status);
      } else if (!filters.finalized) {
        query = query.not("omni_status", "in", '("resolved","closed")');
      }
      if (filters.finalized) {
        query = query.in("omni_status", ["resolved", "closed"]);
      }
      if (filters.assignedToMe && userId) {
        query = query.eq("assigned_agent_id", userId);
      }
      if (filters.unassigned) {
        query = query.is("assigned_agent_id", null);
      }
      if (filters.botActive) {
        query = query.eq("bot_active", true);
      }

      const { data, error } = await query;
      if (error) {
        console.error("[useOmnichannelInbox] fetchConversations error:", error);
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let mapped = (data ?? []).map((row: any) => mapConversation(row));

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
  }, [orgId, userId, filters]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  // ── Realtime: conversas ────────────────────────────────────────────────────

  useEffect(() => {
    if (!orgId) return;
    const channel = supabase
      .channel(`omni-conversations-${orgId}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "omni_conversations",
        filter: `organization_id=eq.${orgId}`,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      }, (payload: any) => {
        if (payload.eventType === "INSERT") {
          setConversations((prev) => [mapConversation(payload.new), ...prev]);
        } else if (payload.eventType === "UPDATE") {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === payload.new.id
                ? { ...c, ...mapConversation({ ...payload.new, contact: null }) }
                : c
            )
          );
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [orgId]);

  // ── Carregar mensagens ─────────────────────────────────────────────────────

  const fetchMessages = useCallback(async (conversationId: string) => {
    setMessagesLoading(true);
    oldestMessageTimestampRef.current = null;
    try {
      // omni_messages usa tabela diferente de client_channel_messages
      const { data, error } = await supabase
        .from("omni_messages")
        .select("id, conversation_id, direction, sender_type, sender_name, channel_type, message_type, content, media_url, media_type, media_caption, delivery_status, created_at, metadata")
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
  }, []);

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      setHasMore(false);
      oldestMessageTimestampRef.current = null;
      return;
    }
    fetchMessages(activeConversationId);
  }, [activeConversationId, fetchMessages]);

  // ── Realtime: mensagens ────────────────────────────────────────────────────

  useEffect(() => {
    if (!activeConversationId) return;
    const msgChannel = supabase
      .channel(`omni-messages-${activeConversationId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "omni_messages",
        filter: `conversation_id=eq.${activeConversationId}`,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      }, (payload: any) => {
        const newMsg = mapMessage(payload.new);
        setMessages((prev) => {
          if (prev.some((m) => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
      })
      .subscribe();
    return () => { supabase.removeChannel(msgChannel); };
  }, [activeConversationId]);

  // ── Paginação ──────────────────────────────────────────────────────────────

  const loadMoreMessages = useCallback(async () => {
    if (!activeConversationId || !oldestMessageTimestampRef.current) return;
    const { data } = await supabase
      .from("omni_messages")
      .select("id, conversation_id, direction, sender_type, sender_name, channel_type, message_type, content, media_url, media_type, media_caption, delivery_status, created_at, metadata")
      .eq("conversation_id", activeConversationId)
      .lt("created_at", oldestMessageTimestampRef.current)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const older = (data ?? []).map((r: any) => mapMessage(r)).reverse();
    setMessages((prev) => [...older, ...prev]);
    setHasMore((data?.length ?? 0) === PAGE_SIZE);
    if (older.length > 0) oldestMessageTimestampRef.current = older[0].created_at;
  }, [activeConversationId]);

  // ── Envio de mensagem ──────────────────────────────────────────────────────

  const sendMessage = useCallback(async (params: SendMessageParams) => {
    const activeConv = conversations.find((c) => c.id === params.conversationId);
    if (!activeConv || !orgId) return;
    setSendingMessage(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error("Não autenticado");

      await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-message`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            connection_id: activeConv.meta_connection_id,
            organization_id: orgId,
            channel_type: activeConv.channel_type,
            recipient_id: activeConv.contact_id,
            message_type: params.messageType ?? "text",
            content: params.mediaUrl ?? params.content,
            conversation_id: params.conversationId,
          }),
        }
      );
    } catch (e) {
      console.error("[useOmnichannelInbox] sendMessage error:", e);
    } finally {
      setSendingMessage(false);
    }
  }, [conversations, orgId]);

  // ── Resolver conversa ──────────────────────────────────────────────────────

  const resolveConversation = useCallback(async (conversationId: string) => {
    await supabase
      .from("omni_conversations")
      .update({ omni_status: "resolved", updated_at: new Date().toISOString() })
      .eq("id", conversationId);
  }, []);

  // ── Derivados ──────────────────────────────────────────────────────────────

  const setFilters = useCallback((f: InboxFilters) => setFiltersState(f), []);
  const setActiveConversation = useCallback((id: string | null) => setActiveConversationIdState(id), []);
  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;
  const unreadCount = conversations.filter((c) => c.status === "waiting_human").length;
  const waitingCount = conversations.filter((c) => c.status === "waiting_human").length;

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
    resolveConversation,
    unreadCount,
    waitingCount,
  };
}
