# Implementation Plan — Omnichannel Inbox Improvements

## Arquivos a modificar
- `src/pages/public-dashboard/OmnichannelInboxPage.tsx` (~1820 linhas)
- `src/hooks/useOmnichannelInbox.ts` (~380 linhas)

**NÃO TOCAR**: nenhum arquivo em `migrations/` ou `supabase/functions/`.

---

## Estrutura atual relevante

### useOmnichannelInbox.ts — estado do Realtime
O hook **já tem** subscriptions Realtime funcionando:
- Linha ~198–218: subscription em `client_channel_conversations` (INSERT + UPDATE) — **existe**
- Linha ~256–280: subscription em `client_channel_messages` (INSERT) — **existe**
Portanto a melhoria #2 já está implementada. O plano confirma isso e não toca no hook.

### OmnichannelInboxPage.tsx — estrutura linha a linha das áreas afetadas

#### ConversationItem (linhas 188–253)
```
188  function ConversationItem({ conv, isActive, onClick, onAssume, myAgentId })
207    <div className="flex items-center justify-between gap-1">   ← linha do nome
208      <span ...>{conv.contact_name ?? ...}</span>              ← nome
209      <span ...>{formatConvTimestamp(...)}</span>              ← timestamp
211    <div className="flex items-center justify-between gap-1 mt-0.5"> ← linha do preview
212      <span ...>{conv.last_message_preview ?? "—"}</span>
213      {conv.unread_count > 0 && <span ...>badge de não lidos</span>}
215    <div className="flex items-center gap-1 mt-1">              ← linha dos badges
216      <ChannelBadge channel={conv.channel_type} small />
217      <StatusBadgeSmall status={conv.status} />
219    {onAssume && myAgentId && !conv.assigned_agent_id && (      ← botão Assumir atual
220      <div className="mt-1" onClick={e => e.stopPropagation()}>
221        <Button size="sm" variant="outline" className="h-5 px-2 text-[10px]">
             Assumir
```

#### STATUS_BADGE map (linhas 148–156)
```
open: { label: "Aberta", className: "bg-slate-600/15 text-slate-400 border-slate-600/20" }
```
Deve mudar para: `bg-blue-500/10 text-blue-400 border-blue-500/20`

#### ContactSheet.loadContact (linhas 453–503)
- Chama RPC `get_omni_contact_with_identities` (busca em `omni_contacts`)
- Fallback: busca em `client_contact_identities` e chama `upsert_omni_contact_identity`
- **Problema**: ignora `client_channel_contacts` completamente

#### ContactSheet.handleSave (linhas 530–563)
- UPDATE em `omni_contacts` — errado, deve ser `client_channel_contacts`

#### Seção 3 — clientSearch (linhas 572–599)
- `handleLinkClient`: UPDATE em `omni_contacts.client_id` — errado
- Busca de clientes: já usa `clients`, está correto

#### Seção 4 — mergeSearch (linhas 603–618)
- Busca em `omni_contacts` — deve ser `client_channel_contacts`
- Chama RPC `merge_omni_contacts` — manter por ora (toast "em breve" se não existir RPC equivalente)

#### Seção guardada por `!omniContactId` (linhas 883, 909)
```
{!omniContactId && <p>Salve o contato primeiro para vincular</p>}
{!omniContactId && <p>Salve o contato primeiro para habilitar a unificação</p>}
```
Deve ser substituído por verificação de `!contactId` (mas contactId sempre existe ao abrir o sheet).

#### LeftColumn (linhas 964–1070)
- Header fixo com "Mensagens" + contador
- Campo de busca
- Filtro canal (botões pill)
- Filtro status (botões pill)
- Lista de `ConversationItem`

---

## Plano de implementação (ordenado por dependência)

### Item 1 — Corrigir badge "Aberta" no STATUS_BADGE (sem dependências)

**O que fazer**: Alterar a `className` da entrada `open` no objeto `STATUS_BADGE` (linha ~155).

**Arquivo**: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

