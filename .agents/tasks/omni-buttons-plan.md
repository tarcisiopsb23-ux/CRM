# Implementation Plan — Refatorar botões de ação da conversa (Omnichannel Inbox)

> Workspace: `c:\automacoes\C8 Control`
> Arquivo central: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
> Constraint: NÃO tocar `migrations/bank_b_full_schema.sql` nem `supabase/functions/provision-client-db/index.ts` (regra bank-b-schema-sync). Este plano não altera migrations nem Edge Functions — toda a mudança é no frontend.

---

## Achados de investigação (fundamento do plano)

Lidos antes de planejar: `OmnichannelInboxPage.tsx` (inteiro), `hooks/useOmnichannelInbox.ts`, `hooks/useClientAuth.ts`, `contexts/ClientAuthContext.tsx`, `hooks/useDynamicAuth.ts`, e as RPCs `assign_client_conversation` (migration 107), `resolve_conversation` (migration 146) e `ensure_client_agent` (migration 135).

1. **Estrutura do arquivo.** `OmnichannelInboxPage.tsx` contém, num único arquivo: `ConversationItem` (coluna esquerda), `CenterColumn` (topbar + thread + input), `RightColumn` (painel de info) e o componente-página `OmnichannelInboxPage`. Mudanças de props entre esses componentes precisam ser coordenadas para o arquivo continuar compilando.

2. **Tipo `Conversation`** (em `useOmnichannelInbox.ts`): possui `bot_active: boolean`, `status: string`, `assigned_agent_id: string | null`. É a fonte de verdade para a visibilidade dos botões.

3. **`myAgentId` vem de `ensure_client_agent` e está QUEBRADO.** A migration mais recente (135) faz `ensure_client_agent` retornar **JSONB** `{"agent_id": ..., "crm_user_id": ...}`. A página faz `setMyAgentId(data)` direto, então `myAgentId` pode ser um **objeto**, não um UUID. Isso quebraria a comparação `assigned_agent_id === myAgentId` e o `assignConversation(convId, myAgentId)`. **Precisa ser corrigido** para a nova lógica de visibilidade funcionar.

4. **`auth.user.role` é populado no login.** `DynamicUser` (em `useDynamicAuth.ts`) tem `role: "owner" | "admin" | "manager" | "member" | "viewer"`. Várias páginas do C8 Control já usam `auth?.user?.role ?? "viewer"` (ex.: `AgendaConfigPage.tsx`, `CrmPipelinePage.tsx`, `CrmProdutosPage.tsx`). O login (`PublicDashboardLoginPage.tsx`) seta `role: bankAUser.role ?? "member"`. Então a role está disponível como `auth.user.role`.

5. **Mapeamento "supervisor/admin".** O enum de roles NÃO tem "supervisor" literal; os valores são owner/admin/manager/member/viewer. O tier de gestão/supervisão usado em todo o codebase é `["owner", "admin", "manager"]` (ex.: `canManageFolders`, `PIN_ROLES`, `canEdit` de várias páginas). Decisão: **`canSupervise = ["owner","admin","manager"].includes(userRole)`**. Isso cobre "supervisor" (→ manager, o tier de supervisão) e "admin" (→ admin/owner). Se depois quiser restringir a só admin/owner, é uma constante de uma linha.

6. **`assign_client_conversation`** (migration 107): seta `assigned_agent_id = p_agent_id::TEXT`, `status = 'human_active'`, `bot_active = false`. Ou seja, **Assumir já desliga o bot e ativa o atendimento humano**. O hook `assignConversation(convId, agentId)` já chama essa RPC. Reaproveitar.

7. **`resolve_conversation`** (migration 146): seta `status = 'resolved'`, `bot_active = true`, `resolved_at = now()` — **JÁ reativa o bot**. Mas **NÃO limpa `assigned_agent_id`**. O hook `resolveConversation(convId)` já chama essa RPC.

