# Implementation Plan — Omnichannel Inbox Improvements

**Files to modify:**
- `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
- `src/hooks/useOmnichannelInbox.ts`

**Build:** `npm run build` (Vite)  
**Lint:** `npm run lint`  
**Dev:** `npm run dev` (Vite on :8081)

---

## Fix 1 — HTML inválido no ConversationItem

- [ ] 1. No componente `ConversationItem` (~linha 188), o elemento raiz é `<button>` que contém outro `<Button>` (shadcn) interno — HTML inválido conforme o aviso do React.
  Trocar o elemento raiz de `<button>` para `<div>` com `role="button"`, `tabIndex={0}`, `onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onClick(); }}`, mantendo todas as classes CSS atuais.
  O `<Button>` "Assumir" interno permanece exatamente onde está, sem nenhuma alteração.
  
  **Arquivo:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`  
  **Antes:**
  ```tsx
  <button
    className={cn("w-full flex items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-secondary/30", isActive && "bg-secondary/40")}
    onClick={onClick}
  >
  ```
  **Depois:**
  ```tsx
  <div
    role="button"
    tabIndex={0}
    className={cn("w-full flex items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-secondary/30 cursor-pointer", isActive && "bg-secondary/40")}
    onClick={onClick}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
  >
  ```
  Fechar com `</div>` no lugar de `</button>`.

  **Verify:** `npm run build` — sem erro de compilação. No browser, o aviso `<button> cannot appear as a descendant of <button>` não aparece mais no console.

---

## Fix 2 — DialogContent sem Description

- [ ] 2. Há dois `DialogContent` sem `<DialogDescription>`: o diálogo de confirmação de merge no `ContactSheet` e o diálogo de transferência no `CenterColumn`.
  Adicionar `<DialogDescription className="sr-only">` logo abaixo do `<DialogHeader>` em cada um.
  Também importar `DialogDescription` do `@/components/ui/dialog` (adicionar ao import existente).

  **Arquivo:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
  
  No import do Dialog:
  ```tsx
  import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
  } from "@/components/ui/dialog";
  ```
  
  No diálogo de merge (`ContactSheet`, Dialog com `mergeConfirmOpen`), após `<DialogTitle>`:
  ```tsx
  <DialogDescription className="sr-only">
    Confirmar unificação de cadastros de contato
  </DialogDescription>
  ```
  
  No diálogo de transferência (`CenterColumn`, Dialog com `transferOpen`), após `<DialogTitle>`:
  ```tsx
  <DialogDescription className="sr-only">
    Transferir conversa para outro atendente
  </DialogDescription>
  ```

  **Verify:** `npm run build` — sem erro. No browser, o aviso `Missing Description` não aparece mais no console.

---

## Fix 3 — Botão "Assumir" reposicionado

- [ ] 3. Na mesma função `ConversationItem`, remover o `<div className="mt-1">` que coloca o botão "Assumir" em linha separada. Em vez disso, colocar o botão `Assumir` inline com o nome do contato, alinhado à direita com `ml-auto`.

  **Arquivo:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

  Na div que contém nome + timestamp:
  ```tsx
  <div className="flex items-center justify-between gap-1">
    <span className="text-xs font-semibold text-foreground truncate">
      {conv.contact_name ?? conv.contact_phone ?? "Desconhecido"}
    </span>
    <div className="flex items-center gap-1.5 shrink-0">
      {onAssume && myAgentId && !conv.assigned_agent_id && (
        <Button
          size="sm"
          variant="default"
          className="h-6 px-2.5 text-[10px] font-semibold"
          onClick={(e) => { e.stopPropagation(); onAssume(conv.id); }}
        >
          Assumir
        </Button>
      )}
      <span className="text-[10px] text-muted-foreground">
        {formatConvTimestamp(conv.last_message_at)}
      </span>
    </div>
  </div>
  ```
  Remover completamente o bloco `{onAssume && myAgentId && !conv.assigned_agent_id && (<div className="mt-1">...</div>)}` que estava no final do componente.

  **Verify:** `npm run build` — sem erro. Visualmente o botão "Assumir" aparece na mesma linha do nome, alinhado à direita.

---

## Fix 4 — Badge bot ativo/inativo na lista

