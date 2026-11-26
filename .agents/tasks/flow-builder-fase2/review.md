# Chatbot Flow Builder — Fase 2 (Round 2 re-review)

This is a re-review pass against the Round 2 fix commits. Three blocking/advisory findings were raised in the prior pass; this pass verifies all three were addressed and checks for any new issues introduced by the fixes.

The feature delivers migration 158 (4 SECURITY DEFINER RPCs), `useChatbotFlows` hook suite, `ChatbotFluxosPage` listing, `FlowBuilderPage` canvas editor, 8 custom node types, `FlowPropertiesPanel`, `FlowToolbar`, and the lazy route in `App.tsx`. Build is confirmed clean (0 TS errors, 4006 modules, Round 2).

Watch for: **GoToFlowNode canvas preview shows raw UUID** (confirmed — the node chip on the canvas displays the stored UUID after the user picks a flow from the Select, because the node component has no access to the flows list; cosmetic only, not a data integrity issue).

**Verdict**: APPROVED

---

## High-level view

All three blocking/advisory findings from Round 1 are confirmed fixed. `description` is now in the `useEffect` dep array at `[nodes, edges, name, description, initialized, doSave]`. `QuestionNode` now registers `{ id: "default", label: "Resposta" }` making edge serialisation deterministic and symmetric with the `timeout` handle. The `go_to_flow` properties form replaced the free-text UUID input with a `<Select>` populated from `availableFlows` (current flow excluded), showing flow name and an "(ativo)" badge for active flows — no extra RPC call needed since the flows list was already loaded for the activate-conflict check.

The one remaining gap is cosmetic: `GoToFlowNode` on the canvas still previews the raw UUID (`→ <uuid>`) because node components don't receive the flows list. This doesn't affect persistence or runtime behaviour; it's a display-only limitation that can be addressed in a future polish pass.

The RPC layer, hook layer, listing page, editor, and route registration all match the brief requirements. The archive-on-activation logic in `set_flow_status` correctly scopes the `UPDATE` to `scope = v_scope AND (v_scope = 'general' OR channel_type = v_channel)`, handling both general and channel-specific conflict resolution atomically.

<details>
<summary>Issues (1)</summary>

1. **GoToFlowNode canvas shows raw UUID** — The node chip on the canvas previews `data.flow_id` directly (e.g. `→ 3fa85f64-...`) because node components don't receive the flows list. After a user picks a flow from the Select in the properties panel, the canvas still shows the UUID. Non-blocking; fix by passing a `flowNameMap` prop or using a store. Advisory only.

</details>

<details>
<summary>Details</summary>

### Findings from Round 1 — confirmed fixed

All three Round 1 findings are resolved in the current code:

`FlowBuilderPage.tsx` auto-save effect: `}, [nodes, edges, name, description, initialized, doSave])` — `description` is now in the dep array. A standalone description change schedules the 2-second debounce.

`QuestionNode.tsx`: `sourceHandles={[{ id: "default", label: "Resposta" }, { id: "timeout", label: "Timeout" }]}` — the asymmetry is resolved. Both handles have explicit IDs; edges serialise as `sourceHandle: "default"` and `sourceHandle: "timeout"` respectively.

`FlowPropertiesPanel.tsx` `go_to_flow` branch: now renders a `<Select>` from `availableFlows` with a fallback empty-state message when no other flows exist. `FlowBuilderPage` passes `flows.filter((f) => f.id !== flowId)` as `availableFlows`, reusing the already-loaded flows list.

### GoToFlowNode canvas preview

`GoToFlowNode` renders `data.flow_id ? \`→ ${preview(data.flow_id, 22)}\` : "— flow não definido —"`. After the user selects a flow from the properties panel, the canvas chip shows a truncated UUID rather than the flow name. This is purely cosmetic — the stored value is the correct UUID and the bot-router will resolve it correctly. Fixing it would require passing a `Record<string, string>` flow-id-to-name map into node data at drop time or via a React context, which is a reasonable follow-up.

</details>

---

## File map

<details>
<summary>Changed files</summary>

- `migrations/158_chatbot_flows_rpc.sql` — 4 SECURITY DEFINER RPCs: list_chatbot_flows, get_chatbot_flow, upsert_chatbot_flow, set_flow_status; status validation and archive-on-activate logic
- `src/hooks/useChatbotFlows.ts` — useFlowList, useFlowDetail, useUpsertFlow, useSetFlowStatus using `@/lib/supabase`
- `src/pages/public-dashboard/ChatbotFluxosPage.tsx` — flow list page: cards with name/description/scope-canal/status badge/updated_at, Editar→editor, status toggle with archive-warning dialog, NewFlowDialog (scope + conditional canal select), empty state with GitBranch
- `src/pages/public-dashboard/flow-builder/FlowBuilderPage.tsx` — editor wrapper: React Flow state, auto-save (2s debounce, description fixed), activation with conflict check, AlertDialog confirmation
- `src/pages/public-dashboard/flow-builder/FlowCanvas.tsx` — ReactFlow canvas with 8 nodeTypes, NodePalette drag-drop, Background/Controls/MiniMap
- `src/pages/public-dashboard/flow-builder/FlowToolbar.tsx` — editable name, status badge, Salvar, Ativar Flow, Voltar buttons
- `src/pages/public-dashboard/flow-builder/FlowPropertiesPanel.tsx` — dynamic form per node type; go_to_flow now uses Select from availableFlows
- `src/pages/public-dashboard/flow-builder/flowTypes.ts` — shared types, NODE_TYPES, defaultNodeData, CHANNEL_OPTIONS
- `src/pages/public-dashboard/flow-builder/FlowNodeTypes/_shared.tsx` — NodeShell base with colour map and handle rendering
- `src/pages/public-dashboard/flow-builder/FlowNodeTypes/ConditionNode.tsx` — yes/no handles
- `src/pages/public-dashboard/flow-builder/FlowNodeTypes/QuestionNode.tsx` — default + timeout handles (id fixed)
- `src/pages/public-dashboard/flow-builder/FlowNodeTypes/SendButtonsNode.tsx` — per-button btn_0..btn_2 handles
- `src/pages/public-dashboard/flow-builder/FlowNodeTypes/{SendMessageNode,SendDocumentNode,SetVariableNode,GoToFlowNode,TriggerKeywordNode}.tsx` — remaining 5 node types
- `src/App.tsx` — lazy `chatbot/flows/:id` route matching public-dashboard pattern
- `package.json` — `@xyflow/react: "^12.12.0"` added (consistent with project's caret-range convention)

</details>
