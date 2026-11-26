# Relatório de Reconciliação: CRM → C8 Control

> Gerado em: 2026-10-28 (análise completa com correções de scan tardio)
> CRM: `c:\automacoes\CRM`  |  C8 Control: `c:\automacoes\C8 Control`

---

## Resumo Executivo

| Ação | Qtd | Descrição |
|------|-----|-----------|
| **KEEP** | 1368 | Idêntico ou C8 já é mais recente — nada a fazer |
| **COPY_CRM_TO_C8** | 222 | Só existe no CRM → copiar para C8 Control |
| **OVERWRITE_WITH_CRM** | 19 | Existe nos dois, CRM mais recente → sobrescrever C8 |
| **FLAG** | 75 | Datas de commit idênticas, conteúdo diferente → revisão humana |
| **TOTAL** | 1684 | |

**Nota metodológica:** `migrations/150-154` e `migrations/155-157` + `supabase/functions/bot-router/*` foram capturados numa segunda passagem. Os primeiros (150-154) existem em ambos os repos com conteúdo idêntico → `keep`. Os de 155-157 e bot-router são exclusivos do C8 Control (trabalho WIP do chatbot flow builder) → `keep`.

---

## ⚠️ OVERWRITE — Arquivos a sobrescrever no C8 Control (19 arquivos)

Existem nos dois repos, o CRM tem versão mais recente. **Revisar antes de executar.**

| Arquivo | Data CRM | Data C8 | Obs |
|---------|----------|---------|-----|
| `src/components/layout/AppSidebar.tsx` | 2026-10-12T19:54:48 | 2026-10-09T01:43:10 | — |
| `supabase/functions/meta-webhook-agency/index.ts` | 2026-10-23T15:58:09 | 2026-10-09T01:43:10 | — |
| `src/App.tsx` | 2026-10-12T19:54:48 | 2026-10-10T16:35:28 | — |
| `src/hooks/usePermissions.ts` | 2026-10-12T19:54:48 | 2026-10-09T01:43:10 | — |
| `src/hooks/usePartnerUsers.ts` | 2026-10-12T19:54:48 | 2026-10-10T16:37:34 | — |
| `docs/n8n_workflows/meta_inbound_client.json` | 2026-10-22T02:05:55 | 2026-10-09T01:43:10 | — |
| `src/components/content/ContentBriefForm.tsx` | 2026-10-12T19:54:48 | 2026-10-09T01:43:10 | — |
| `src/hooks/useContentItems.ts` | 2026-10-12T19:54:48 | 2026-10-09T01:43:10 | — |
| `src/pages/content/ContentParceirosPage.tsx` | 2026-10-12T19:54:48 | 2026-10-10T16:37:34 | — |
| `src/components/settings/index.ts` | 2026-10-22T13:52:53 | 2026-10-01T16:21:38 | — |
| `src/pages/SettingsPage.tsx` | 2026-10-22T13:57:36 | 2026-10-01T16:21:38 | — |
| `supabase/functions/client-dashboard-auth/index.ts` | 2026-10-11T20:06:10 | 2026-10-09T01:43:10 | — |
| `supabase/functions/whatsapp-template-service/index.ts` | 2026-10-12T15:49:46 | 2026-10-06T02:28:50 | — |
| `src/pages/content/ContentCampanhasPage.tsx` | 2026-10-12T19:54:48 | 2026-10-09T01:43:10 | — |
| `src/components/settings/N8nSection.tsx` | 2026-10-22T12:18:10 | 2026-10-09T01:43:10 | — |
| `supabase/config.toml` | 2026-10-12T15:49:46 | 2026-10-09T01:36:33 | — |
| `supabase/functions/meta-webhook-client/index.ts` | 2026-10-23T15:58:09 | 2026-10-23T02:48:04 | Diferença pequena (~13h) |
| `src/components/content/ContentItemForm.tsx` | 2026-10-12T19:54:48 | 2026-10-09T01:43:10 | — |
| `supabase/functions/partner-invite/index.ts` | 2026-10-19T20:56:26 | 2026-10-10T16:37:34 | — |