- [ ] 4. Na seção de badges do `ConversationItem` (linha com `<ChannelBadge>` + `<StatusBadgeSmall>`), adicionar um badge de bot à direita dos outros dois.

  **Arquivo:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

  ```tsx
  <div className="flex items-center gap-1 mt-1">
    <ChannelBadge channel={conv.channel_type} small />
    <StatusBadgeSmall status={conv.status} />
    {conv.bot_active ? (
      <span className="inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-medium bg-violet-500/15 text-violet-400 border-violet-500/20">
        Bot On
      </span>
    ) : (
      <span className="inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-medium bg-red-500/10 text-red-400 border-red-500/20">
        Bot Off
      </span>
    )}
  </div>
  ```

  **Verify:** `npm run build` — sem erro. Cada item da lista mostra "Bot On" (violeta) ou "Bot Off" (vermelho) na linha de badges.

---

## Fix 5 — Badge "Aberta" mais visível

- [ ] 5. No objeto `STATUS_BADGE`, alterar a entrada `open` para usar a classe azul em vez do cinza atual.

  **Arquivo:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

  ```tsx
  open: { label: "Aberta", className: "bg-blue-500/10 text-blue-400 border-blue-500/20" },
  ```

  **Verify:** `npm run build` — sem erro. Conversas com status `open` mostram badge azul na lista.

---

## Fix 6 — ContactSheet: carregar dados de client_channel_contacts

- [ ] 6. Reescrever completamente a função `loadContact` dentro do `ContactSheet` para buscar diretamente em `client_channel_contacts` (Banco A), eliminando toda a lógica que chama `get_omni_contact_with_identities`, `upsert_omni_contact_identity`, e `omni_contacts`.
  Reescrever `handleSave` para UPDATE em `client_channel_contacts`.
  Reescrever a busca de merge para `client_channel_contacts`.
  Reescrever `handleLinkClient` / `handleUnlinkClient` para operar em `client_channel_contacts`.
  Remover a mensagem "Salve o contato primeiro" e habilitar busca de clientes/merge sem depender de `omniContactId`.

  **Arquivo:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

  **loadContact** — nova lógica:
  ```ts
  const loadContact = useCallback(async () => {
    if (!contactId || !clientId) return;
    setLoading(true);
    try {
      const { data: row, error } = await supabase
        .from('client_channel_contacts')
        .select('id, display_name, phone, email, client_id, metadata')
        .eq('id', contactId)
        .eq('client_id', clientId)
        .maybeSingle();

      if (error) throw error;

      if (row) {
        setContact({
          id: row.id,
          display_name: row.display_name ?? null,
          phone: row.phone ?? null,
          email: row.email ?? null,
          client_id: row.client_id ?? null,
          profile_pic_url: row.metadata?.avatar_url ?? null,
          metadata: row.metadata ?? null,
        });
        setProfilePicUrl(row.metadata?.avatar_url ?? null);
        setIgMeta(row.metadata?.instagram ?? null);
        setDisplayName(row.display_name ?? "");
        setPhone(row.phone ?? "");
        setEmail(row.email ?? "");
      } else {
        setContact(null);
        setDisplayName(""); setPhone(""); setEmail("");
        setProfilePicUrl(null); setIgMeta(null);
      }

      // Identidades
      const { data: ids } = await supabase
        .from('client_contact_identities')
        .select('id, channel_type, external_user_id, username')
        .eq('contact_id', contactId)
        .eq('client_id', clientId);
      setIdentities((ids ?? []) as OmniIdentity[]);

    } catch (err) {
      console.error('[ContactSheet] loadContact error:', err);
    } finally {
      setLoading(false);
    }
  }, [contactId, clientId]);
  ```

  **handleSave** — nova lógica:
  ```ts
  const handleSave = async () => {
    if (!contactId || !clientId) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('client_channel_contacts')
        .update({ display_name: displayName, phone, email })
        .eq('id', contactId)
        .eq('client_id', clientId);
      if (error) throw error;
      toast.success("Contato atualizado");
      onContactChanged?.();
      await loadContact();
    } catch (err) {
      toast.error("Erro ao salvar contato");
      console.error('[ContactSheet] handleSave:', err);
    } finally {
      setSaving(false);
    }
  };
  ```

  **handleRemoveIdentity** — manter lógica atual mas trocar tabela:
  ```ts
  const handleRemoveIdentity = async (identityId: string) => {
    const { error } = await supabase
      .from('client_contact_identities')
      .delete()
      .eq('id', identityId);
    if (error) { toast.error("Erro ao remover canal"); return; }
    setIdentities((prev) => prev.filter((i) => i.id !== identityId));
    toast.success("Canal removido");
  };
  ```
  (Esta função já usa `client_contact_identities`, não muda.)

  **handleLinkClient** e **handleUnlinkClient** — operar em `client_channel_contacts`:
  ```ts
  const handleLinkClient = async (selectedId: string, selectedName: string) => {
    if (!contactId || !clientId) return;
    setLinkingClient(true);
    try {
      const { error } = await supabase
        .from('client_channel_contacts')
        .update({ client_id: selectedId })
        .eq('id', contactId)
        .eq('client_id', clientId);
      if (error) throw error;
      setLinkedClientName(selectedName);
      setContact((c) => c ? { ...c, client_id: selectedId } : c);
      setClientSearch(""); setClientResults([]);
      toast.success("Vínculo criado");
    } catch {
      toast.error("Erro ao vincular cliente");
    } finally {
      setLinkingClient(false);
    }
  };

  const handleUnlinkClient = async () => {
    if (!contactId || !clientId) return;
    const { error } = await supabase
      .from('client_channel_contacts')
      .update({ client_id: null })
      .eq('id', contactId)
      .eq('client_id', clientId);
    if (error) { toast.error("Erro ao desvincular"); return; }
    setLinkedClientName(null);
    setContact((c) => c ? { ...c, client_id: null } : c);
    toast.success("Vínculo removido");
  };
  ```

  **Busca de merge** — usar `client_channel_contacts` com filtro por `client_id`:
  ```ts
  useEffect(() => {
    if (!mergeSearch || !contactId) { setMergeResults([]); return; }
    const timer = setTimeout(async () => {
      const { data } = await supabase
        .from('client_channel_contacts')
        .select('id, display_name, phone')
        .eq('client_id', clientId)
        .ilike('display_name', `%${mergeSearch}%`)
        .neq('id', contactId)
        .limit(10);
      setMergeResults((data ?? []) as Array<{ id: string; display_name: string | null; phone: string | null }>);
    }, 300);
    return () => clearTimeout(timer);
  }, [mergeSearch, contactId, clientId]);
  ```

  **handleMergeConfirm** — usar `contactId` diretamente (não depende de `omniContactId`):
  ```ts
  const handleMergeConfirm = async () => {
    if (!mergeTarget || !contactId || !authUserId) return;
    setMerging(true);
    try {
      const { error } = await (supabase.rpc as any)('merge_omni_contacts', {
        p_winner_id: contactId,
        p_loser_id: mergeTarget.id,
        p_merged_by: authUserId,
      });
      if (error) throw error;
      toast.success("Cadastros unificados com sucesso");
      setMergeConfirmOpen(false); setMergeTarget(null);
      setMergeSearch(""); setMergeResults([]);
      onContactChanged?.(); await loadContact();
    } catch {
      toast.error("Erro ao unificar cadastros");
    } finally {
      setMerging(false);
    }
  };
  ```

  Remover o estado `omniContactId` e todos os seus usos (já não é necessário).  
  Remover os textos "Salve o contato primeiro para vincular" e "Salve o contato primeiro para habilitar a unificação".  
  Remover os `disabled={!omniContactId}` nos inputs de busca de cliente e de merge.  
  Carregar `linkedClientName` usando `contact?.client_id` (esse campo existe em `OmniContact` como `client_id`).

  **Verify:** `npm run build` — sem erro TypeScript. Ao abrir o ContactSheet em uma conversa com `contact_id`, os dados do contato aparecem preenchidos sem o aviso "Salve o contato primeiro".

