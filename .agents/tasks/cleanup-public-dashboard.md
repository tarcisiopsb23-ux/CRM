# Cleanup Plan: Remove public-dashboard (C8 Control duplication) from CRM

## Summary

The `src/pages/public-dashboard/` folder (and its related files) contains a full copy of the C8 Control client-dashboard product — authentication, layout, all client-facing pages, and their dedicated hooks/components. The authoritative version lives in `c:\automacoes\C8 Control`. Everything in the CRM repo is dead from a product standpoint and must be deleted.

**Scope:**
- **Files to remove:** 136 source files (69 in `public-dashboard/`, 25 in `maestria/`, 10 hooks, 10 components, 7 pages outside the folders, 15 dead/client-only files)
- **Files to modify:** 1 file (`src/App.tsx`)
- **Edge Functions:** 0 to delete — all 89 functions exist in both repos with encoding-only differences; none are CRM-exclusive. Do not touch them.
- **Migrations:** 0 to delete — the two repos share an identical migration set. The only CRM-unique migration is `00224_upsert_campaign_demographics_batch.sql`, which should stay. Do not touch any migrations.

---

## Files to Remove (absolute paths)

### 1. Entire folder — `src/pages/public-dashboard/`

Delete the whole directory and all 69 files within it:

```
c:\automacoes\CRM\src\pages\public-dashboard\
```

This includes:
- `AgendaConfigPage.tsx`
- `AgendaLinkPage.tsx`
- `AgendaPage.tsx`
- `AtendimentoPage.tsx`
- `AvisosPage.tsx`
- `ChatbotAgentePage.tsx`
- `ChatbotCanaisPage.tsx`
- `ChatbotConhecimentoPage.tsx`
- `ChatbotFluxosPage.tsx`
- `ConfigIntegracoesPage.tsx`
- `ConfigPagamentosPage.tsx`
- `ConfiguracoesPage.tsx`
- `ConfigUsuariosPage.tsx`
- `CrmCamposPage.tsx`
- `CrmPage.tsx`
- `CrmPipelinePage.tsx`
- `CrmProdutosPage.tsx`
- `DashboardGeralPage.tsx`
- `EventosPage.tsx`
- `FormsConfigPage.tsx`
- `GoogleCalendarCallbackPage.tsx`
- `MensagensHistoricoPage.tsx`
- `MensagensPage.tsx`
- `OmnichannelHistoryPage.tsx`
- `OmnichannelInboxPage.tsx`
- `omniConversationActions.test.ts`
- `omniConversationActions.ts`
- `PerformanceOrganicoPage.tsx`
- `PerformancePage.tsx`
- `PromocoesPage.tsx`
- `PublicDashboardHeader.tsx`
- `PublicDashboardLayout.tsx`
- `PublicDashboardSidebar.tsx`
- `RecoverySetPasswordPage.tsx`
- `RedirectPage.tsx`
- `SetPasswordPage.tsx`
- `SugestoesPage.tsx`
- `TrackingTestPage.tsx`
- `WhatsAppPage.tsx`
- `WhatsAppTemplatesPage.tsx`
- `components/CredentialsErrorState.tsx`
- `components/CrmSettingsPanel.tsx`
- `components/DeleteConfirmDialog.tsx`
- `components/PageHeader.tsx`
- `components/StatusBadge.tsx`
- `content/ContentApprovalsPage.tsx`
- `content/ContentBriefingsPage.tsx`
- `content/ContentCalendarClientPage.tsx`
- `content/ContentDeliverablesPage.tsx`
- `content/ContentPortalIndexPage.tsx`
- `flow-builder/FlowBuilderPage.tsx`
- `flow-builder/FlowCanvas.tsx`
- `flow-builder/FlowPropertiesPanel.tsx`
- `flow-builder/FlowToolbar.tsx`
- `flow-builder/flowTypes.ts`
- `flow-builder/FlowEdgeTypes/DeleteableEdge.tsx`
- `flow-builder/FlowNodeTypes/ConditionNode.tsx`
- `flow-builder/FlowNodeTypes/GoToFlowNode.tsx`
- `flow-builder/FlowNodeTypes/QuestionNode.tsx`
- `flow-builder/FlowNodeTypes/SendButtonsNode.tsx`
- `flow-builder/FlowNodeTypes/SendDocumentNode.tsx`
- `flow-builder/FlowNodeTypes/SendMessageNode.tsx`
- `flow-builder/FlowNodeTypes/SetVariableNode.tsx`
- `flow-builder/FlowNodeTypes/TriggerKeywordNode.tsx`
- `flow-builder/FlowNodeTypes/_shared.tsx`
- `__tests__/credentialsValidation.property.test.ts`
- `__tests__/crudInvariants.property.test.ts`
- `__tests__/formValidation.property.test.ts`
- `__tests__/routeGuard.property.test.ts`

