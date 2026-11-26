# Implementation Plan — 3 correções no ContactSheet (OmnichannelInboxPage)

Arquivo alvo: `c:/automacoes/C8 Control/src/pages/public-dashboard/OmnichannelInboxPage.tsx`

> Observações de contexto (descobertas na investigação):
> - **Comando de verificação correto**: `npx tsc --noEmit -p tsconfig.app.json`. O comando `npx tsc --noEmit` (sem `-p`) **não verifica nada** — o `tsconfig.json` raiz tem `"files": []` e nenhum `include`, então o tsc sai com código 0 sem checar nenhum arquivo. O type-check real vive em `tsconfig.app.json` (`include: ["src"]`, `noEmit: true`). O `package.json` usa Vite; não há step de build que rode tsc.
> - **Erros pré-existentes (não introduzidos por esta tarefa)** que atualmente impedem a compilação e devem ser corrigidos primeiro (Passo 1), seno a verificação de qualquer passo abaixo fica mascarada:
>   1. `OmnichannelInboxPage.tsx(2083,1): error TS1005: '}' expected` — a função `LeftColumn` está sem a `}` de fechamento do corpo. O `return (...)` dela termina na linha 1343 (`);`) e a linha 1344 já é o comentário `// ─── Coluna central ───` — falta uma `}` entre elas.
>   2. `waitingCount` é usado no `<LeftColumn unassignedCount={waitingCount} ... />` da página principal, mas **não é desconstruído** do retorno de `useOmnichannelInbox()` (somente `unreadCount` é). Hoje esse erro fica escondido pelo erro de sintaxe acima; depois de fechar a chave, ele vira `TS2304`.
> - **Erro pré-existing fora de escopo**: `src/components/contracts/settings/ClauseEditor.tsx(91,1): error TS1137`. Não tocar; a meta de verificação é "nenhum erro em OmnichannelInboxPage.tsx" (o ClauseEditor é independente e pré-existente).
> - `noUnusedLocals: false` e `noUnusedParameters: false` em ambos os tsconfigs, então imports não usados **não** quebram o tsc — mas devem ser removidos mesmo assim por higiene e porque o ESLint pode reclamar.
> - Os números de linha abaixo são aproximados (o arquivo é grande e pode ter sido editado); use os marcos (nome da função / comentário da seção) como referência principal.
> - O `ContactSheet` (linhas ~540–1050) está **antes** da região que continha os erros pré-existentes (LeftColumn ~1232, página principal ~1939), então as referências de linha do ContactSheet permanecem estáveis.

---

## Passo 1 (pré-requisito) — Corrigir os erros pré-existentes que bloqueiam a compilação

O que fazer:
1. **Fechar a função `LeftColumn`**: logo após o `);` que fecha o `return` de `LeftColumn` (linha ~1343) e **antes** do comentário `// ─── Coluna central ───` (linha ~1344), inserir uma linha com `}` para fechar o corpo de `function LeftColumn(...) {` (a chave aberta na assinatura, linha ~1247). Estrutura esperada:
   ```tsx
       </div>
     </div>
   );
   }

   // ─── Coluna central ────────────────────────────────────────────────────────────
   ```
2. **Desconstruir `waitingCount`**: na página principal `OmnichannelInboxPage`, no `const { ... } = useOmnichannelInbox();`, adicionar `waitingCount,` ao lado de `unreadCount,` (o hook já retorna `waitingCount: number`, confirmado em `src/hooks/useOmnichannelInbox.ts`).

Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
Verify: `npx tsc --noEmit -p tsconfig.app.json 2>&1 | Select-String "OmnichannelInboxPage"` → **nenhum erro** neste arquivo (resta apenas o `ClauseEditor.tsx` pré-existente, fora de escopo).

---

## Passo 2 — Correção #1: deduplicar canais e tornar a lista read-only (remover remoção/vínculo de canal)

O que fazer (tudo dentro de `ContactSheet`):
- Em `loadContact`, substituir a linha `setIdentities((ids ?? []) as OmniIdentity[]);` por deduplicação mantendo só uma entrada por `(channel_type + external_user_id)`:
  ```ts
  const unique = (ids ?? []).filter((item, idx, arr) =>
    arr.findIndex(x => x.channel_type === item.channel_type && x.external_user_id === item.external_user_id) === idx
  );
  setIdentities(unique as OmniIdentity[]);
  ```