---

## Fix 7 — ContactSheet: seção "Converter para CRM"

- [ ] 7. Após a seção `{/* ── Seção 3: Vínculo a cliente ──────────────────────────── */}`, adicionar uma nova seção "Converter para CRM" com dois botões de ação futura.

  **Arquivo:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

  ```tsx
  {/* ── Seção 4: Converter para CRM ────────────────────────── */}
  <section className="space-y-2">
    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
      Converter para CRM
    </p>
    <div className="flex gap-2">
      <Button
        size="sm"
        variant="outline"
        className="flex-1 h-7 text-xs"
        onClick={() => toast.info("Em breve disponível")}
      >
        Transformar em Lead
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="flex-1 h-7 text-xs"
        onClick={() => toast.info("Em breve disponível")}
      >
        Transformar em Cliente
      </Button>
    </div>
  </section>
  ```

  A numeração da seção de unificação passa a ser "Seção 5" (ajustar o comentário se quiser, mas não é obrigatório).

  **Verify:** `npm run build` — sem erro. O ContactSheet exibe a seção "Converter para CRM" com os dois botões antes da seção de unificação.

---

## Fix 8 — Realtime no useOmnichannelInbox

- [ ] 8. Verificar o que já existe de realtime no hook (lido completamente acima) e confirmar o que falta.

  **Achado:** O hook já tem:
  - Subscription em `client_channel_conversations` com `filter: client_id=eq.${clientId}` — INSERT adiciona no início, UPDATE atualiza. ✅
  - Subscription em `client_channel_messages` com `filter: conversation_id=eq.${activeConversationId}` — INSERT com deduplicação. ✅

  **Problema encontrado:** O `mapConversation` chamado no handler de Realtime para `INSERT` não recebe o join com `client_channel_contacts` (o `payload.new` não vem com o objeto `contact`), então `contact_name` e `contact_phone` ficam `null` na conversa nova até recarregar a página.

  **Fix a aplicar:** No handler de INSERT do canal de conversas, após criar `newConv`, buscar imediatamente o dado do contato se `payload.new.contact_id` existir:

  ```ts
  (payload: any) => {
    if (payload.eventType === "INSERT") {
      const newConv = mapConversation(payload.new);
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
                      contact_avatar: contactData.metadata?.avatar_url ?? null,
                    }
                  : c
              ));
            }
          });
      }
      setConversations((prev) => [newConv, ...prev]);
    } else if (payload.eventType === "UPDATE") {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === payload.new.id
            ? { ...c, ...mapConversation({ ...payload.new, contact: null }) }
            : c
        )
      );
    }
  }
  ```

  **Arquivo:** `src/hooks/useOmnichannelInbox.ts`

  **Verify:** `npm run build` — sem erro. Em teste manual, ao criar uma nova conversa via webhook, ela aparece na lista sem precisar recarregar a página.

