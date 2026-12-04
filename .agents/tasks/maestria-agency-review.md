# Maestr.IA — Refatoração para Canal da Agência

Esta refatoração move o módulo Maestr.IA de um escopo centrado em cliente (client_id) para um escopo centrado na própria agência (organization_id). Quatro tabelas novas são criadas (migrations 162–164), dois hooks são introduzidos, e cinco páginas compõem o módulo. O ponto mais importante a verificar é o sequenciamento das migrations 162 e 164, já que 162 cria uma RPC com gap de autorização que só é corrigida por 164.

**Watch for:**
- **confirmed** — `MaestriaLayout` referencia `organizationId` no render guard mas não o usa como prop/context para sub-páginas; cada sub-página chama `useOrganization()` independentemente. Isso é duplicação de chamada mas não um bug.
- **confirmed** — `ChannelTab` em `BotConfigPage` inicializa estado local a partir de `existing` no momento da renderização, não só no `useEffect`. Se `channelConfigs` carregar depois do mount, o estado inicial fica vazio até o efeito disparar. Não causa perda de dado (o efeito corrige), mas há um flash visual potencial.
- **confirmed** — `insertMutation` em `QuickRepliesPage` não tem guard `if (!organizationId) throw` diferente das mutations de update/delete. `organizationId` pode ser null no momento do insert.
- **confirmed** — Migration 162 ainda não tem versão incrementada além de `'162_agency_bot_configs'`; a migration 164 usa `'164_maestria_fixes_v2'`. Sequenciamento é implícito por número; não há foreign key ou dependência explícita que force 162→163→164.

**Verdict**: NEEDS_CHANGES

---

## High-level view

Toda a superfície de dados do módulo opera em `organization_id` derivado de `useOrganization()`, sem nenhuma referência funcional a `client_id` — o único hit do grep é um comentário que documenta a ausência. O layout não tem seletor de cliente e faz role guard por `profile.role`.

`BotConfigPage` tem as 6 tabs exigidas (Geral + 5 canais). O modelo de override é correto: aba Geral faz upsert em `agency_bot_configs`; abas de canal fazem upsert em `agency_channel_configs` com constraint `(organization_id, channel_type)`. `FlowBuilderPage` preserva todos os campos do override existente ao salvar (spread de `existing` antes de sobrescrever só `channel_type` e `instructions`).

A migration 162 é idempotente nas tabelas e políticas RLS. A RPC `get_agency_bot_context` em 162 tem um gap de autorização intencional (aceita `p_organization_id` de qualquer caller autenticado), coberto por um sequencing guard que evita regressão se 164 já foi aplicado. A migration 164 dropa a função paramétrica e recria uma versão sem argumento onde o `organization_id` é resolvido internamente via `get_user_organization_id()`.

O módulo depende de `agency_quick_replies` (migration 163), mas essa migration não está no escopo desta revisão e a tabela não tem tipos Supabase gerados — daí o `as any` no QuickRepliesPage, documentado como tech debt.

---

<details>
<summary>Issues (2)</summary>

1. **insertMutation sem guard de organizationId** — `QuickRepliesPage.insertMutation` não tem `if (!organizationId) throw` antes do insert. As mutations de update/delete têm o guard. Se `organizationId` for null no momento do submit (usuário muito rápido ou contexto não resolvido), o insert vai tentar colocar `null` em `organization_id`, que vai falhar na constraint NOT NULL do banco — mas com uma mensagem de erro genérica em vez de um throw claro no cliente. Adicionar `if (!organizationId) throw new Error('organization_id obrigatório')` no início de `insertMutation.mutationFn` para consistência com o padrão dos outros hooks.

2. **Estado inicial de ChannelTab não aguarda query** — `ChannelTab` inicializa seus `useState` com `existing?.field ?? default` no corpo do componente. Se `channelConfigs` ainda estiver carregando no mount, `existing` é `undefined` e todos os campos ficam com o valor padrão. O `useEffect` corrige quando a query resolve, mas há um frame onde o formulário parece vazio mesmo para um canal já configurado. Mover a inicialização para dentro do `useEffect` ou adicionar um loading guard antes de renderizar o form do canal evita o flash.

</details>

---

<details>
<summary>Details</summary>

### insertMutation sem guard — confirmed

Em `QuickRepliesPage`, as mutations de update e delete têm o padrão:

```ts
const { id, ...fields } = input;
const { error } = await supabase
  .from("agency_quick_replies" as any)
  .update(fields)
  .eq("id", id)
  .eq("organization_id", organizationId!);  // non-null assertion
```

Mas `insertMutation` faz:

```ts
const { error } = await supabase.from("agency_quick_replies" as any).insert({
  organization_id: organizationId,  // sem guard, sem non-null assertion
  ...
});
```

Se `organizationId` for `null`, o insert vai bater na constraint `NOT NULL` do banco com um erro Postgres genérico em vez do throw explícito que os outros hooks lançam. O comportamento end-to-end é protegido pela query desabilitada com `enabled: !!organizationId`, mas a inconsistência do padrão é um risco de manutenção.

### Estado inicial de ChannelTab — confirmed

```tsx
function ChannelTab({ channel }: { channel: ChannelType }) {
  const { channelConfigs, saveChannel } = useMaestriaAgentConfig();
  const existing = channelConfigs.find((c) => c.channel_type === channel);

  const [isEnabled, setIsEnabled] = useState(existing?.is_enabled ?? true);
  // ...
  useEffect(() => {
    if (existing) {
      setIsEnabled(existing.is_enabled ?? true);
      // ...
    }
  }, [existing]);
```

Se `channelConfigs` ainda estiver vazio no primeiro render, `existing` é `undefined` e o estado inicial são os valores padrão. O `useEffect` sincroniza quando a query resolve, mas o componente renderiza o form com campos em branco antes da correção — usuário pode ver e interagir com o formulário vazio em primeira visita ou após invalidação de cache.

</details>

---

<details>
<summary>File map</summary>

| Arquivo | O que mudou |
|---------|-------------|
| `src/pages/maestria/MaestriaLayout.tsx` | Layout do módulo com role guard (owner/admin/manager) e sub-nav de 5 seções; sem client picker |
| `src/pages/maestria/BotConfigPage.tsx` | Config base (aba Geral) + 5 abas de override por canal |
| `src/pages/maestria/KnowledgeBasePage.tsx` | CRUD de FAQs e políticas da agência |
| `src/pages/maestria/FlowBuilderPage.tsx` | Drag-and-drop de steps de fluxo por canal; preserva campos de override existentes ao salvar |
| `src/pages/maestria/QuickRepliesPage.tsx` | CRUD de respostas rápidas com atalho `/` por organization_id |
| `src/pages/maestria/index.ts` | Re-exports das páginas |
| `src/hooks/useMaestriaAgentConfig.ts` | Hook para agency_bot_configs + agency_channel_configs, busca por organization_id |
| `src/hooks/useMaestriaKnowledge.ts` | Hook para agency_knowledge_faqs + agency_knowledge_policies, busca por organization_id |
| `migrations/162_agency_bot_configs.sql` | Cria 4 tabelas de config + RLS + RPC com sequencing guard para 164 |
| `migrations/164_maestria_fixes.sql` | Dropa RPC paramétrica, recria sem argumento (org da sessão); adiciona triggers updated_at em 4 tabelas |

</details>