### 2. Entire folder — `src/pages/maestria/` (dead code, never imported in App.tsx)

Delete the whole directory and all 25 files within it:

```
c:\automacoes\CRM\src\pages\maestria\
```

This includes:
- `BotConfigPage.tsx`
- `ChatbotAtendimentoPage.tsx`
- `ChatbotCanaisPage.tsx`
- `ChatbotFluxosPage.tsx`
- `FlowBuilderPage.tsx`
- `index.ts`
- `KnowledgeBasePage.tsx`
- `MaestriaLayout.tsx`
- `QuickRepliesPage.tsx`
- `WhatsAppTemplatesPage.tsx`
- `flow-builder/` (all 14 files — identical structure to `public-dashboard/flow-builder/`)

### 3. Pages outside the removed folders — only used by public-dashboard

| File | Reason |
|------|--------|
| `c:\automacoes\CRM\src\pages\PublicDashboardLoginPage.tsx` | Login page for the client dashboard; routes `/login` and `/:slug/login` are public-dashboard-only |
| `c:\automacoes\CRM\src\pages\C8LoginPage.tsx` | Never referenced in `App.tsx`; dead code that uses `ClientAuthContext` |
| `c:\automacoes\CRM\src\pages\DemoPage.tsx` | Never referenced in `App.tsx`; dead code |
| `c:\automacoes\CRM\src\pages\PublicDashboardPage.tsx` | Never referenced in `App.tsx`; dead code |
| `c:\automacoes\CRM\src\pages\PublicDemoDashboardPage.tsx` | Never referenced in `App.tsx`; dead code |

### 4. Contexts — only used by public-dashboard

| File | Reason |
|------|--------|
| `c:\automacoes\CRM\src\contexts\ClientAuthContext.tsx` | Provides client-session auth used exclusively by `PublicDashboardLayout` and its descendant pages |
| `c:\automacoes\CRM\src\contexts\__tests__\ClientAuthContext.property.test.ts` | Tests for the removed context |

### 5. Hooks — only used by public-dashboard pages (confirmed no admin-side callers)

