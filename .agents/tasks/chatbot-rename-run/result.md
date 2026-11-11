# Result — feat(chatbot): rename Maestr.IA → Chatbot

## Summary

All 9 steps from `chatbot-rename.md` were implemented and verified with zero TypeScript errors.

## Changes

### Step 1 — `src/components/layout/AppSidebar.tsx`
- `Wifi` and `Headphones` already imported.
- Collapsible label updated from `"Maestr.IA"` to `"Chatbot"` with 7 child items (Canais, Atendimento, Config. do Bot, Base de Conhecimento, Flow Builder, Templates WhatsApp, Respostas Rápidas) pointing to `/chatbot/*` URLs.
- All 3 occurrences of `item.label === "Maestr.IA"` updated to `item.label === "Chatbot"`.

### Step 2 — `src/App.tsx`
- Lazy imports for `ChatbotCanaisPage` and `ChatbotAtendimentoPage` added.
- `/maestria/*` redirect routes added as siblings of `/chatbot` inside `<ModuleGuard>`.
- `/chatbot` nested route block created with all 7 sub-routes; index redirects to `/chatbot/canais`.

### Step 3 — `src/pages/maestria/MaestriaLayout.tsx`
- `Wifi` and `Headphones` imported.
- `NAV_ITEMS` updated to 7 items with `/chatbot/*` paths.
- Header title changed to `"Chatbot"`, subtitle to `"Configurações do bot e canais"`.
- Access-denied message updated to reference `"Chatbot"`.

### Step 4 — `src/pages/maestria/ChatbotCanaisPage.tsx` (new file)
- Created with manual Meta connection form (WhatsApp, Instagram, Facebook).
- No OAuth — manual config only.
- Filters agency connections (`client_id === null`).

### Step 5 — `src/pages/maestria/ChatbotAtendimentoPage.tsx` (new file)
- Created as a wrapper for `ChatAttendanceSection`.
- Header with `Headphones` icon.

### Step 6 — `src/pages/maestria/index.ts`
- Exports for `ChatbotCanaisPage` and `ChatbotAtendimentoPage` added.

### Step 7 — `src/pages/SettingsPage.tsx`
- `ChatAttendanceSection` was already removed from the CRM project's SettingsPage (not present in import or JSX).

### Step 8 — `src/pages/maestria/BotConfigPage.tsx`
- Added `useSearchParams` import from `react-router-dom`.
- `selectedConnectionId` state now initialises from `searchParams.get("conn")`.
- Navigating to `/chatbot/bot?conn=<id>` pre-selects the connection.

### Step 9 — Verification
- `npx tsc --noEmit` → zero errors.
- Committed as `feat(chatbot): rename Maestr.IA to Chatbot, add Canais page, move Atendimento`.

## Files committed
- `src/components/layout/AppSidebar.tsx`
- `src/App.tsx`
- `src/pages/maestria/MaestriaLayout.tsx`
- `src/pages/maestria/ChatbotCanaisPage.tsx`
- `src/pages/maestria/ChatbotAtendimentoPage.tsx`
- `src/pages/maestria/index.ts`
- `src/pages/SettingsPage.tsx`
- `src/pages/maestria/BotConfigPage.tsx`