> ⚡ **Atenção especial:** `src/components/layout/AppSidebar.tsx`, `src/App.tsx` e `src/pages/SettingsPage.tsx` podem ter rotas/imports do chatbot flow builder que já existem no C8. Revisar diff antes de sobrescrever.

---

## 🚩 FLAG — Revisão humana obrigatória (75 arquivos)

Existem nos dois repos com conteúdo diferente, mas datas de commit idênticas. Não é possível determinar automaticamente qual é mais recente.

| Arquivo | Datas (CRM = C8) |
|---------|-----------------|
| `public/brands/amex-svgrepo-com.svg` | 2026-04-13T23:45:48 |
| `public/brands/diners-svgrepo-com.svg` | 2026-04-13T23:45:48 |
| `public/brands/elo-svgrepo-com.svg` | 2026-04-13T23:45:48 |
| `public/brands/hipercard-svgrepo-com.svg` | 2026-04-13T23:45:48 |
| `public/brands/mastercard-svgrepo-com.svg` | 2026-04-13T23:45:48 |
| `public/embed.js` | 2026-09-24T14:26:05 |
| `SETUP.md` | 2026-03-27T12:53:56 |
| `src/components/c8control/C8TenantDetail.tsx` | 2026-10-09T01:43:10 |
| `src/components/content/ClientApprovalPanel.tsx` | 2026-10-09T09:26:33 |
| `src/components/content/ClientBriefingView.tsx` | 2026-10-09T09:26:33 |
| `src/components/content/ClientCommentInput.tsx` | 2026-10-09T09:26:33 |
| `src/components/content/ClientContentCalendar.tsx` | 2026-10-09T09:26:33 |
| `src/components/content/ClientContentCard.tsx` | 2026-10-09T09:26:33 |
| `src/components/crm/CrmSettingsPanel.tsx` | 2026-09-24T14:26:05 |
| `src/components/crm/CustomFieldsSettingsModal.tsx` | 2026-09-24T14:26:05 |
| `src/components/crm/PipelineSettingsModal.tsx` | 2026-09-24T14:26:05 |
| `src/components/settings/EmailTemplatesTab.tsx` | 2026-10-09T01:43:10 |
| `src/contexts/UserPreferencesContext.tsx` | 2026-09-24T14:26:05 |
| `src/hooks/useAdClickSessions.ts` | 2026-09-24T14:26:05 |
| `src/hooks/useAppointmentReminders.ts` | 2026-10-07T00:17:00 |
| `src/hooks/useCepLookup.ts` | 2026-09-24T14:26:05 |
| `src/hooks/useClientContent.ts` | 2026-10-09T09:26:33 |
| `src/hooks/useCrmDealItems.ts` | 2026-09-24T14:26:05 |
| `src/hooks/useEmailTemplates.ts` | 2026-10-09T01:43:10 |
| `src/hooks/useFunnelStats.ts` | 2026-09-24T14:26:05 |
| `src/hooks/useMetaReviewOrg.ts` | 2026-09-24T14:26:05 |
| `src/hooks/useMetaReviewProxy.ts` | 2026-09-24T14:26:05 |
| `src/hooks/useTrackingPixel.ts` | 2026-09-24T14:26:05 |
| `src/hooks/useWhatsAppTemplates.ts` | 2026-10-07T00:17:00 |
| `src/lib/cep-service.ts` | 2026-09-24T14:26:05 |
| `src/pages/BookingActionPage.tsx` | 2026-10-06T20:12:55 |
| `src/pages/CrmPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/LeadFormPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/analytics/AnalyticsAdsPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/facebook/FacebookLoginDemoPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/facebook/FacebookPagesHubPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/facebook/PagesManageEngagementPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/facebook/PagesManageMetadataPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/facebook/PagesMessagingPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/facebook/PagesReadEngagementPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/facebook/PagesReadUserContentPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/facebook/PagesShowListPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/human-agent/HumanAgentPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/instagram/InstagramBasicPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/instagram/InstagramBusinessBasicPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/instagram/InstagramBusinessCommentsPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/instagram/InstagramBusinessMessagesPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/instagram/InstagramFacebookLoginHubPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/instagram/InstagramLoginHubPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/instagram/InstagramManageCommentsPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/instagram/InstagramManageMessagesPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/MetaReviewIndexPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/shared/ApiRequestLog.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/shared/LiveMetaIndicator.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/shared/MetaReviewLayout.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/shared/NotReadyBanner.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/shared/PermissionBadge.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/shared/ScreencastChecklist.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/shared/types.ts` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/whatsapp/WhatsAppManagementPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/whatsapp/WhatsAppMessagingPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/meta-review/whatsapp/WhatsAppReviewHubPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/PixelTestPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/public-dashboard/components/CrmSettingsPanel.tsx` | 2026-09-24T14:26:05 |
| `src/pages/public-dashboard/content/ContentApprovalsPage.tsx` | 2026-10-09T09:26:33 |
| `src/pages/public-dashboard/content/ContentBriefingsPage.tsx` | 2026-10-09T09:26:33 |
| `src/pages/public-dashboard/content/ContentCalendarClientPage.tsx` | 2026-10-09T09:26:33 |
| `src/pages/public-dashboard/content/ContentDeliverablesPage.tsx` | 2026-10-09T09:26:33 |
| `src/pages/public-dashboard/content/ContentPortalIndexPage.tsx` | 2026-10-09T09:26:33 |
| `src/pages/public-dashboard/CrmCamposPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/public-dashboard/FormsConfigPage.tsx` | 2026-09-24T14:26:05 |
| `src/pages/public-dashboard/TrackingTestPage.tsx` | 2026-09-24T14:26:05 |
| `supabase/functions/lead-form-submit/index.ts` | 2026-09-24T14:26:05 |
| `supabase/functions/meta-deauth/index.ts` | 2026-09-24T14:26:05 |
| `supabase/functions/track-conversion/index.ts` | 2026-09-24T14:26:05 |

> 💡 **Sugestão:** A maioria do FLAG tem data `2026-09-24T14:26:05` (mesmo commit de origem). Provavelmente são arquivos que divergiram por um cherry-pick parcial. Vale fazer `git diff` entre os dois repos para esses arquivos antes de decidir.

---

## 📋 COPY_CRM_TO_C8 — Arquivos apenas no CRM (222 arquivos)

Não existem no C8 Control. Serão copiados integralmente. Agrupados por diretório.

### c8control-site (43 arquivos — sub-projeto site institucional)
| Arquivo |
|---------|
| `c8control-site/.env` |
| `c8control-site/.gitignore` |
| `c8control-site/build-locaweb.ps1` |
| `c8control-site/deploy-locaweb.ps1` |
| `c8control-site/Dockerfile` |
| `c8control-site/index.html` |
| `c8control-site/nginx.conf` |
| `c8control-site/package.json` |
| `c8control-site/package-lock.json` |
| `c8control-site/postcss.config.js` |
| `c8control-site/public/.htaccess` |
| `c8control-site/public/app/index.html` |
| `c8control-site/public/favicon.png` |
| `c8control-site/public/favicon.svg` |
| `c8control-site/public/logo-c8.svg` |
| `c8control-site/public/logo-c8.webp` |
| `c8control-site/public/privacidade/index.html` |
| `c8control-site/public/termos-app/index.html` |
| `c8control-site/README.md` |
| `c8control-site/src/App.tsx` |
| `c8control-site/src/components/AppPurposeSection.tsx` |
| `c8control-site/src/components/CTASection.tsx` |
| `c8control-site/src/components/FeaturesSection.tsx` |
| `c8control-site/src/components/FooterSection.tsx` |
| `c8control-site/src/components/GlobalBackground.tsx` |
| `c8control-site/src/components/GoogleIntegrationSection.tsx` |
| `c8control-site/src/components/HeroSection.tsx` |
| `c8control-site/src/components/HowItWorksSection.tsx` |
| `c8control-site/src/components/PainSection.tsx` |
| `c8control-site/src/index.css` |
| `c8control-site/src/main.tsx` |
| `c8control-site/src/pages/AppInfoPage.tsx` |
| `c8control-site/src/pages/DataDeletionPage.tsx` |
| `c8control-site/src/pages/HomePage.tsx` |
| `c8control-site/src/pages/NotFoundPage.tsx` |
| `c8control-site/src/pages/PrivacyPolicyPage.tsx` |
| `c8control-site/src/pages/TermsOfServicePage.tsx` |
| `c8control-site/tailwind.config.ts` |
| `c8control-site/tsconfig.app.json` |
| `c8control-site/tsconfig.json` |
| `c8control-site/tsconfig.node.json` |
| `c8control-site/vite.config.ts` |

### Novo Public Dashboard (sub-projeto dashboard público)
| Arquivo |
|---------|
| `Novo Public Dashboard/.gitignore` |
| `Novo Public Dashboard/.lovable/project.json` |
| `Novo Public Dashboard/.prettierignore` |
| `Novo Public Dashboard/.prettierrc` |
| `Novo Public Dashboard/bun.lock` |
| `Novo Public Dashboard/bunfig.toml` |
| `Novo Public Dashboard/components.json` |
| `Novo Public Dashboard/eslint.config.js` |
| `Novo Public Dashboard/package.json` |
| `Novo Public Dashboard/src/components/app-header.tsx` |
| `Novo Public Dashboard/src/components/app-sidebar.tsx` |
| `Novo Public Dashboard/src/components/page-header.tsx` |
| `Novo Public Dashboard/src/components/status-badge.tsx` |
| `Novo Public Dashboard/src/components/ui/accordion.tsx` |
| `Novo Public Dashboard/src/components/ui/alert.tsx` |
| `Novo Public Dashboard/src/components/ui/alert-dialog.tsx` |
| `Novo Public Dashboard/src/components/ui/aspect-ratio.tsx` |
| `Novo Public Dashboard/src/components/ui/avatar.tsx` |
| `Novo Public Dashboard/src/components/ui/badge.tsx` |
| `Novo Public Dashboard/src/components/ui/breadcrumb.tsx` |
| `Novo Public Dashboard/src/components/ui/button.tsx` |
| `Novo Public Dashboard/src/components/ui/calendar.tsx` |
| `Novo Public Dashboard/src/components/ui/card.tsx` |
| `Novo Public Dashboard/src/components/ui/carousel.tsx` |
| `Novo Public Dashboard/src/components/ui/chart.tsx` |
| `Novo Public Dashboard/src/components/ui/checkbox.tsx` |
| `Novo Public Dashboard/src/components/ui/collapsible.tsx` |
| `Novo Public Dashboard/src/components/ui/command.tsx` |
| `Novo Public Dashboard/src/components/ui/context-menu.tsx` |
| `Novo Public Dashboard/src/components/ui/dialog.tsx` |
| `Novo Public Dashboard/src/components/ui/drawer.tsx` |
| `Novo Public Dashboard/src/components/ui/dropdown-menu.tsx` |
| `Novo Public Dashboard/src/components/ui/form.tsx` |
| `Novo Public Dashboard/src/components/ui/hover-card.tsx` |
| `Novo Public Dashboard/src/components/ui/input.tsx` |
| `Novo Public Dashboard/src/components/ui/input-otp.tsx` |
| `Novo Public Dashboard/src/components/ui/label.tsx` |
| `Novo Public Dashboard/src/components/ui/menubar.tsx` |
| `Novo Public Dashboard/src/components/ui/navigation-menu.tsx` |
| `Novo Public Dashboard/src/components/ui/pagination.tsx` |
| `Novo Public Dashboard/src/components/ui/popover.tsx` |
| `Novo Public Dashboard/src/components/ui/progress.tsx` |
| `Novo Public Dashboard/src/components/ui/radio-group.tsx` |
| `Novo Public Dashboard/src/components/ui/resizable.tsx` |
| `Novo Public Dashboard/src/components/ui/scroll-area.tsx` |
| `Novo Public Dashboard/src/components/ui/select.tsx` |
| `Novo Public Dashboard/src/components/ui/separator.tsx` |
| `Novo Public Dashboard/src/components/ui/sheet.tsx` |
| `Novo Public Dashboard/src/components/ui/sidebar.tsx` |
| `Novo Public Dashboard/src/components/ui/skeleton.tsx` |
| `Novo Public Dashboard/src/components/ui/slider.tsx` |
| `Novo Public Dashboard/src/components/ui/sonner.tsx` |
| `Novo Public Dashboard/src/components/ui/switch.tsx` |
| `Novo Public Dashboard/src/components/ui/table.tsx` |
| `Novo Public Dashboard/src/components/ui/tabs.tsx` |
| `Novo Public Dashboard/src/components/ui/textarea.tsx` |
| `Novo Public Dashboard/src/components/ui/toggle.tsx` |
| `Novo Public Dashboard/src/components/ui/toggle-group.tsx` |
| `Novo Public Dashboard/src/components/ui/tooltip.tsx` |
| `Novo Public Dashboard/src/hooks/use-mobile.tsx` |
| `Novo Public Dashboard/src/lib/error-capture.ts` |
| `Novo Public Dashboard/src/lib/error-page.ts` |
| `Novo Public Dashboard/src/lib/mock-data.ts` |
| `Novo Public Dashboard/src/lib/utils.ts` |
| `Novo Public Dashboard/src/router.tsx` |
| `Novo Public Dashboard/src/routes/__root.tsx` |
| `Novo Public Dashboard/src/routes/agenda.tsx` |
| `Novo Public Dashboard/src/routes/avisos.tsx` |
| `Novo Public Dashboard/src/routes/configuracoes.tsx` |
| `Novo Public Dashboard/src/routes/eventos.tsx` |
| `Novo Public Dashboard/src/routes/index.tsx` |
| `Novo Public Dashboard/src/routes/promocoes.tsx` |
| `Novo Public Dashboard/src/routes/sugestoes.tsx` |
| `Novo Public Dashboard/src/routeTree.gen.ts` |
| `Novo Public Dashboard/src/server.ts` |
| `Novo Public Dashboard/src/start.ts` |
| `Novo Public Dashboard/src/styles.css` |
| `Novo Public Dashboard/tsconfig.json` |
| `Novo Public Dashboard/vite.config.ts` |
| `Novo Public Dashboard/wrangler.jsonc` |

### proposta (sub-projeto de proposta)
| Arquivo |
|---------|
| `proposta/.gitignore` |
| `proposta/.lovable/project.json` |
| `proposta/.prettierignore` |
| `proposta/.prettierrc` |
| `proposta/bun.lock` |
| `proposta/bunfig.toml` |
| `proposta/components.json` |
| `proposta/eslint.config.js` |
| `proposta/package.json` |
| `proposta/src/components/ui/accordion.tsx` |
| `proposta/src/components/ui/alert.tsx` |
| `proposta/src/components/ui/alert-dialog.tsx` |
| `proposta/src/components/ui/aspect-ratio.tsx` |
| `proposta/src/components/ui/avatar.tsx` |
| `proposta/src/components/ui/badge.tsx` |
| `proposta/src/components/ui/breadcrumb.tsx` |
| `proposta/src/components/ui/button.tsx` |
| `proposta/src/components/ui/calendar.tsx` |
| `proposta/src/components/ui/card.tsx` |
| `proposta/src/components/ui/carousel.tsx` |
| `proposta/src/components/ui/chart.tsx` |
| `proposta/src/components/ui/checkbox.tsx` |
| `proposta/src/components/ui/collapsible.tsx` |
| `proposta/src/components/ui/command.tsx` |
| `proposta/src/components/ui/context-menu.tsx` |
| `proposta/src/components/ui/dialog.tsx` |
| `proposta/src/components/ui/drawer.tsx` |
| `proposta/src/components/ui/dropdown-menu.tsx` |
| `proposta/src/components/ui/form.tsx` |
| `proposta/src/components/ui/hover-card.tsx` |
| `proposta/src/components/ui/input.tsx` |
| `proposta/src/components/ui/input-otp.tsx` |
| `proposta/src/components/ui/label.tsx` |
| `proposta/src/components/ui/menubar.tsx` |
| `proposta/src/components/ui/navigation-menu.tsx` |
| `proposta/src/components/ui/pagination.tsx` |
| `proposta/src/components/ui/popover.tsx` |
| `proposta/src/components/ui/progress.tsx` |
| `proposta/src/components/ui/radio-group.tsx` |
| `proposta/src/components/ui/resizable.tsx` |
| `proposta/src/components/ui/scroll-area.tsx` |
| `proposta/src/components/ui/select.tsx` |
| `proposta/src/components/ui/separator.tsx` |
| `proposta/src/components/ui/sheet.tsx` |
| `proposta/src/components/ui/sidebar.tsx` |
| `proposta/src/components/ui/skeleton.tsx` |
| `proposta/src/components/ui/slider.tsx` |
| `proposta/src/components/ui/sonner.tsx` |
| `proposta/src/components/ui/switch.tsx` |
| `proposta/src/components/ui/table.tsx` |
| `proposta/src/components/ui/tabs.tsx` |
| `proposta/src/components/ui/textarea.tsx` |
| `proposta/src/components/ui/toggle.tsx` |
| `proposta/src/components/ui/toggle-group.tsx` |
| `proposta/src/components/ui/tooltip.tsx` |
| `proposta/src/hooks/use-mobile.tsx` |
| `proposta/src/lib/api/example.functions.ts` |
| `proposta/src/lib/config.server.ts` |
| `proposta/src/lib/error-capture.ts` |
| `proposta/src/lib/error-page.ts` |
| `proposta/src/lib/lovable-error-reporting.ts` |
| `proposta/src/lib/utils.ts` |
| `proposta/src/router.tsx` |
| `proposta/src/routes/__root.tsx` |
| `proposta/src/routes/index.tsx` |
| `proposta/src/routes/README.md` |
| `proposta/src/routeTree.gen.ts` |
| `proposta/src/server.ts` |
| `proposta/src/start.ts` |
| `proposta/src/styles.css` |
| `proposta/tsconfig.json` |
| `proposta/vite.config.ts` |

### docs (documentação adicional)
| Arquivo |
|---------|
| `docs/email-architecture.md` |
| `docs/N8N_AGENT_WORKFLOWS.md` |
| `docs/n8n_workflows/n8n_facebook_agent.json` |
| `docs/n8n_workflows/n8n_instagram_agent.json` |
| `docs/n8n_workflows/n8n_summary_agent.json` |
| `docs/n8n_workflows/n8n_whatsapp_agent.json` |

### migrations (migrations ausentes no C8)
| Arquivo | Obs |
|---------|-----|
| `migrations/127_content_clients_and_supplier.sql` | — |
| `migrations/128_partner_users_extend.sql` | — |
| `migrations/138_omni_agent_sessions_rpc.sql` | — |
| `migrations/149_omni_contact_channel_type_simplify.sql` | — |
| `migrations/150_get_or_create_omni_conversation.sql` | ⚠️ Existe em C8 com conteúdo idêntico (scan tardio) → KEEP na prática |
| `migrations/151_get_or_create_agency_conversation.sql` | ⚠️ Idem |
| `migrations/152_omni_conversations_drop_legacy_fk.sql` | ⚠️ Idem |
| `migrations/153_get_agent_full_context.sql` | ⚠️ Idem |
| `migrations/154_agent_configs_subtype_overrides.sql` | Arquivo diferente de 154_agent_channel_configs — copiar |

> ⚠️ **Atenção migrations 150-154:** o JSON foi corrigido para `keep` (idênticos). Só `154_agent_configs_subtype_overrides.sql` e `149` precisam ser copiados. As demais já estão no C8.

### src — componentes e hooks ausentes no C8
| Arquivo |
|---------|
| `src/components/content/ContentClientCard.tsx` |
| `src/components/content/ContentClientHeader.tsx` |
| `src/components/content/ContentDashboardSummary.tsx` |
| `src/components/content/ContentNextActionsTable.tsx` |
| `src/components/content/ContentPlannedVsPublishedChart.tsx` |
| `src/components/content/ContentStatusDistributionTable.tsx` |
| `src/components/content/ContentWeekCalendar.tsx` |
| `src/components/settings/ChatAttendanceSection.tsx` |
| `src/hooks/useContentClients.ts` |
| `src/pages/content/ContentClientPage.tsx` |
| `src/pages/content/ContentIndexPage.tsx` |

### supabase/functions
| Arquivo |
|---------|
| `supabase/functions/partner-token-login/index.ts` |

### Raiz / outros
| Arquivo | Obs |
|---------|-----|
| `tsc_err.txt` | Arquivo de debug TypeScript — ignorar na prática |
| `tsc_out.txt` | Idem |
| `tsc_out2.txt` | Idem |
| `tsc_out3.txt` | Idem |
| `tsc_out4.txt` | Idem |

---

## ✅ KEEP — Arquivos mantidos (1368 arquivos)

Esta seção lista apenas os grupos — a lista completa está no JSON.

**Grupos principais:**
- `src/` — ~800 arquivos (C8 é mais recente ou conteúdo idêntico)
- `supabase/migrations/` — ~160 arquivos de migration Supabase
- `migrations/` — migrations 1–149 idênticas ou C8 mais recente
- `migrations/154_agent_channel_configs.sql` — idêntico nos dois repos
- `migrations/155_bot_mode_toggle.sql` — **c8_only, WIP chatbot flow builder**
- `migrations/156_chatbot_flows.sql` — **c8_only, WIP chatbot flow builder**
- `migrations/157_contact_flow_state.sql` — **c8_only, WIP chatbot flow builder**
- `supabase/functions/bot-router/*` — **c8_only, WIP chatbot flow builder (6 arquivos)**
- `public/` — assets públicos (exceto 5 SVGs em FLAG)
- `e2e/` — testes end-to-end
- `scripts/` — scripts de build/deploy
- Arquivos raiz: `package.json`, `vite.config.ts`, `tailwind.config.ts`, etc.

---

## Checklist de execução (para o agente de implementação)

- [ ] 1. Fazer backup / branch de segurança no C8 Control antes de qualquer cópia
- [ ] 2. Copiar os 222 arquivos `copy_crm_to_c8` (excluir os 5 de migrations 150-154 que já existem)
- [ ] 3. Sobrescrever os 19 arquivos `overwrite_with_crm` — revisar diff em `AppSidebar.tsx`, `App.tsx`, `SettingsPage.tsx` antes (podem conflitar com chatbot WIP)
- [ ] 4. Revisar manualmente os 75 arquivos FLAG e decidir qual versão manter
- [ ] 5. Ignorar arquivos `tsc_err.txt`, `tsc_out*.txt` (lixo de debug)
- [ ] 6. Após cópia, rodar `bun install` e `bun run build` para verificar integridade

---

*Fonte de verdade para execução automática: `repo-reconciliation-plan.json` (1684 entradas)*
