# Verificação — Refatorar botões de ação da conversa (Omnichannel Inbox)

## Baseline
- Commit SHA de referência (antes das alterações): `77646697cc20cc23d7bbc1be0dd4f7244f5deb8e`

## Arquivos alterados
1. `src/pages/public-dashboard/omniConversationActions.ts` (novo) — predicados puros de visibilidade.
2. `src/pages/public-dashboard/omniConversationActions.test.ts` (novo) — testes de unidade (vitest).
3. `src/pages/public-dashboard/OmnichannelInboxPage.tsx` (modificado) — refator do topbar/painel + handlers.

## Verificação de tipos (tsc)
- Comando executado: `npx tsc --noEmit -p tsconfig.app.json`
- Resultado final: **PASS** — o único erro restante é o **pré-existente** em
  `src/components/contracts/settings/ClauseEditor.tsx:91` (TS1137), sem relação
  com esta tarefa. Nenhum erro em `OmnichannelInboxPage.tsx`.

## Testes de unidade
- Comando: `npx vitest run omniConversationActions`
- Resultado: 23/23 testes passam.

## Resumo de cada alteração
- **`omniConversationActions.ts`**: funções puras `canAssumeConversation`,
  `isAssignedToMe`, `canFinalizeConversation`, `canTransferConversation` e
  `canSupervise` (roles owner/admin/manager = supervisor), tipadas com `Conversation`.
- **`omniConversationActions.test.ts`**: cobre Assumir (unassigned+bot/waiting → true,
  assigned/human_active+bot off/sem myAgentId → false), isAssignedToMe, canFinalize
  (me+ativo → true, me+resolved/closed → false, outro → false), canTransfer
  (me → true, outro+supervisor → true, outro+sem supervisor → false).
- **`OmnichannelInboxPage.tsx`**:
  - Removido o toggle manual de Bot (Switch) do topbar e do painel direito.
  - Removido o botão "Resolver"; adicionado "Finalizar" (resolve a conversa via RPC
    `resolve_conversation`, que reativa o bot, e limpa `assigned_agent_id` por update
    direto para devolver a conversa ao pool do bot).
  - Topbar agora mostra Assumir / Finalizar / Transferir conforme os predicados
    (Assumir some e Finalizar/Transferir aparecem após assumir, via Realtime).
  - `myAgentId` extraído defensivamente (scalar ou JSONB `{ agent_id }` da migration 135).
  - Adicionado `userRole` (`auth.user.role`) e `canSupervise` para liberar Transferir
    para supervisores/admins em conversas atribuídas a outros atendentes.
  - Painel direito (RightColumn) mostra "Bot Ativo/Inativo" como Badge read-only.
  - Placeholder do input trocado de "desative o bot para digitar" para
    "clique em Assumir para atender" (a lógica `botControllingConversation`/`inputDisabled`
    permanece igual).
  - Visibilidade do botão "Assumir" na lista (ConversationItem) alinhada ao predicado.
  - Removidos imports/handlers não usados (`Switch`, `onResolve`, `onToggleBot`,
    `handleToggleBot`, `toggleBotForConversation`).

## Observação
O `OmnichannelInboxPage.tsx` também continha alterações concorrentes pré-existentes
na `LeftColumn` (badge de "Não Atribuídas" com `unassignedCount`/`orderedFolders` e
remoção da aba "Contatos"). Conforme decisão do usuário (Opção A), a remoção da view
"Contatos" é intencional; o `}` de fechamento da `LeftColumn` que estava faltando
(erro de sintaxe) foi adicionado, e tudo foi commitado junto.

## Limpeza
- Removido arquivo criado acidentalmente em `c:\automacoes\CRM\src\pages\public-dashboard\OmnichannelInboxPage.tsx`
  (cópia do arquivo do C8 Control gravada no workspace errado por um comando PowerShell
  com path relativo; não existia antes, então a remoção restaurou o estado anterior do CRM).