- Remover a função `handleRemoveIdentity` inteira (seção "Section 2: Remove identity", ~714–722).
- Na seção JSX "Seção 2: Canais conectados" (`{/* ── Seção 2: Canais conectados ─── */}`), remover o `<button>` de remoção (o que chama `handleRemoveIdentity(id.id)` e renderiza `<XIcon ... />`), deixando cada linha do canal apenas com o ícone + texto (read-only).
- Remover imports que ficam sem uso:
  - Da importação do `lucide-react` (linha ~17): remover `Link2` e `Unlink`. **Observação**: o ícone `Link` (puro) **não está importado** neste arquivo (existe `ExternalLink` e `Link2`, mas não `Link`), então nada a remover por esse nome.
  - Remover também `X as XIcon` (linha ~18): após remover o botão de remoção, `XIcon` só era usado naquele botão (confirmado por busca) e fica sem uso.

Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
Verify: `npx tsc --noEmit -p tsconfig.app.json` sem erros neste arquivo; ao abrir o ContactSheet, a lista de canais mostra ícone + identificador sem botão "X".

---

## Passo 3 — Correção #2: remover a Seção 3 (Vínculo a cliente) e todo o estado/lógica associado

O que remover (tudo dentro de `ContactSheet`):
- Estados (bloco "Section 3 — client link", ~572–575): `linkedClientName`/`setLinkedClientName`, `clientSearch`/`setClientSearch`, `clientResults`/`setClientResults`, `linkingClient`/`setLinkingClient`.
- O useEffect "Load linked client name when contact changes" (~681–688) que faz `supabase.from('clients').select('name').eq('id', contact.client_id)...`.
- No useEffect que roda quando `open` muda (~690), remover as linhas `setClientSearch("");` e `setClientResults([]);` (manter o restante do reset, inclusive os de merge e o `loadContact()`).
- O useEffect de busca debounceada de clientes por `clientSearch` (~727–737).
- As funções `handleLinkClient` (~739–759) e `handleUnlinkClient` (~760–771).
- O bloco JSX inteiro da Seção 3 (`{/* ── Seção 3: Vínculo a cliente ──────────────────────────── */}` ~953–990), incluindo o ramo `linkedClientName ? (...) : (...)`.

Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
Verify: `npx tsc --noEmit -p tsconfig.app.json` sem erros neste arquivo; ao abrir o ContactSheet, não existe mais a seção "Vínculo ao cliente" nem busca de cliente.

---

## Passo 4 — Correção #3: botões "Transformar em Lead/Cliente" abrem modal de cadastro em `crm_contacts`

O que fazer (tudo dentro de `ContactSheet`):
- Importar o hook no topo do arquivo (ainda não importado neste arquivo): `import { useDynamicClient } from "@/hooks/useDynamicClient";`. **Importante sobre o hook**: `useDynamicClient()` retorna `SupabaseClient | null` (operando no "Banco A unificado", conforme o próprio comentário do hook — a especificação menciona "Banco B", mas o alvo real é a view compat `crm_contacts` do Banco A, que é gravável via trigger `INSTEAD OF INSERT` e escreve em `client_crm_contacts`, derivando `organization_id` a partir de `client_id`). Por isso só é preciso passar os campos listados abaixo.
- Adicionar dentro de `ContactSheet`: `const dc = useDynamicClient();`
- Adicionar estados:
  ```ts
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertType, setConvertType] = useState<"lead" | "client" | null>(null);
  const [convName, setConvName] = useState("");
  const [convPhone, setConvPhone] = useState("");
  const [convEmail, setConvEmail] = useState("");
  const [convNotes, setConvNotes] = useState("");
  const [converting, setConverting] = useState(false);
  ```
- Adicionar handler de abertura que pré-preenche a partir dos dados carregados do contato (reusa `displayName`/`phone`/`email` que já refletem o contato):
  ```ts
  const openConvert = (type: "lead" | "client") => {
    setConvertType(type);
    setConvName(displayName);
    setConvPhone(phone);
    setConvEmail(email);
    setConvNotes("");
    setConvertModalOpen(true);
  };
  ```