8. **`toggleBotForConversation`** faz update direto em `client_channel_conversations` (`.update({ bot_active }).eq('id').eq('client_id')`) — evidência de que **RLS permite update direto, escopado por `client_id`, nessa tabela**. Logo, limpar `assigned_agent_id` por update direto também é permitido.

9. **Caixa de digitação** (`inputDisabled`/`botControllingConversation`) já implementa corretamente a regra do item 8 do usuário: desabilitada só quando `bot_active && status ∉ {waiting_human,human_active} && assigned_agent_id == null`. **Não precisa mudar a lógica** — só o texto do placeholder (que hoje diz "desative o bot para digitar", e o toggle manual vai sumir).

10. **Sem testes existentes** para a página ou o hook. Vitest está configurado (`npm test` = `vitest run`). Build = `vite build` (não faz typecheck). Typecheck = `npx tsc --noEmit -p tsconfig.app.json`. Lint = `npm run lint`.

---

## Decisão: Resolver vs Finalizar

**Recomendação: REMOVER "Resolver" e substituir por "Finalizar".**

Raciocínio:
- `onResolve` hoje chama `resolveConversation` → RPC `resolve_conversation`, que **já** seta `status=resolved` e **já** reativa o bot (`bot_active=true`). Ou seja, "Resolver" já faz 90% do que "Finalizar" precisa.
- O único pedaço que falta para o spec de "Finalizar" é **limpar `assigned_agent_id`** (devolver a conversa ao pool do bot, tirando de "Minhas Conversas").
- Manter "Resolver" + "Finalizar" seria redundante (fazem quase a mesma coisa). "Finalizar" é a ação completa (resolver + reativar bot + liberar o atendente). Não há motivo para dois botões.

Portanto: o botão "Finalizar" = `resolveConversation(convId)` (RPC existente) **+** update direto `assigned_agent_id = null`. Sem mudar RPC nem migration (mantém o constraint bank-b-schema-sync). O gancho `handleResolve` vira `handleFinalize`; `onResolve` deixa de existir como prop.

> Observação de robustez: como são dois updates não-atômicos, se o segundo falhar a conversa fica `resolved`/`bot_active=true` mas ainda atribuída. O impacto é benigno: ela sai de "Minhas Conversas" (que exige `status=human_active`) e o botão "Finalizar" some porque a visibilidade exclui `status in {resolved,closed}` (ver predicados). Fallback, se necessário: alterar a RPC `resolve_conversation` (Banco A, fora da regra bank-b) para limpar `assigned_agent_id` — mas **não** é necessário neste plano.

---

## Predicados de visibilidade (a implementar)

```
canAssume(conv, myAgentId)        = myAgentId && !assigned_agent_id && (bot_active || status == "waiting_human")
isAssignedToMe(conv, myAgentId)   = myAgentId && assigned_agent_id && assigned_agent_id === myAgentId
canFinalize(conv, myAgentId)      = isAssignedToMe(conv, myAgentId) && status ∉ {resolved, closed}
canTransfer(conv, myAgentId, sup)= isAssignedToMe(conv, myAgentId) || canSupervise
```

---

## Passos de implementação (em ordem de dependência)

- [ ] 1. Criar predicados puros + testes de unidade.
      Criar `src/pages/public-dashboard/omniConversationActions.ts` com as 4 funções puras (`canAssumeConversation`, `isAssignedToMe`, `canFinalizeConversation`, `canTransferConversation`) tipadas com `Conversation` (import type de `@/hooks/useOmnichannelInbox`). Criar `src/pages/public-dashboard/omniConversationActions.test.ts` (vitest) cobrindo: Assumir (unassigned+bot_active→true, unassigned+waiting_human→true, unassigned+human_active/bot_off→false, assigned→false, sem myAgentId→false); isAssignedToMe (me→true, outro→false, sem agente→false, sem myAgentId→false); canFinalize (me+human_active→true, me+resolved→false, me+closed→false, outro→false); canTransfer (me→true sem ser supervisor, não-me+supervisor→true, não-me+não-supervisor→false, me+outro_com_supervisor→true).
      Files: `src/pages/public-dashboard/omniConversationActions.ts`, `src/pages/public-dashboard/omniConversationActions.test.ts`
      Verify: `npx vitest run omniConversationActions` (no dir `c:\automacoes\C8 Control`) — todos os casos passam.

