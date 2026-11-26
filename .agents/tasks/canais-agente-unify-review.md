# Chatbot Canais + Meu Agente Page Unification

This change merges the per-channel agent configuration from `ChatbotAgentePage` into `ChatbotCanaisPage`: each of the three channel cards (WhatsApp, Instagram, Facebook) now contains an expandable "Configurar agente" section. `ChatbotAgentePage` is reduced to a notice card with a redirect button, keeping the route and sidebar entry intact. The approach stores the 17 editable content fields separately from the activation toggles (`is_enabled`, `custom_flow_enabled`), which remain controlled by the existing quick toggles. `saveFlowConfig` was rewritten to send the full 22-param row so toggling flow no longer wipes saved agent config.

Watch for: (1) **confirmed** — `saveChannelConfig` (Bot IA / Atendimento humano quick toggles) writes to `agent_configs` via the 6-param overload, while the runtime gates on `agent_channel_configs.is_enabled` written only by the agent-config and flow-config saves. Toggling Bot IA alone will not update `is_enabled` and may leave the bot in an unexpected state if the agent config row hasn't been saved yet. (2) **confirmed** — the sidebar footer still contains a global `BotToggle` that writes `client_ai_settings.bot_active`; this pre-existing mechanism was not removed by this PR.

**Verdict**: APPROVED

---

## High-level view

The `CHANNEL_TYPE_MAP` correctly maps `whatsapp`→`"whatsapp"`, `instagram`→`"instagram_dm"`, `facebook`→`"facebook_dm"`, matching the `get_agent_channel_configs` JSONB keys and the `channel_type` column in `agent_channel_configs`. The load effect correctly merges remote data over `makeAgentDefault()` with null-coercion for all string fields and `handoff_keywords`.

The two overloads of `upsert_agent_channel_config` (6-param for `agent_configs`, 22-param for `agent_channel_configs`) coexist in the DB as separate PostgreSQL function signatures. `saveChannelConfig` explicitly passes `p_handles_whatsapp`, `p_handles_instagram`, `p_handles_facebook`, `p_auto_assign` — matching the 6-param signature — so there is no ambiguity; Supabase's PostgREST dispatch will route to the correct overload.

Both `saveAgentConfig` and `saveFlowConfig` share `buildAgentPayload`, which assembles all 22 params including the full content fields. `saveFlowConfig` reads `config.botX` from the closure — `config` is in the `useCallback` dependency array, so the closure is always current at call time. The optimistic `setConfig` happens before `isBotEnabled` is read, but since `setConfig` is async (React batched update), `config.botX` retains its pre-toggle value here, which is the correct pre-existing channel activation state. This is not a bug.

The `AgentConfigSection` component renders all required sections: Identidade (agent_name, agent_role, agent_description), Personalidade (tone, formality Slider, response_length, use_emojis), Objetivo, Instruções, Comportamentos (4 BehaviorRow switches including handoff), Handoff (conditional on `behavior_handoff`), and Fora do horário. It is collapsed by default (`agentExpanded` initialized to all-false). Loading state shows a Loader2 spinner. The Save button shows a Loader2 during save and calls `toast.success` / `toast.error`.

The global "Agente ativo" toggle card and all old logic in `ChatbotAgentePage` have been removed. The named export, route (`chatbot/agente`), and sidebar entry ("Meu Agente") are preserved. The sidebar still shows "Meu Agente" and correctly routes to the notice page.

---

<details>
<summary>Issues (2)</summary>

1. **Bot IA toggle does not update `is_enabled`** — `saveChannelConfig` writes to `agent_configs.handles_*` (6-param overload), not `agent_channel_configs.is_enabled`. The bot runtime gates on `is_enabled`. If a channel has never had its agent config saved, toggling Bot IA on will not create an `agent_channel_configs` row, so the bot will not respond despite the toggle appearing on. Users need to also save agent config (or toggle Flow) to provision the row. Consider calling `saveAgentConfig` as a side-effect when Bot IA is toggled on for a channel that has no row yet, or document the dependency clearly in the UI.