**Mudança exata**:
```tsx
// ANTES
open: { label: "Aberta", className: "bg-slate-600/15 text-slate-400 border-slate-600/20" },

// DEPOIS
open: { label: "Aberta", className: "bg-blue-500/10 text-blue-400 border-blue-500/20" },
```

**Verify**: Build sem erros — `npm run build` ou `npx tsc --noEmit`.

---

### Item 2 — Refatorar ConversationItem: botão Assumir inline + badge Bot

**O que fazer**: Reestruturar o layout do `ConversationItem` para:
1. Mover o botão "Assumir" para a linha do nome (alinhado à direita com `ml-auto`)
2. Adicionar badge Bot Ativo/Inativo na linha dos badges de canal/status

**Arquivo**: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

**Substituir a função `ConversationItem` inteira** (linhas 188–253):

```tsx
function ConversationItem({
  conv,
  isActive,
  onClick,
  onAssume,
  myAgentId,
}: {
  conv: Conversation;
  isActive: boolean;
  onClick: () => void;
  onAssume?: (convId: string) => void;
  myAgentId?: string | null;
}) {
  const showAssume = !!(onAssume && myAgentId && !conv.assigned_agent_id);

  return (
    <button
      className={cn(
        "w-full flex items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-secondary/30",
        isActive && "bg-secondary/40"
      )}
      onClick={onClick}
    >
      <ConvAvatar conv={conv} />
      <div className="flex-1 min-w-0">
        {/* Linha do nome + botão Assumir */}
        <div className="flex items-center gap-1">
          <span className="text-xs font-semibold text-foreground truncate flex-1">
            {conv.contact_name ?? conv.contact_phone ?? "Desconhecido"}
          </span>
          {showAssume ? (
            <Button
              size="sm"
              variant="default"
              className="h-6 px-2 text-[10px] font-semibold shrink-0 ml-auto"
              onClick={(e) => { e.stopPropagation(); onAssume!(conv.id); }}
            >
              Assumir
            </Button>
          ) : (
            <span className="text-[10px] text-muted-foreground shrink-0 ml-auto">
              {formatConvTimestamp(conv.last_message_at)}
            </span>
          )}
        </div>
        {/* Linha do preview + timestamp quando "Assumir" aparece */}
        <div className="flex items-center justify-between gap-1 mt-0.5">
          <span className="text-[11px] text-muted-foreground truncate flex-1">
            {conv.last_message_preview ?? "—"}
          </span>
          {showAssume && (
            <span className="text-[10px] text-muted-foreground shrink-0">
              {formatConvTimestamp(conv.last_message_at)}
            </span>
          )}
          {conv.unread_count > 0 && (
            <span className="h-4 w-4 shrink-0 rounded-full bg-blue-500 flex items-center justify-center text-[9px] font-bold text-white">
              {conv.unread_count > 9 ? "9+" : conv.unread_count}
            </span>
          )}
        </div>
        {/* Linha dos badges */}
        <div className="flex items-center gap-1 mt-1">
          <ChannelBadge channel={conv.channel_type} small />
          <StatusBadgeSmall status={conv.status} />
          {/* Badge Bot */}
          {conv.bot_active ? (
            <span className="inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 border-emerald-500/20">
              🤖 Bot On
            </span>
          ) : (
            <span className="inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-medium bg-red-500/10 text-red-400 border-red-500/20">
              🤖 Bot Off
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
```

**Armadilha**: O `Button` do Shadcn com `variant="default"` tem um tamanho mínimo via Tailwind que pode ultrapassar a linha. O className `h-6 px-2 text-[10px]` sobrescreve via merge — confirmar que funciona visualmente. Se houver conflito de tamanho, usar `variant="outline"` com `border-primary/60 text-primary`.

**Verify**: `npx tsc --noEmit` sem erros.

---

### Item 3 — Confirmar estado do Realtime (sem alterações de código)

**O que fazer**: Verificar no `useOmnichannelInbox.ts` que as subscriptions já existem (elas existem — linhas 198–218 para conversas e 256–280 para mensagens). **Nenhuma alteração necessária** no hook.