- [ ] 2. Corrigir a extração de `myAgentId` na página.
      No `useEffect` que chama `ensure_client_agent` em `OmnichannelInboxPage`, trocar `setMyAgentId(data)` por extração defensiva que aceita tanto retorno scalar (migrations antigas) quanto JSONB (migration 135): `const aid = data && typeof data === "object" ? data.agent_id : data; setMyAgentId(aid ?? null);`. Motivo: sem isso, `assigned_agent_id === myAgentId` e o `assignConversation` quebram (myAgentId seria objeto).
      Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
      Verify: `npx tsc --noEmit -p tsconfig.app.json` — sem erros de tipo.

- [ ] 3. Refatorar o componente-página (`OmnichannelInboxPage`): handlers, role e props.
      - Adicionar `const userRole = auth?.user?.role ?? "viewer";` e `const canSupervise = ["owner","admin","manager"].includes(userRole);`.
      - Adicionar `handleFinalize` (useCallback): se `!activeConversationId || !auth?.id` retorna; `await resolveConversation(activeConversationId);` (RPC resolve→resolved+bot_active); depois `await supabase.from("client_channel_conversations").update({ assigned_agent_id: null }).eq("id", activeConversationId).eq("client_id", auth.id);` (ignorar erro com warn); `toast.success("Atendimento finalizado — bot reativado")`.
      - Passar ao `CenterColumn`: `onAssume={handleAssume}` (já existe), `onFinalize={handleFinalize}` (novo), `userRole={userRole}` (novo); **remover** `onResolve={handleResolve}` e `onToggleBot={handleToggleBot}`.
      - Remover `handleResolve` e `handleToggleBot`; remover `resolveConversation`? NÃO — `resolveConversation` ainda é usado por `handleFinalize`. Remover `toggleBotForConversation` do destructure do hook (não usado) e remover `handleToggleBot`. Deixar `toggleBotForConversation` no hook (API válida).
      - Ao `RightColumn` passar: remover `onToggleBot` (não há mais toggle manual); a coluna passa a mostrar status read-only (passo 5).
      Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
      Verify: `npx tsc --noEmit -p tsconfig.app.json` — sem erros (props ainda não batem até o passo 4/5; FAZER 3, 4 e 5 juntos ou em sequência sem build intermediário). Recomendado fazer passos 3→4→5 numa sequência contínua e rodar o typecheck ao final do passo 5.

- [ ] 4. Refatorar o topbar do `CenterColumn`: botões Assumir / Finalizar / Transferir.
      - `CenterColumnProps`: remover `onResolve` e `onToggleBot`; adicionar `onAssume?: (convId: string) => void;`, `onFinalize: () => void;`, `userRole?: string | null;`. Manter `onTransfer`, `myAgentId`, `clientId`, etc.
      - No header, **remover o bloco do toggle Bot** (`<span>Bot/Humano</span>` + `<Switch checked={conv.bot_active} onCheckedChange={...}/>`) e o botão "Resolver".
      - Importar os predicados de `./omniConversationActions` e computar: `const canSupervise = ["owner","admin","manager"].includes(userRole ?? "viewer");` e `const showAssume = canAssumeConversation(conv, myAgentId); const showFinalize = canFinalizeConversation(conv, myAgentId); const showTransfer = canTransferConversation(conv, myAgentId, canSupervise);`.
      - Renderizar (nesta ordem) quando aplicável:
        - "Assumir": visível se `showAssume`. `onClick={() => onAssume?.(conv.id)}`. Variant `default`.
        - "Finalizar": visível se `showFinalize`. `onClick={() => onFinalize()}`. Variant `outline`. (Substitui "Resolver".)
        - "Transferir": visível se `showTransfer`. `onClick={handleOpenTransfer}`, `disabled={!clientId}`. Mantém o modal de transferência existente (NÃO mexer no `Dialog` de transferência nem em `handleOpenTransfer`/`handleConfirmTransfer`).
      - Atualizar o placeholder do textarea: trocar `"Bot ativo — desative o bot para digitar"` por algo como `"Bot ativo — clique em Assumir para atender"` (o toggle manual não existe mais). A lógica `botControllingConversation`/`inputDisabled` **permanece igual**.
      - Nota: depois de Assumir, o Realtime atualiza `activeConversation` (`assigned_agent_id` set, `bot_active=false`, `status=human_active`) → "Assumir" some e "Finalizar"/"Transferir" aparecem. Depois de Finalizar (`status=resolved`, `bot_active=true`, `assigned_agent_id=null`) → "Finalizar"/"Assumir" conforme predicados.
      Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
      Verify: `npx tsc --noEmit -p tsconfig.app.json` e `npm run build` — sem erros; `npx vitest run omniConversationActions` ainda passa.