---

## Fix 9 — Aba "Contatos" na coluna esquerda

- [ ] 9. No componente `LeftColumn`, adicionar estado local `viewMode: "conversations" | "contacts"` e um toggle no topo que alterna entre as duas abas. Quando `viewMode === "contacts"`: buscar `client_channel_contacts` filtrando por `client_id` com busca por `display_name` ou `phone`, mostrar lista de contatos, e ao clicar abrir `ContactSheet`.

  **Arquivo:** `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

  **Mudanças no `LeftColumnProps`:** Adicionar `clientId: string | null` e `authUserId: string | null` para que a aba de contatos tenha acesso ao Supabase.

  **Implementação:**

  1. Adicionar ao `LeftColumnProps`:
     ```ts
     clientId: string | null;
     authUserId: string | null;
     organizationId: string | null;
     ```

  2. Dentro de `LeftColumn`, adicionar:
     ```ts
     const [viewMode, setViewMode] = useState<"conversations" | "contacts">("conversations");
     const [contactsList, setContactsList] = useState<Array<{
       id: string;
       display_name: string | null;
       phone: string | null;
       channel_type: string | null; // canal principal via identidade
     }>>([]);
     const [contactsLoading, setContactsLoading] = useState(false);
     const [contactSearch, setContactSearch] = useState("");
     const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
     const [contactSheetOpen, setContactSheetOpen] = useState(false);
     ```

  3. Adicionar `useEffect` para buscar contatos quando `viewMode === "contacts"`:
     ```ts
     useEffect(() => {
       if (viewMode !== "contacts" || !clientId) return;
       const timer = setTimeout(async () => {
         setContactsLoading(true);
         try {
           let query = supabase
             .from('client_channel_contacts')
             .select(`
               id, display_name, phone,
               identities:client_contact_identities(channel_type)
             `)
             .eq('client_id', clientId)
             .order('display_name', { ascending: true })
             .limit(50);

           if (contactSearch) {
             query = query.or(
               `display_name.ilike.%${contactSearch}%,phone.ilike.%${contactSearch}%`
             );
           }

           const { data, error } = await query;
           if (!error) {
             setContactsList((data ?? []).map((r: any) => ({
               id: r.id,
               display_name: r.display_name ?? null,
               phone: r.phone ?? null,
               channel_type: r.identities?.[0]?.channel_type ?? null,
             })));
           }
         } finally {
           setContactsLoading(false);
         }
       }, contactSearch ? 300 : 0);
       return () => clearTimeout(timer);
     }, [viewMode, clientId, contactSearch]);
     ```

  4. No JSX do header do `LeftColumn`, substituir o título "Mensagens" + badge por um toggle de abas:
     ```tsx
     {/* Toggle Conversas / Contatos */}
     <div className="flex items-center justify-between">
       <div className="flex rounded-md border border-border overflow-hidden">
         <button
           onClick={() => setViewMode("conversations")}
           className={cn(
             "px-3 py-1 text-[11px] font-medium transition-colors",
             viewMode === "conversations"
               ? "bg-primary/20 text-primary"
               : "text-muted-foreground hover:bg-secondary/40"
           )}
         >
           Conversas
           {unreadCount > 0 && (
             <span className="ml-1 h-4 min-w-4 px-0.5 rounded-full bg-blue-500 text-[9px] font-bold text-white inline-flex items-center justify-center">
               {unreadCount}
             </span>
           )}
         </button>
         <button
           onClick={() => setViewMode("contacts")}
           className={cn(
             "px-3 py-1 text-[11px] font-medium transition-colors",
             viewMode === "contacts"
               ? "bg-primary/20 text-primary"
               : "text-muted-foreground hover:bg-secondary/40"
           )}
         >
           Contatos
         </button>
       </div>
       <AgentStatusToggle status={myStatus} onStatusChange={setMyStatus} />
     </div>
     ```

  5. No corpo da coluna (após o header), renderizar condicionalmente:
     - Se `viewMode === "conversations"`: renderizar a lista atual de conversas (filtros de canal/status/busca ficam apenas nessa aba).
     - Se `viewMode === "contacts"`: mostrar `<Input>` de busca próprio (`contactSearch`) e a lista de contatos:

     ```tsx
     {viewMode === "contacts" && (
       <>
         <div className="px-3 pt-2 pb-1 shrink-0">
           <div className="relative">
             <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
             <Input
               placeholder="Buscar contato..."
               className="pl-7 h-7 text-xs bg-secondary/30 border-border"
               value={contactSearch}
               onChange={(e) => setContactSearch(e.target.value)}
             />
           </div>
         </div>
         <div className="flex-1 overflow-y-auto">
           {contactsLoading && (
             <div className="flex justify-center py-8">
               <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
             </div>
           )}
           {!contactsLoading && contactsList.length === 0 && (
             <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
               <User className="h-8 w-8 text-muted-foreground/30 mb-2" />
               <p className="text-xs text-muted-foreground">Nenhum contato</p>
             </div>
           )}
           {!contactsLoading && contactsList.map((c) => {
             const initials = c.display_name
               ? c.display_name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase()
               : "?";
             return (
               <div
                 key={c.id}
                 role="button"
                 tabIndex={0}
                 className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-secondary/30 cursor-pointer transition-colors"
                 onClick={() => { setSelectedContactId(c.id); setContactSheetOpen(true); }}
                 onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedContactId(c.id); setContactSheetOpen(true); } }}
               >
                 <div className="h-9 w-9 shrink-0 rounded-full bg-primary/20 flex items-center justify-center text-xs font-semibold text-primary">
                   {initials}
                 </div>
                 <div className="flex-1 min-w-0">
                   <p className="text-xs font-semibold text-foreground truncate">
                     {c.display_name ?? "Sem nome"}
                   </p>
                   <div className="flex items-center gap-1.5 mt-0.5">
                     {c.channel_type && <ChannelBadge channel={c.channel_type} small />}
                     {c.phone && (
                       <span className="text-[10px] text-muted-foreground truncate">{c.phone}</span>
                     )}
                   </div>
                 </div>
               </div>
             );
           })}
         </div>

         {/* ContactSheet para a aba de contatos */}
         <ContactSheet
           contactId={selectedContactId}
           channelType={null}
           clientId={clientId}
           organizationId={organizationId}
           authUserId={authUserId}
           open={contactSheetOpen}
           onOpenChange={setContactSheetOpen}
         />
       </>
     )}
     ```

  6. Manter os filtros de canal/status/busca visíveis apenas quando `viewMode === "conversations"` (envolver com `{viewMode === "conversations" && (...)}` no header).

  7. Nos dois lugares onde `LeftColumn` é instanciado no `OmnichannelInboxPage` (linha ~1703), passar as props adicionais:
     ```tsx
     clientId={auth?.id ?? null}
     authUserId={auth?.user?.id ?? null}
     organizationId={auth?.organization_id ?? null}
     ```

  **Verify:** `npm run build` — sem erro TypeScript. No browser a aba "Contatos" lista os contatos cadastrados para o cliente e ao clicar abre o `ContactSheet` com os dados corretos.

---

## Ordem de execução e dependências

Os fixes 1–5 são independentes entre si e podem ser aplicados em qualquer ordem.  
O Fix 6 deve vir antes do Fix 7 (o Fix 7 é adição de seção dentro do `ContactSheet` já refatorado).  
O Fix 9 depende do Fix 6 (usa `ContactSheet` refatorado e precisa das props `clientId`/`authUserId`/`organizationId`).  
O Fix 8 é independente dos demais (modifica apenas `useOmnichannelInbox.ts`).

**Sequência recomendada:** 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9

Após todos os fixes: `npm run build` deve compilar sem erros e `npm run lint` sem warnings novos.