**Ação**: Apenas documentar no código com um comentário confirmatório, se desejado. Não alterar lógica.

**Verify**: Nenhum build necessário — item de confirmação.

---

### Item 4 — ContactSheet: corrigir loadContact para usar client_channel_contacts

**Dependência**: Nenhuma (ContactSheet é um componente isolado).

**O que fazer**: Reescrever a função `loadContact` do `ContactSheet` para:
1. Buscar diretamente em `client_channel_contacts` pelo `contactId`
2. Buscar identidades em `client_contact_identities` (já está correto na query de fallback, mas precisa ser o caminho primário)
3. Remover toda a lógica de `get_omni_contact_with_identities` e `upsert_omni_contact_identity`

**Arquivo**: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

**Estado dos estados no ContactSheet**: Substituir `omniContactId` por um estado chamado `localContactId` inicializado com o `contactId` prop. Na prática, como o contato já existe em `client_channel_contacts` quando o sheet abre (a conversa foi criada com um contact_id), sempre haverá dados.

**Novo `loadContact`**:
```tsx
const loadContact = useCallback(async () => {
  if (!contactId || !clientId) return;
  setLoading(true);
  try {
    // 1. Buscar contato em client_channel_contacts (Banco A)
    const { data: contactRow, error: contactError } = await supabase
      .from('client_channel_contacts')
      .select('id, client_id, display_name, phone, email, profile_pic_url, metadata')
      .eq('id', contactId)
      .eq('client_id', clientId)
      .maybeSingle();

    if (contactError) throw contactError;

    if (contactRow) {
      setOmniContactId(contactRow.id);  // reutiliza estado como "contactId resolvido"
      setContact({
        id: contactRow.id,
        display_name: contactRow.display_name,
        phone: contactRow.phone,
        email: contactRow.email,
        client_id: contactRow.client_id,
        profile_pic_url: contactRow.profile_pic_url,
        metadata: contactRow.metadata,
      } as OmniContact);
      setProfilePicUrl(contactRow.profile_pic_url ?? null);
      setIgMeta(contactRow.metadata?.instagram ?? null);
      setDisplayName(contactRow.display_name ?? "");
      setPhone(contactRow.phone ?? "");
      setEmail(contactRow.email ?? "");
    } else {
      // Contato não encontrado — form vazio para eventual criação
      setOmniContactId(null);
      setContact(null);
      setProfilePicUrl(null);
      setIgMeta(null);
      setDisplayName("");
      setPhone("");
      setEmail("");
    }

    // 2. Buscar identidades em client_contact_identities
    const { data: identityRows } = await supabase
      .from('client_contact_identities')
      .select('id, channel_type, external_user_id, username')
      .eq('contact_id', contactId)
      .eq('client_id', clientId);

    setIdentities((identityRows ?? []) as OmniIdentity[]);

    // linked client name é carregado pelo useEffect que observa contact?.client_id
    setLinkedClientName(null); // será preenchido pelo useEffect abaixo
  } catch (err) {
    console.error('[ContactSheet] loadContact error:', err);
  } finally {
    setLoading(false);
  }
}, [contactId, clientId]);
```

**Armadilha**: O `useEffect` que carrega `linkedClientName` observa `contact?.client_id` — ele continuará funcionando pois `contact.client_id` é preenchido do `contactRow.client_id`.

**Verify**: `npx tsc --noEmit`. Abrir um item de conversa, clicar no nome do contato — o sheet deve mostrar dados reais de nome/telefone.

---

### Item 5 — ContactSheet: corrigir handleSave, handleRemoveIdentity, handleLinkClient, handleUnlinkClient, mergeSearch

**Dependência**: Item 4 (establece que `omniContactId` agora é o ID de `client_channel_contacts`).

**O que fazer**: Corrigir todas as operações de escrita para apontar às tabelas corretas.