- [ ] 5. Ajustar o `RightColumn` (painel de info): sem toggle manual de bot.
      - `RightColumnProps`: remover `onToggleBot`.
      - Na seção "Conversa > Bot", trocar o `<Switch>` por um indicador **read-only** (ex.: `<Badge>` ou texto `Bot Ativo`/`Bot Inativo` baseado em `conv.bot_active`). Motivo: o modelo novo controla o bot implicitamente (Assumir desliga, Finalizar religa); deixar um toggle manual no painel seria incoerente. Manter a linha de info (status do bot), só sem controle.
      - Remover import de `Switch` se não usado em mais nenhum lugar do arquivo (verificar — `Switch` também era usado no topbar removido no passo 4; se nenhum `<Switch>` restar, remover da importação para evitar lint de unused).
      Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
      Verify: `npx tsc --noEmit -p tsconfig.app.json`, `npm run build`, `npm run lint` — tudo limpo.

- [ ] 6. (Consistência, opcional) Alinhar a condição do botão "Assumir" na `ConversationItem` (coluna esquerda).
      Hoje: `onAssume && myAgentId && !conv.assigned_agent_id`. Trocar para usar o predicado: `{showAssume && <Button ...>Assumir</Button>}` onde `showAssume = canAssumeConversation(conv, myAgentId)`. Mantém comportamento coerente entre a lista e o topbar. Pequeno e sem risco.
      Files: `src/pages/public-dashboard/OmnichannelInboxPage.tsx`
      Verify: `npx tsc --noEmit -p tsconfig.app.json` — sem erros.

- [ ] 7. Verificação final integrada.
      Rodar, no diretório `c:\automacoes\C8 Control`:
      - `npx vitest run` — todos os testes passam (incl. o novo `omniConversationActions`).
      - `npx tsc --noEmit -p tsconfig.app.json` — sem erros de tipo.
      - `npm run build` — build do Vite conclui sem erro.
      - `npm run lint` — sem erros de lint (atenção a unused: `Switch`, `handleToggleBot`, `onToggleBot`, `toggleBotForConversation`).
      - Smoke test manual no browser (item abaixo) cobrindo os estados.

### Smoke test manual (browser)
- Conversa **sem agente + bot ativo** → aparece só **Assumir**; caixa desabilitada (placeholder "Bot ativo — clique em Assumir").
- Clicar **Assumir** → bot some, **Finalizar** e **Transferir** aparecem, caixa habilitada, badge vira "Humano".
- Clicar **Finalizar** → conversa fica resolvida, bot reativado, `assigned_agent_id` limpo; "Finalizar"/"Assumir" some conforme estado; conversa sai de "Minhas Conversas".
- Como **manager/admin/owner**, abrir conversa atribuída a **outro** atendente → **Transferir** visível (mesmo sem ser o responsável). Como **member/viewer** na mesma situação → **Transferir** não visível.
- Painel direito (info) mostra "Bot Ativo/Inativo" sem toggle.