| File | Reason |
|------|--------|
| `c:\automacoes\CRM\src\hooks\useClientAuth.ts` | Wraps `ClientAuthContext`; all callers are public-dashboard pages or hooks below |
| `c:\automacoes\CRM\src\hooks\useDynamicAuth.ts` | Only referenced by `ClientAuthContext` and the two removed login pages |
| `c:\automacoes\CRM\src\hooks\useDynamicClient.ts` | Supabase client for client-session JWT; all direct callers are public-dashboard hooks/pages |
| `c:\automacoes\CRM\src\hooks\useAppointments.ts` | Only used by `AgendaPage.tsx` and `AgendaConfigPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useClientBranding.ts` | Only used by `AgendaConfigPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useClientContent.ts` | Only used by `ContentApp*Page.tsx` files (public-dashboard/content/) |
| `c:\automacoes\CRM\src\hooks\useChatbotFlows.ts` | Used by `ChatbotFluxosPage.tsx` and `FlowBuilderPage.tsx` (public-dashboard); the admin `src/pages/FlowBuilderPage.tsx` is a stub with no imports |
| `c:\automacoes\CRM\src\hooks\useCrmContacts.ts` | Only used by `CrmPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useCrmDeals.ts` | Only used by `CrmPage.tsx`, `CrmPipelinePage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useCrmDealItems.ts` | Only used by `CrmPipelinePage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useCrmPipeline.ts` | Only used by `CrmPipelinePage.tsx`, `AgendaConfigPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useCrmProducts.ts` | Only used by `CrmProdutosPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useGoogleCalendar.ts` | Only used by `AgendaConfigPage.tsx`, `ConfigIntegracoesPage.tsx`, `GoogleCalendarCallbackPage.tsx` (all public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useOmnichannelInbox.ts` | Only used by `AgentStatusToggle.tsx` and public-dashboard pages; `useOmnichannelChat.ts` (kept) is separate |
| `c:\automacoes\CRM\src\hooks\useOrganicInsights.ts` | Only used by `PerformanceOrganicoPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useScheduleConfig.ts` | Only used by `AgendaConfigPage.tsx`, `AgendaPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useScheduleProfessionals.ts` | Only used by `AgendaPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useAiReminders.ts` | Only used by `DashboardGeralPage.tsx` (public-dashboard) and dead `maestria/` pages |
| `c:\automacoes\CRM\src\hooks\useMaestriaAgentConfig.ts` | Only used by `ChatbotAgentePage.tsx` (public-dashboard) and dead `maestria/BotConfigPage.tsx` |
| `c:\automacoes\CRM\src\hooks\useMaestriaKnowledge.ts` | Only used by `ChatbotConhecimentoPage.tsx` (public-dashboard) and dead `maestria/KnowledgeBasePage.tsx` |
| `c:\automacoes\CRM\src\hooks\useWhatsAppSession.ts` | Only used by `WhatsAppPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useWhatsAppTemplates.ts` | Only used by `WhatsAppTemplatesPage.tsx` (public-dashboard) |
| `c:\automacoes\CRM\src\hooks\useMetaReviewOrg.ts` | Wraps `useClientAuth` for meta-review pages; all meta-review pages nest under `PublicDashboardLayout` |
| `c:\automacoes\CRM\src\hooks\useMetaReviewProxy.ts` | Used only by meta-review pages (see Risk section) |

### 6. Components — only used by public-dashboard pages

| File | Reason |
|------|--------|
| `c:\automacoes\CRM\src\components\omnichannel\AgentStatusToggle.tsx` | Only used by `OmnichannelInboxPage.tsx` and `PublicDashboardSidebar.tsx` (both public-dashboard) |
| `c:\automacoes\CRM\src\components\content\ClientApprovalPanel.tsx` | Only used by `ContentApp*Page.tsx` pages (public-dashboard/content/) |
| `c:\automacoes\CRM\src\components\content\ClientBriefingView.tsx` | Only used by `ContentBriefingsPage.tsx` and `ContentPortalIndexPage.tsx` (public-dashboard/content/) |
| `c:\automacoes\CRM\src\components\content\ClientContentCalendar.tsx` | Only used by `ContentCalendarClientPage.tsx` (public-dashboard/content/) |
| `c:\automacoes\CRM\src\components\content\ClientContentCard.tsx` | Only used by `ContentPortalIndexPage.tsx` (public-dashboard/content/) |

### 7. Lib / data files — only used by dead/public-dashboard code

| File | Reason |
|------|--------|
| `c:\automacoes\CRM\src\lib\demoData.ts` | Only used by `DemoPage.tsx` (dead code, not in App.tsx) |

---

## Files to Modify

### `c:\automacoes\CRM\src\App.tsx`

**What to remove from this file (all public-dashboard-related content):**

1. **Eager imports block** (lines 51–57): Remove these 5 import lines:
   ```ts
   import { PublicDashboardLayout }    from "@/pages/public-dashboard/PublicDashboardLayout";
   import { PublicDashboardLoginPage } from "@/pages/PublicDashboardLoginPage";
   import { RedirectPage }             from "@/pages/public-dashboard/RedirectPage";
   import { SetPasswordPage as DashboardSetPasswordPage } from "@/pages/public-dashboard/SetPasswordPage";
   const RecoverySetPasswordPage = lazy(() => import("@/pages/public-dashboard/RecoverySetPasswordPage")...);
   import { GoogleCalendarCallbackPage } from "@/pages/public-dashboard/GoogleCalendarCallbackPage";
   ```

2. **Lazy imports block — Content portal** (lines ~109–113): Remove 5 lazy imports:
   ```ts
   const ContentPortalIndexPage        = lazy(() => import("@/pages/public-dashboard/content/ContentPortalIndexPage")...);
   const ContentApprovalsPage          = lazy(() => import("@/pages/public-dashboard/content/ContentApprovalsPage")...);
   const ContentCalendarClientPage     = lazy(() => import("@/pages/public-dashboard/content/ContentCalendarClientPage")...);
   const ContentBriefingsClientPage    = lazy(() => import("@/pages/public-dashboard/content/ContentBriefingsPage")...);
   const ContentDeliverablesClientPage = lazy(() => import("@/pages/public-dashboard/content/ContentDeliverablesPage")...);
   ```

3. **Lazy imports block — all Maestr.IA pages** (lines ~116–148): Remove all 33 lazy imports that reference `@/pages/public-dashboard/`.

4. **Route: `/redefine-senha` duplicate** (after `/:slug/set-password` route): Remove the second `<Route path="/redefine-senha"…>` that uses `RecoverySetPasswordPage` from public-dashboard. The first one (for the admin set-password flow) must stay.

5. **Routes: `/:slug/login` and `/login`** — Remove both routes:
   ```tsx
   <Route path="/login"               element={<PublicDashboardLoginPage />} />
   <Route path="/:slug/login"         element={<PublicDashboardLoginPage />} />
   <Route path="/:slug/set-password"  element={<DashboardSetPasswordPage />} />
   ```

6. **Route: `/r`** (RedirectPage) — Remove:
   ```tsx
   <Route path="/r" element={<RedirectPage />} />
   ```

7. **Route: `/google-calendar-callback`** — Remove:
   ```tsx
   <Route path="/google-calendar-callback" element={<GoogleCalendarCallbackPage />} />
   ```

8. **Entire `/:slug` route block** — Remove the full client-dashboard route tree:
   ```tsx
   {/* ── Maestr.IA — Dashboard do cliente ── */}
   <Route path="/:slug" element={<PublicDashboardLayout />}>
     …all child routes…
   </Route>
   ```
   This includes all `meta-review/` sub-routes nested inside it. _(See Risks section — meta-review pages have an open question.)_

9. **Comment block header** at the top of the file describing "Rotas públicas (Maestr.IA — dashboard do cliente)": Update the comment to remove the public-route table.

---

## Files to Keep (with reason)

| File | Reason |
|------|--------|
| `src/hooks/useClientKPIs.ts` | Used by `KPIActiveMonitoring`, `KPIConfigs`, `KPIGoals`, `KPIPreviousHistory`, `KPISummary`, `KPIImportExport` — all admin components in `src/components/clients/kpi-subtabs/` |
| `src/hooks/useClientConversationKpis.ts` | Used by `ConversationKpiDashboard.tsx` (called from admin `CampaignReports.tsx`) and `ClientPerformanceTab.tsx` (called from admin `ClientsPage.tsx`) |
| `src/hooks/useC8ControlConfig.ts` | Used by `C8ControlSection.tsx` (admin settings component that writes C8 Control config) and by `useAppointments.ts` (which is being removed — but the hook itself is also read by admin-side `C8ControlSection`) |
| `src/hooks/useOmnichannelChat.ts` | Used by `WhatsApp.tsx` (admin WhatsApp page, `src/pages/WhatsApp.tsx`) |
| `src/hooks/usePublicOrgId.ts` | Used by `VagaDetailPage.tsx` (public vacancy detail page, not public-dashboard) |
| `src/hooks/useDynamicRevenue.ts` | Used by `ClientsPage.tsx` (admin) |
| `src/hooks/useConversionMetrics.ts` | Used by `ConversionMetrics.tsx` in `clients/kpi-subtabs/` (admin) |
| `src/hooks/useCrmFinancial.ts` | Used by `C8ControlFinancialTab.tsx` → `FinancialPage.tsx` (admin) |
| `src/components/omnichannel/` (excluding `AgentStatusToggle.tsx`) | No other omnichannel components exist besides `AgentStatusToggle`; the directory becomes empty after removal |
| `src/components/content/` (excluding the 4 ClientXxx components) | Other content components in this folder serve admin pages |
| `src/components/clients/ClientPerformanceTab.tsx` | Used by `ClientsPage.tsx` (admin) |
| `src/components/whatsapp/ConversationKpiDashboard.tsx` | Used by `CampaignReports.tsx` (admin) |
| `src/components/financial/C8ControlFinancialTab.tsx` | Used by `FinancialPage.tsx` (admin) |
| `src/pages/meta-review/` (all files) | These pages exist for Meta's App Review process (the agency submits these URLs to Meta for API permission approval). They currently nest under `/:slug/meta-review/…`. See Risks. |
| `src/pages/BookingPage.tsx` | Public booking page, independent of public-dashboard |
| `src/pages/BookingActionPage.tsx` | Public booking action page, independent of public-dashboard |
| `src/pages/LeadFormPage.tsx` | Public lead form, independent of public-dashboard |
| `src/pages/OAuthCallbackPage.tsx` | OAuth callback, independent of public-dashboard |
| `src/pages/PixelTestPage.tsx` | Pixel test page |
| `src/router/PublicVagasRouter.tsx` | Recruitment public router |
| All `supabase/migrations/` | The two repos share an identical set. The CRM-unique `00224_upsert_campaign_demographics_batch.sql` is CRM-specific and must stay. |
| All `supabase/functions/` | Both repos contain the same 89 functions; differences are encoding-only (UTF-8 vs ASCII for accented chars). No function is CRM-exclusive vs C8-exclusive. |
| `src/contexts/ClientAuthContext.tsx` — **conditional**: only if the meta-review pages are kept and re-routed (see Risks) |

---

## Risks / Ambiguities

### 1. `src/pages/meta-review/` — Routing dependency on `PublicDashboardLayout`

The meta-review pages (`/:slug/meta-review/…`) are currently nested inside the `<Route path="/:slug" element={<PublicDashboardLayout />}>` tree. They use `useMetaReviewOrg` → `useClientAuth` → `ClientAuthContext` to get the `organization_id`.

If these pages are simply unrouted as part of removing the `/:slug` block, the Meta App Review submission URLs would break.

**Options:**
- **A (simplest):** Move meta-review routes to standalone admin-authenticated routes (e.g., `/meta-review/…` under the admin `AppLayout` shell) and replace `useMetaReviewOrg` → `useAuth` from the admin `AuthContext`. This keeps functionality and removes the dependency on `ClientAuthContext`.
- **B:** Keep the `/:slug` route as a thin wrapper for meta-review only, without `PublicDashboardLayout`, using a minimal layout. This is more complex.
- **C:** Delete meta-review pages too, if the agency no longer needs them for Meta API review submissions.

**This plan does not make this decision.** The implementer must confirm with the product owner before touching meta-review pages. The plan marks `useMetaReviewOrg.ts` and `useMetaReviewProxy.ts` as candidates for removal only if Option A or C is chosen.

### 2. `src/hooks/useChatbotFlows.ts` — merge conflict markers

The file `src/hooks/useChatbotFlows.ts` contains git merge conflict markers (`<<<<<<< HEAD`). The file must be resolved (or deleted, since it's only used by public-dashboard pages) before the project builds.

### 3. `src/hooks/useC8ControlConfig.ts` — dual use

This hook is used by `useAppointments.ts` (which is being removed) **and** by `C8ControlSection.tsx` (admin, being kept). After removing `useAppointments.ts`, the hook's only remaining caller is the admin settings panel. Keep the hook; no change needed beyond removing `useAppointments.ts`.

### 4. `src/components/omnichannel/` — empty directory

After removing `AgentStatusToggle.tsx`, the `omnichannel` component directory will be empty. It can be deleted or left as an empty folder — no functional impact either way.

### 5. `src/hooks/__tests__/` — test files for removed hooks

Check whether any test files in `src/hooks/__tests__/` cover the hooks being removed (e.g., `useChatbotFlows`, `useOmnichannelInbox`). Found: `useOmnichannelChat.test.tsx` — this tests `useOmnichannelChat` (which is **kept**), not `useOmnichannelInbox`. No test files need to be deleted for the hooks listed above, but verify during implementation.

### 6. `BookingActionPage.tsx` / `BookingPage.tsx` — `useAppointments` chain

`BookingPage.tsx` and `BookingActionPage.tsx` are outside public-dashboard and handle public booking without authentication. Verify they do not import `useAppointments` or any removed hook before deleting `useAppointments.ts`.
- **Finding:** Both pages (`BookingPage.tsx`, `BookingActionPage.tsx`) have no `public-dashboard` imports. They are safe to keep.

### 7. Edge Functions — no deletion needed

All 89 Edge Functions exist in both repos. The differences are encoding-only (Portuguese accented characters stored as UTF-8 in CRM vs. garbled ASCII in C8 Control). **Do not delete any Edge Function from the CRM repo.** The CRM versions with correct UTF-8 encoding are preferable.

### 8. Migrations — no deletion needed

Both repos have an identical set of migrations (0 content differences). The CRM has one extra file: `00224_upsert_campaign_demographics_batch.sql`. Keep all migrations as-is.

---

## Implementation Order

1. Delete `src/pages/public-dashboard/` (entire folder).
2. Delete `src/pages/maestria/` (entire folder).
3. Delete the 5 dead/login pages listed in section 3.
4. Delete the 2 context files listed in section 4.
5. Delete the 23 hooks listed in section 5.
6. Delete the 5 components listed in section 6.
7. Delete `src/lib/demoData.ts`.
8. Edit `src/App.tsx`: remove all imports and routes referencing deleted files (section "Files to Modify").
9. Resolve the git merge conflict markers in `src/hooks/useChatbotFlows.ts` — but since this file is being deleted in step 5, the conflict resolves automatically.
10. Run `npm run build` (or `npx tsc --noEmit`) to confirm no broken imports remain.
11. Decide on meta-review page fate (Risk #1) and act accordingly.