**Arquivo**: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`

#### 5a. handleSave

```tsx
const handleSave = async () => {
  setSaving(true);
  try {
    if (!omniContactId) {
      // Contato não encontrado — criar novo em client_channel_contacts
      if (!clientId || !displayName) {
        toast.error("Preencha o nome para criar o contato");
        return;
      }
      const orgId = organizationId;
      const { data: newContact, error } = await supabase
        .from('client_channel_contacts')
        .insert({
          client_id: clientId,
          organization_id: orgId,
          display_name: displayName,
          phone: phone || null,
          email: email || null,
        })
        .select('id')
        .single();
      if (error) throw error;
      setOmniContactId(newContact.id);
    } else {
      const { error } = await supabase
        .from('client_channel_contacts')
        .update({ display_name: displayName, phone: phone || null, email: email || null })
        .eq('id', omniContactId)
        .eq('client_id', clientId!);
      if (error) throw error;
    }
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

#### 5b. handleRemoveIdentity

```tsx
const handleRemoveIdentity = async (identityId: string) => {
  const { error } = await supabase
    .from('client_contact_identities')  // ← era omni_contact_identities
    .delete()
    .eq('id', identityId);
  if (error) { toast.error("Erro ao remover canal"); return; }
  setIdentities((prev) => prev.filter((i) => i.id !== identityId));
  toast.success("Canal removido");
};
```

#### 5c. handleLinkClient

```tsx
const handleLinkClient = async (selectedId: string, selectedName: string) => {
  if (!omniContactId || !clientId) return;
  setLinkingClient(true);
  try {
    const { error } = await supabase
      .from('client_channel_contacts')  // ← era omni_contacts
      .update({ client_id: selectedId })  // ATENÇÃO: client_id aqui é o FK para clients
      .eq('id', omniContactId)
      .eq('client_id', clientId);
    if (error) throw error;
    setLinkedClientName(selectedName);
    setContact((c) => c ? { ...c, client_id: selectedId } : c);
    setClientSearch("");
    setClientResults([]);
    toast.success("Vínculo criado");
  } catch {
    toast.error("Erro ao vincular cliente");
  } finally {
    setLinkingClient(false);
  }
};
```

**Armadilha importante**: `client_channel_contacts.client_id` é o ID do TENANT (não do cliente final). Há também a coluna `crm_contact_id UUID REFERENCES public.client_crm_contacts(id)` e `lead_id UUID` (sem FK, por isolamento). O campo de "vínculo ao cliente" no sheet precisa de clareza — significa vincular a um `client` (tenant/empresa) ou a um `client_crm_contact`? Baseado no código existente (busca em tabela `clients`), está correto usar `client_id`. Manter comportamento existente.

#### 5d. handleUnlinkClient

```tsx
const handleUnlinkClient = async () => {
  if (!omniContactId || !clientId) return;
  const { error } = await supabase
    .from('client_channel_contacts')
    .update({ client_id: clientId })  // restaura o client_id original (não anula — seria erro de FK)
    .eq('id', omniContactId);
  // Na verdade: se client_id é NOT NULL + FK, não pode ser null.
  // Rever: "desvincular" pode significar limpar crm_contact_id ou deixar como está.
  // Por ora: toast info explicando a restrição.
  if (error) { toast.error("Erro ao desvincular"); return; }
  toast.success("Vínculo removido");
};
```

**Armadilha crítica**: `client_channel_contacts.client_id` é `NOT NULL` e é um FK para `clients`. Você não pode setar para NULL. A funcionalidade de "desvincular" provavelmente foi pensada para `omni_contacts.client_id` que é nullable. Para `client_channel_contacts`, o `client_id` é permanente (é o dono do contato). A opção "Desvincular" deve ser **removida do UI** ou mapeada para `crm_contact_id = NULL`. Decisão: remover o botão "Desvincular" da seção 3, já que não faz sentido para `client_channel_contacts`. Mostrar apenas o nome do cliente vinculado sem opção de remover.

#### 5e. mergeSearch — muda para client_channel_contacts

```tsx
useEffect(() => {
  if (!mergeSearch || !omniContactId || !clientId) { setMergeResults([]); return; }
  const timer = setTimeout(async () => {
    const { data } = await supabase
      .from('client_channel_contacts')  // ← era omni_contacts
      .select('id, display_name, phone')
      .eq('client_id', clientId)        // ← restringir ao mesmo tenant
      .ilike('display_name', `%${mergeSearch}%`)
      .neq('id', omniContactId)
      .limit(10);
    setMergeResults((data ?? []) as Array<{ id: string; display_name: string | null; phone: string | null }>);
  }, 300);
  return () => clearTimeout(timer);
}, [mergeSearch, omniContactId, clientId]);
```

**Armadilha**: A RPC `merge_omni_contacts` opera em `omni_contacts`. Se usada com IDs de `client_channel_contacts`, falhará. Por enquanto, no `handleMergeConfirm`, fazer UPDATE direto transferindo identidades ao invés da RPC, ou mostrar toast "funcionalidade em breve". Decisão: mostrar toast "Em breve: esta operação requer migração de dados" e não chamar a RPC até ter a equivalente para `client_channel_contacts`.

**Verify**: `npx tsc --noEmit`. Abrir ContactSheet, verificar que os dados são lidos e salvos corretamente.

---

### Item 6 — ContactSheet: habilitar merge/link quando contactId preenchido

**Dependência**: Item 4 e 5.

**O que fazer**: Remover a condição `!omniContactId` que bloqueia as seções 3 e 4, substituindo pela condição `!contactId` (prop recebida). Como `contactId` sempre tem valor quando o sheet está aberto a partir de uma conversa com contato, as seções estarão sempre habilitadas.

**Mudanças**:
1. Na seção 3 (input `clientSearch`): remover `disabled={!omniContactId}` → não precisa de disabled (o botão de busca já depende de `clientSearch` ter valor)
2. Na seção 3: remover o `<p>Salve o contato primeiro para vincular</p>` (`!omniContactId` block — linhas 860–863)
3. Na seção 4 (input `mergeSearch`): remover `disabled={!omniContactId}` 
4. Na seção 4: remover o `<p>Salve o contato primeiro para habilitar a unificação</p>` (`!omniContactId` block — linhas 906–909)

**Verify**: `npx tsc --noEmit`. Abrir ContactSheet de uma conversa — as seções de merge e link devem estar ativas imediatamente.

---

### Item 7 — ContactSheet: nova seção "Converter para CRM"

**Dependência**: Item 5 (handleSave corrigido, omniContactId disponível).

**O que fazer**: Adicionar nova `<section>` entre "Vínculo ao cliente" e "Unificar cadastros" com dois botões:
- "Transformar em Lead" — abre Dialog com campos pré-preenchidos; ao confirmar, faz INSERT em `leads` com fallback toast "Em breve disponível" se falhar (a tabela `leads` é do Banco B, não acessível via Supabase do Banco A)
- "Transformar em Cliente" — toast "Em breve disponível" (requer fluxo de provisionamento completo)

**Por que toast "em breve" para Lead**: A tabela `leads` pertence ao Banco B de cada cliente (banco Supabase individual). O `supabase` importado em `OmnichannelInboxPage` é o Banco A. O acesso ao Banco B requer `useDynamicClient` com as credenciais do cliente. A funcionalidade completa requer infra não disponível aqui. A decisão é expor o botão com Intent claro e informar o usuário.

**Novos estados a adicionar no ContactSheet**:
```tsx
const [convertDialogOpen, setConvertDialogOpen] = useState(false);
const [convertType, setConvertType] = useState<"lead" | "client">("lead");
const [convertName, setConvertName] = useState("");
const [convertPhone, setConvertPhone] = useState("");
const [convertEmail, setConvertEmail] = useState("");
const [converting, setConverting] = useState(false);
```

**JSX da nova seção** (inserir após a seção "Vínculo ao cliente"):
```tsx
{/* ── Seção CRM: Converter ──────────────────────────────── */}
<section className="space-y-2">
  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
    Converter para CRM
  </p>
  <div className="flex gap-2">
    <Button
      size="sm"
      variant="outline"
      className="flex-1 h-7 text-xs"
      onClick={() => {
        setConvertType("lead");
        setConvertName(displayName);
        setConvertPhone(phone);
        setConvertEmail(email);
        setConvertDialogOpen(true);
      }}
    >
      Transformar em Lead
    </Button>
    <Button
      size="sm"
      variant="outline"
      className="flex-1 h-7 text-xs"
      onClick={() => toast.info("Em breve: transformar contato em cliente")}
    >
      Transformar em Cliente
    </Button>
  </div>
</section>
```

**Dialog de conversão** (adicionar junto ao Dialog de merge):
```tsx
<Dialog open={convertDialogOpen} onOpenChange={setConvertDialogOpen}>
  <DialogContent className="sm:max-w-sm">
    <DialogHeader>
      <DialogTitle className="text-sm">
        {convertType === "lead" ? "Transformar em Lead" : "Transformar em Cliente"}
      </DialogTitle>
    </DialogHeader>
    <div className="space-y-2">
      <div>
        <Label className="text-xs">Nome</Label>
        <Input value={convertName} onChange={(e) => setConvertName(e.target.value)} className="h-8 text-sm mt-1" />
      </div>
      <div>
        <Label className="text-xs">Telefone</Label>
        <Input value={convertPhone} onChange={(e) => setConvertPhone(e.target.value)} className="h-8 text-sm mt-1" />
      </div>
      <div>
        <Label className="text-xs">E-mail</Label>
        <Input value={convertEmail} onChange={(e) => setConvertEmail(e.target.value)} className="h-8 text-sm mt-1" />
      </div>
    </div>
    <DialogFooter>
      <Button variant="outline" size="sm" onClick={() => setConvertDialogOpen(false)}>Cancelar</Button>
      <Button
        size="sm"
        disabled={converting || !convertName}
        onClick={async () => {
          setConverting(true);
          // leads pertence ao Banco B — acesso direto não disponível aqui
          toast.info("Em breve: conversão para lead via CRM do cliente");
          setConvertDialogOpen(false);
          setConverting(false);
        }}
      >
        {converting ? "Convertendo..." : "Confirmar"}
      </Button>
    </DialogFooter>
  </DialogContent>
</Dialog>
```

**Verify**: `npx tsc --noEmit`. Botões aparecem no sheet, dialogo abre com campos pré-preenchidos.

---

### Item 8 — Aba "Contatos" na coluna esquerda

**Dependência**: Nenhuma (é adição à `LeftColumn`).

**O que fazer**:
1. Adicionar estado `leftTab: "conversations" | "contacts"` no componente `OmnichannelInboxPage`
2. Passar para `LeftColumn` via props
3. Em `LeftColumn`: adicionar toggle de tabs no topo
4. Criar componente `ContactListItem` para renderizar cada contato
5. Lógica de busca e listagem de `client_channel_contacts`

**Props adicionais para LeftColumn**:
```tsx
interface LeftColumnProps {
  // ... existentes ...
  leftTab: "conversations" | "contacts";
  onTabChange: (tab: "conversations" | "contacts") => void;
  clientId: string | null;
  onOpenContactSheet: (contactId: string) => void;
}
```

**Estado no OmnichannelInboxPage**:
```tsx
const [leftTab, setLeftTab] = useState<"conversations" | "contacts">("conversations");
const [contactSheetContactId, setContactSheetContactId] = useState<string | null>(null);
const [contactSheetOpen, setContactSheetOpen] = useState(false);
```

**Nota**: `ContactSheet` atualmente só existe dentro de `CenterColumn`. Para abrir a partir da aba Contatos (sem uma conversa ativa), o `ContactSheet` deve ser elevado para o nível do `OmnichannelInboxPage`. Essa refatoração é necessária — ver sub-item abaixo.

#### 8a. Elevar ContactSheet para o nível da página

Atualmente o `ContactSheet` é instanciado dentro de `CenterColumn` com estado local `contactSheetOpen`. Precisamos de um segundo ponto de entrada (aba Contatos).

**Decisão**: Criar um segundo `ContactSheet` no `OmnichannelInboxPage` dedicado à aba de contatos. O da `CenterColumn` permanece para uso ao clicar no nome na conversa. Custo: dois instâncias do componente, mas cada uma tem estado independente — sem conflito.

Em `OmnichannelInboxPage`:
```tsx
// Estado para sheet da aba Contatos
const [contactsTabSheetContactId, setContactsTabSheetContactId] = useState<string | null>(null);
const [contactsTabSheetOpen, setContactsTabSheetOpen] = useState(false);
```

E ao final do JSX, antes do fechamento do `<div>` principal:
```tsx
<ContactSheet
  contactId={contactsTabSheetContactId}
  channelType={null}
  clientId={auth?.id ?? null}
  organizationId={auth?.organization_id ?? null}
  authUserId={auth?.user?.id ?? null}
  open={contactsTabSheetOpen}
  onOpenChange={setContactsTabSheetOpen}
/>
```

#### 8b. Componente ContactListItem

```tsx
interface ContactListItemProps {
  contact: {
    id: string;
    display_name: string | null;
    phone: string | null;
    profile_pic_url: string | null;
    metadata: Record<string, unknown> | null;
    primary_channel?: string | null;
  };
  onClick: () => void;
}

function ContactListItem({ contact, onClick }: ContactListItemProps) {
  const initials = contact.display_name
    ? contact.display_name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase()
    : "?";
  return (
    <button
      className="w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-secondary/30"
      onClick={onClick}
    >
      <div className="h-8 w-8 shrink-0 rounded-full bg-primary/20 flex items-center justify-center text-xs font-semibold text-primary">
        {contact.profile_pic_url ? (
          <img src={contact.profile_pic_url} alt="" className="h-8 w-8 rounded-full object-cover" />
        ) : initials}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-foreground truncate">
          {contact.display_name ?? "Sem nome"}
        </p>
        {contact.phone && (
          <p className="text-[11px] text-muted-foreground truncate">{contact.phone}</p>
        )}
      </div>
    </button>
  );
}
```

#### 8c. Lógica da aba Contatos em LeftColumn

Adicionar estados dentro de `LeftColumn`:
```tsx
const [contacts, setContacts] = useState<ContactRow[]>([]);
const [contactsLoading, setContactsLoading] = useState(false);
const [contactSearch, setContactSearch] = useState("");
```

Onde `ContactRow` é:
```tsx
interface ContactRow {
  id: string;
  display_name: string | null;
  phone: string | null;
  profile_pic_url: string | null;
  metadata: Record<string, unknown> | null;
}
```

Carregar contatos quando a aba mudar para "contacts":
```tsx
useEffect(() => {
  if (leftTab !== "contacts" || !clientId) return;
  setContactsLoading(true);
  const timer = setTimeout(async () => {
    let query = supabase
      .from("client_channel_contacts")
      .select("id, display_name, phone, profile_pic_url, metadata")
      .eq("client_id", clientId)
      .order("display_name", { ascending: true })
      .limit(30);
    if (contactSearch) {
      query = query.or(`display_name.ilike.%${contactSearch}%,phone.ilike.%${contactSearch}%`);
    }
    const { data } = await query;
    setContacts((data ?? []) as ContactRow[]);
    setContactsLoading(false);
  }, contactSearch ? 300 : 0);
  return () => clearTimeout(timer);
}, [leftTab, clientId, contactSearch]);
```

**Armadilha**: `supabase` não está importado dentro de `LeftColumn` — o componente `LeftColumn` não usa Supabase diretamente hoje. Opções:
- a) Passar `contacts`, `contactsLoading`, `contactSearch`, `setContactSearch` como props de `OmnichannelInboxPage` (mais limpo, separa lógica de dados da UI)
- b) Importar `supabase` em `LeftColumn` diretamente (mais simples, componente na mesma página)