- Adicionar handler de submit (guarda `dc`/`clientId`/`convertType`):
  ```ts
  const handleConvertSubmit = async () => {
    if (!dc || !clientId || !convertType) { toast.error("Não foi possível salvar agora"); return; }
    if (!convName.trim()) { toast.error("Informe o nome"); return; }
    setConverting(true);
    try {
      const { error } = await dc.from("crm_contacts").insert({
        name: convName.trim(),
        phone: convPhone.trim() || null,
        email: convEmail.trim() || null,
        source: "omnichannel",
        notes: convNotes.trim() || null,
        client_id: clientId,
        metadata: { type: convertType },
      });
      if (error) throw error;
      toast.success(convertType === "lead" ? "Lead criado" : "Cliente criado");
      setConvertModalOpen(false);
    } catch (err) {
      toast.error("Erro ao salvar");
      console.error("[ContactSheet] convert:", err);
    } finally {
      setConverting(false);
    }
  };
  ```
- Na Seção 4 ("Converter para CRM"), substituir os `onClick={() => toast.info("Em breve disponível")}`:
  - botão "Transformar em Lead" → `onClick={() => openConvert("lead")}`
  - botão "Transformar em Cliente" → `onClick={() => openConvert("client")}`
- Adicionar o `<Dialog>` do formulário como terceiro filho do fragmento `<>...</>` do `ContactSheet` (junto ao `<Sheet>` e ao `<Dialog>` de merge já existentes). Campos: Nome, Telefone, E-mail (pré-preenchidos via estados `conv*`), Observações (vazio), botões "Cancelar" (fecha) e "Salvar" (chama `handleConvertSubmit`, `disabled={converting}`). Seguir o mesmo padrão de `Dialog`/`DialogContent`/`DialogHeader`/`DialogTitle`/`DialogDescription`/`DialogFooter` já usado no dialog de merge. Diferença lead vs cliente é apenas `metadata.type`.
- Se o `insert` falhar com erro de permissão/coluna/view inexistente, confirmar no banco alvo que a view gravável `crm_contacts` e o trigger `INSTEAD OF INSERT` existem (caso o projeto C8 Control aponte para um banco diferente do CRM).

Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
Verify: `npx tsc --noEmit -p tsconfig.app.json` sem erros neste arquivo; ao abrir o ContactSheet e clicar em "Transformar em Lead", abre o modal pré-preenchido; preencher e salvar → `toast.success` e modal fecha; conferir a linha criada em `crm_contacts` (com `metadata.type = "lead"` e `source = "omnichannel"`).

---

## Passo 5 — Verificação final

O que fazer: rodar o type-check do app e confirmar que o arquivo editado está limpo.
- Comando: `npx tsc --noEmit -p tsconfig.app.json`
- Esperado: **nenhum erro referente a `OmnichannelInboxPage.tsx`**. Pode permanecer apenas o erro pré-existente e fora de escopo em `src/components/contracts/settings/ClauseEditor.tsx(91,1)` (TS1137) — não alterar.
- Conferir que não restaram referências a `handleRemoveIdentity`, `linkedClientName`, `clientSearch`, `clientResults`, `linkingClient`, `handleLinkClient`, `handleUnlinkClient`, `Link2`, `Unlink`, `XIcon`, nem `toast.info("Em breve disponível")` no arquivo.
- Opcional: `npm run dev` e abrir a página de mensagens, abrir o painel de contato e validar as 3 correções visualmente (canais sem X, sem seção de vínculo, modais de lead/cliente funcionando).

Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
Verify: `npx tsc --noEmit -p tsconfig.app.json 2>&1 | Select-String "OmnichannelInboxPage"` → vazio (sem erros neste arquivo).

---

## Resumo dos imports

| Import | Ação | Motivo |
|---|---|---|
| `useDynamicClient` (`@/hooks/useDynamicClient`) | **Adicionar** | inserção em `crm_contacts` |
| `Link2` (lucide-react) | **Remover** | só usado na Seção 3 removida |
| `Unlink` (lucide-react) | **Remover** | só usado na Seção 3 removida |
| `X as XIcon` (lucide-react) | **Remover** | só usado no botão de remover canal (removido) |
| `Link` (lucide-react) | **Nada** | não está importado neste arquivo |
| `Dialog*` (`@/components/ui/dialog`) | **Manter** | já importado; reusar para o novo modal de conversão |
