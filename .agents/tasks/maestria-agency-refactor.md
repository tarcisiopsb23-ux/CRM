# Maestr.IA Agency Refactor — Build & Review Report

## Status: RESOLVED

## Fases executadas

### Fase 4 — Fix & Build (iteração 3)

**Data:** 2026-01-04  
**Resultado do build:** ✅ Zero erros TypeScript (`npx tsc --noEmit --skipLibCheck`)

---

## client_id grep

Resultado da busca por `client_id` nos arquivos do módulo Maestr.IA:

```
src\pages\maestria\QuickRepliesPage.tsx:5:
  * Opera por organization_id — sem client_id.
```

Único hit é um comentário no header do arquivo (documenta a *ausência* de client_id).
**Nenhuma referência funcional a client_id encontrada.** ✅

---

## Findings corrigidos nesta iteração (iteração 3)

### [MEDIUM] update-delete-missing-org-filter
**Arquivos:** `src/hooks/useMaestriaKnowledge.ts`, `src/pages/maestria/QuickRepliesPage.tsx`  
**Fix:** Adicionado `.eq('organization_id', organizationId!)` a todas as mutations de
`update` e `delete` (updateFaq, deleteFaq, updatePolicy, deletePolicy em useMaestriaKnowledge;
updateMutation, deleteMutation em QuickRepliesPage). Também adicionado guard
`if (!organizationId) throw` nas funções de mutação que não tinham verificação.
Defense-in-depth além do RLS.

### [HIGH] rpc-authz-gap-migration-162
**Arquivo:** `migrations/162_agency_bot_configs.sql`  
**Fix:** A função `get_agency_bot_context(UUID)` em migration 162 foi envolvida em um bloco
`DO $$` com guard: só cria a versão (quebrada) com parâmetro se a versão correta sem parâmetro
(de migration 164) ainda não existir. Isso garante idempotência e sequenciamento correto:
se 164 já foi aplicado, 162 não sobrescreve a função correta.

### [LOW] missing-updated-at-triggers-config-tables
**Arquivo:** `migrations/164_maestria_fixes.sql`  
**Fix:** Adicionados triggers `BEFORE UPDATE` para `agency_bot_configs` e
`agency_channel_configs` (as duas tabelas de config principal que faltavam). Migration agora
cobre todas as quatro tabelas: knowledge_faqs, knowledge_policies, bot_configs, channel_configs.  
**Versão:** incrementada para `164_maestria_fixes_v2`.

### [LOW] channel-tab-state-reset-on-switch
**Arquivo:** `src/pages/maestria/BotConfigPage.tsx`  
**Status:** Adicionado `key={ch.value}` no `ChannelTab` dentro do `TabsContent`.
Verificado que Radix UI `TabsContent` já desmonta o conteúdo ao trocar de tab (sem
`forceMount`), portanto o state já resetava corretamente. O `key` adicional é uma
defesa explícita e é no-op em termos de comportamento visível.

---

## Findings anteriores (iteração 2)

### [HIGH] flow-builder-field-drop
**Arquivo:** `src/pages/maestria/FlowBuilderPage.tsx`  
**Fix:** `handleSave` agora faz spread de `existing` e sobrescreve apenas `channel_type` e `instructions`.
Campos como `agent_role`, `agent_description`, `formality`, `use_emojis`, `response_length`, e outros
overrides de canal são preservados ao salvar um flow.  
**Importação removida:** `AgencyChannelConfig` (não mais necessária após o fix).

### [HIGH] get-agency-bot-context-authz
**Arquivo:** `migrations/164_maestria_fixes.sql`  
**Fix:** A função `get_agency_bot_context` foi recriada sem parâmetro. O `organization_id`
é agora resolvido internamente via `get_user_organization_id()`, igual ao que as políticas
RLS já fazem. Qualquer usuário autenticado só pode ver os dados da própria organização.  
A função antiga (`get_agency_bot_context(UUID)`) foi dropada antes de recriar a nova.

### [LOW] missing-updated-at-trigger
**Arquivo:** `migrations/164_maestria_fixes.sql`  
**Fix (inicial):** Triggers adicionados para `agency_knowledge_faqs` e `agency_knowledge_policies`.
(Expandido na iteração 3 para cobrir também bot_configs e channel_configs.)

### [LOW] outlet-context-dead-code
**Arquivo:** `src/pages/maestria/MaestriaLayout.tsx`  
**Fix:** Remoção do type export `MaestriaOutletContext` e do prop `context={...}` no `<Outlet />`.
As sub-páginas já chamavam `useOrganization()` diretamente — comportamento idêntico, sem código morto.  
Confirmado: zero referências a `MaestriaOutletContext` no restante do código-fonte.

### [LOW] quick-replies-any-cast
**Status: Não corrigido — requer regeneração de tipos Supabase**  
O cast `as any` existe porque `agency_quick_replies` não está nos tipos gerados
(`database.types.ts` não existe no projeto; o cliente Supabase é criado sem generics).
A correção definitiva é rodar `supabase gen types typescript` após aplicar a migration 163.
Documentado como tech debt — sem impacto em runtime.

---

## Arquivos modificados nesta iteração (iteração 3)

| Arquivo | Tipo de mudança |
|---------|----------------|
| `src/hooks/useMaestriaKnowledge.ts` | Fix update/delete org filter + guard organizationId |
| `src/pages/maestria/QuickRepliesPage.tsx` | Fix update/delete org filter |
| `src/pages/maestria/BotConfigPage.tsx` | Add key prop to ChannelTab |
| `migrations/162_agency_bot_configs.sql` | Sequencing guard na RPC get_agency_bot_context |
| `migrations/164_maestria_fixes.sql` | Add updated_at triggers para bot_configs + channel_configs; versão v2 |

---

## Output do build

```
npx tsc --noEmit --skipLibCheck
(sem output — zero erros)
Exit Code: 0
```

---

## Notas

- Não foram introduzidos novos erros TypeScript.
- `MaestriaLayout.tsx` não possui client picker (verificado).
- Todas as alterações são behavior-preserving.
- Finding `agency-quick-replies-as-any` permanece como tech debt (requer geração de tipos Supabase).