**Decisão**: Opção (b) — `supabase` já está importado no topo do arquivo `OmnichannelInboxPage.tsx`. `LeftColumn` vive no mesmo arquivo e pode usar `supabase` diretamente. Adicionar os estados locais ao `LeftColumn`.

#### 8d. JSX da aba no header de LeftColumn

Substituir o início do header em `LeftColumn` para incluir os tabs:

```tsx
{/* Tab toggle — Conversas | Contatos */}
<div className="flex gap-1 mt-1">
  <button
    onClick={() => onTabChange("conversations")}
    className={cn(
      "flex-1 text-[11px] font-medium px-2 py-1 rounded-md transition-colors",
      leftTab === "conversations"
        ? "bg-primary/20 text-primary"
        : "text-muted-foreground hover:bg-secondary/40"
    )}
  >
    Conversas
  </button>
  <button
    onClick={() => onTabChange("contacts")}
    className={cn(
      "flex-1 text-[11px] font-medium px-2 py-1 rounded-md transition-colors",
      leftTab === "contacts"
        ? "bg-primary/20 text-primary"
        : "text-muted-foreground hover:bg-secondary/40"
    )}
  >
    Contatos
  </button>
</div>
```

O conteúdo abaixo do header (`{/* Lista */}`) fica condicional:
- Se `leftTab === "conversations"`: renderiza a lista de `ConversationItem` atual
- Se `leftTab === "contacts"`: renderiza campo de busca + lista de `ContactListItem`