2. **Global `BotToggle` in sidebar footer still present** — `PublicDashboardSidebar` retains a `BotToggle` component that writes `client_ai_settings.bot_active`. This toggle controls a different field than `agent_channel_configs.is_enabled`. Its behavior post-unification is ambiguous to users who now expect per-channel control. This is pre-existing and was not introduced by this PR, but the user-visible conflict between "Bot Online/Offline" in the footer and per-channel activation in Canais should be addressed or the footer toggle should be removed.

</details>

<details>
<summary>Details</summary>

### Bot IA toggle vs runtime gating on `is_enabled`

`saveChannelConfig` calls `upsert_agent_channel_config` with `p_handles_whatsapp`, `p_handles_instagram`, `p_handles_facebook`, `p_auto_assign` — the 6-param overload that writes to `agent_configs` (a separate table). This write does not touch `agent_channel_configs.is_enabled`. The bot-router runtime reads `get_bot_channel_context`, which returns `channel_config_not_found` and fails to route when no `agent_channel_configs` row exists for the channel.

The practical consequence: a fresh client who activates "Bot IA" for a channel via the quick toggle, but has never pressed "Salvar configurações do agente" and has never toggled Flow, will see the toggle appear on while the bot remains unresponsive. The fix path is in `saveAgentConfig` / `saveFlowConfig` — both already create the row — so the state converges after one of those is used. The UI gives no indication of this dependency. **Confirmed** by tracing `saveChannelConfig` → 6-param RPC → `agent_configs` and `get_bot_channel_context` gating on `agent_channel_configs.is_enabled`.

### per-channel save isolation

Each channel's `AgentConfigSection` has its own `onSave` callback that calls `saveAgentConfig(uiKey)`, which uses `agentConfigs[channel]` from the shared `agentConfigs` state and `config.botX` / `config.flowX` from the shared `config` state. Changes to WhatsApp fields before saving do not affect the Instagram or Facebook state objects, since `onChange` is scoped: `patch => setAgentConfigs(p => ({ ...p, whatsapp: { ...p.whatsapp, ...patch } }))`. Saving one channel constructs its payload exclusively from `agentConfigs['whatsapp']` etc. — no cross-channel mutation. **Confirmed**.

### `outside_hours_message` conditional rendering

The textarea is rendered when `!cfg.respond_outside_hours`. When the switch is OFF (not responding outside hours), the user is prompted to set a message — which is the correct semantic: "if you don't want the bot to respond, configure what message gets sent." This mirrors the original `ChatbotAgentePage` behavior. **Confirmed** by reading lines 509-523.

### TypeScript and build evidence

The plan records `tsc --noEmit` producing only the pre-existing `ClauseEditor.tsx(91,1): TS1137` error, and `vite build` completing with exit 0. The diff adds no untyped constructs: `AgentChannelConfig` is fully typed, `buildAgentPayload` is correctly parameterized, and `KeyboardEvent<HTMLInputElement>` is imported from React (not DOM). **Confirmed** by reading the import line and type annotations.

</details>

---

<details>
<summary>File map</summary>

| File | Change |
|---|---|
| `src/pages/public-dashboard/ChatbotCanaisPage.tsx` | +~700 lines: added `AgentChannelConfig`, `CHANNEL_TYPE_MAP`, `makeAgentDefault`, `AgentSectionCard`, `AgentBehaviorRow`, `AgentConfigSection`, `agentConfigs/agentLoading/agentSaving/agentExpanded` state, `buildAgentPayload`, `saveAgentConfig`, rewritten `saveFlowConfig`, and `<AgentConfigSection>` rendered in each connected channel card |
| `src/pages/public-dashboard/ChatbotAgentePage.tsx` | -980 lines: stripped all old logic, now 50-line notice page with navigate button |
| `.agents/tasks/canais-agente-unify-plan.md` | Added verification note section |

Full diff: `git show e525332 -- src/pages/public-dashboard/ChatbotCanaisPage.tsx src/pages/public-dashboard/ChatbotAgentePage.tsx`

</details>