**Verify**: `npx tsc --noEmit`. Build sem erros. Clicar na aba "Contatos" deve mostrar a lista de contatos cadastrados.

---

## Ordem de implementação e dependências

```
Item 1 (badge open)          → independente
Item 2 (ConversationItem)    → independente
Item 3 (confirmar Realtime)  → leitura apenas, sem código
Item 4 (loadContact)         → independente
Item 5 (handleSave etc)      → depois do Item 4
Item 6 (habilitar merge/link)→ depois do Item 4
Item 7 (converter para CRM)  → depois do Item 5
Item 8 (aba Contatos)        → independente, mas precisa de ContactSheet elevado (8a)
```

Sequência recomendada: **1 → 2 → 4 → 5 → 6 → 7 → 8a → 8b,c,d**

---

## Possíveis armadilhas — resumo

| # | Armadilha | Mitigação |
|---|-----------|-----------|
| 2 | Button variant="default" pode ter tamanho mínimo que conflita com h-6 | Testar; fallback para variant="outline" com cor primária |
| 4 | `loadContact` sem `organizationId` no select: RLS do `client_channel_contacts` usa `organization_id` via `get_user_organization_id()` | A policy usa `organization_id = get_user_organization_id()` — o usuário autenticado já tem o org_id correto. O filtro `.eq("client_id", clientId)` é suficiente |
| 5c | `client_channel_contacts.client_id NOT NULL FK` impede desvincular | Remover botão "Desvincular" da UI (não faz sentido para este schema) |
| 5e | RPC `merge_omni_contacts` não opera em `client_channel_contacts` | Substituir por toast "Em breve" no `handleMergeConfirm` |
| 7 | Tabela `leads` está no Banco B (supabase do cliente) | Toast "Em breve" — infra não disponível no Banco A |
| 8 | `supabase` não estava importado em `LeftColumn` (mas está no arquivo) | Usar diretamente, já importado no topo do arquivo |
| 8 | ContactSheet aberto via aba Contatos não tem `channelType` | Passar `null` — o sheet lida com `null` mostrando avatar genérico |

---

## O que NÃO muda

- `useOmnichannelInbox.ts`: Realtime já implementado corretamente. **Zero alterações.**
- Nenhum arquivo em `migrations/` ou `supabase/functions/`.
- Lógica de envio de mensagem, resolução, transferência, toggle de bot — sem alterações.
- `AgentStatusToggle`, `MessageBubble`, `DeliveryIcon`, `RightColumn` — sem alterações.
