/**
 * App.tsx - Maestr.IA CRM (agência)
 *
 * Rotas públicas:
 *   /booking/:slug         -> agendamento público (sem login)
 *   /form/:slug/:formSlug  -> formulário de leads público (sem login)
 *   /vagas/*               -> recrutamento público
 *   /oauth/callback        -> OAuth callback (Google, Meta)
 *
 * Rotas internas (admin — equipe da agência):
 *   /admin/login           -> login do time interno
 *   /                      -> Dashboard interno
 *   /kanban                -> CRM / Kanban
 *   /clients               -> Clientes
 *   /financial             -> Financeiro
 *   /flow-builder          -> Flow Builder
 *   ...demais rotas do admin
 *
 * Rotas Meta App Review (admin-authenticated):
 *   /meta-review           -> Central de permissões
 *   /meta-review/*         -> Demos por permissão
 */

import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/contexts/AuthContext";
import { UserPreferencesProvider } from "@/contexts/UserPreferencesContext";
import { PendingAuthProvider } from "@/contexts/PendingAuthContext";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { ModuleGuard } from "@/components/auth/ModuleGuard";
import { TimeclockGuard } from "@/components/auth/TimeclockGuard";
import { AppLayout } from "@/components/layout/AppLayout";
import { DynamicFavicon } from "@/components/layout/DynamicFavicon";
import { DynamicTitle } from "@/components/layout/DynamicTitle";

// ÔöÇÔöÇ Auth / Account ÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇ
import { LoginPage } from "@/pages/LoginPage";
import { CompleteRegistrationPage } from "@/pages/CompleteRegistrationPage";
import { SetPasswordPage } from "@/pages/SetPasswordPage";
import { ProfileSetupPage } from "@/pages/ProfileSetupPage";
import { EditCollaboratorPage } from "@/pages/EditCollaboratorPage";
import MyProfilePage from "@/pages/MyProfilePage";
import NotFound from "@/pages/NotFound";
import BookingPage from "@/pages/BookingPage";
import { OAuthCallbackPage } from "@/pages/OAuthCallbackPage";

// ÔöÇÔöÇ Admin pages (eager ÔÇö used by AppLayout shell) ÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇ
import { DashboardPage }      from "@/pages/DashboardPage";
import { LeadsKanbanPage }    from "@/pages/LeadsKanbanPage";
import ClientsPage            from "@/pages/ClientsPage";
import IntegrationsPage       from "@/pages/IntegrationsPage";
import FinancialPage          from "@/pages/FinancialPage";
import Agenda                 from "@/pages/Agenda";
import ProjectsPage           from "@/pages/ProjectsPage";
import { ProjectDetailsPage } from "@/pages/ProjectDetailsPage";
import GoalsPage              from "@/pages/GoalsPage";
import WhatsApp               from "@/pages/WhatsApp";
import TeamPage               from "@/pages/TeamPage";
import Avaliacao360Page       from "@/pages/Avaliacao360Page";
import CampaignReports        from "@/pages/CampaignReports";
import GeneralReports         from "@/pages/GeneralReports";
import { SalesDashboardPage } from "@/pages/SalesDashboardPage";
import AuditPage              from "@/pages/AuditPage";
import ReportsPage            from "@/pages/ReportsPage";
import { SettingsPage }       from "@/pages/SettingsPage";
import { C8ControlPage }      from "@/pages/C8ControlPage";
import AuthorizationsPage     from "@/pages/AuthorizationsPage";
import SuppliersModulePage    from "@/pages/SuppliersModulePage";
import PropostasPage          from "@/pages/PropostasPage";
import { TimeClockPunchPage } from "@/pages/TimeClockPunchPage";
import { TimeClockLockedPage } from "@/pages/TimeClockLockedPage";
import { TimeclockEntryPage } from "@/pages/TimeclockEntryPage";
import { PublicVagasRouter }  from "@/router/PublicVagasRouter";

// ÔöÇÔöÇ Admin pages (lazy) ÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇ
const PropostaEditorPage     = lazy(() => import("@/pages/PropostaEditorPage"));
const PropostaWizardPage     = lazy(() => import("@/pages/PropostaWizardPage"));
const PropostaDetalhesPage   = lazy(() => import("@/pages/PropostaDetalhesPage"));
const ContractTemplatePage   = lazy(() => import("@/pages/ContractTemplatePage"));
const ComercialDashboardPage = lazy(() => import("@/pages/ComercialDashboardPage"));
const FlowBuilderPage        = lazy(() => import("@/pages/FlowBuilderPage"));

// ÔöÇÔöÇ Admin ÔÇö Content Operations ÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇ
const ContentItensPage        = lazy(() => import("@/pages/content/ContentItensPage").then(m => ({ default: m.ContentItensPage })));
const ContentItemDetailPage   = lazy(() => import("@/pages/content/ContentItemDetailPage").then(m => ({ default: m.ContentItemDetailPage })));
const ContentCampanhasPage    = lazy(() => import("@/pages/content/ContentCampanhasPage").then(m => ({ default: m.ContentCampanhasPage })));
const ContentPlanejamentoPage = lazy(() => import("@/pages/content/ContentPlanejamentoPage").then(m => ({ default: m.ContentPlanejamentoPage })));
const ContentBriefingPage     = lazy(() => import("@/pages/content/ContentBriefingPage").then(m => ({ default: m.ContentBriefingPage })));
const ContentEntregaveisPage  = lazy(() => import("@/pages/content/ContentEntregaveisPage").then(m => ({ default: m.ContentEntregaveisPage })));
const ContentParceirosPage    = lazy(() => import("@/pages/content/ContentParceirosPage").then(m => ({ default: m.ContentParceirosPage })));
const ContentIndexPage        = lazy(() => import("@/pages/content/ContentIndexPage").then(m => ({ default: m.ContentIndexPage })));
const ContentClientPage       = lazy(() => import("@/pages/content/ContentClientPage").then(m => ({ default: m.ContentClientPage })));

// ── Public pages (lazy) ───────────────────────────────────────────────────────
const BookingActionPage = lazy(() => import("@/pages/BookingActionPage").then(m => ({ default: m.BookingActionPage })));
const LeadFormPage      = lazy(() => import("@/pages/LeadFormPage").then(m => ({ default: m.LeadFormPage })));
const PixelTestPage     = lazy(() => import("@/pages/PixelTestPage"));

// ── Admin set-password recovery ───────────────────────────────────────────────
// (SetPasswordPage is already imported eagerly above — reused for /redefine-senha)
// ── Meta App Review ───────────────────────────────────────────────────────────
const MetaReviewIndexPage        = lazy(() => import("@/pages/meta-review/MetaReviewIndexPage").then(m => ({ default: m.MetaReviewIndexPage })));
const FacebookLoginDemoPage      = lazy(() => import("@/pages/meta-review/facebook/FacebookLoginDemoPage").then(m => ({ default: m.FacebookLoginDemoPage })));
const FacebookPagesHubPage       = lazy(() => import("@/pages/meta-review/facebook/FacebookPagesHubPage").then(m => ({ default: m.FacebookPagesHubPage })));
const PagesShowListPage          = lazy(() => import("@/pages/meta-review/facebook/PagesShowListPage").then(m => ({ default: m.PagesShowListPage })));
const PagesReadEngagementPage    = lazy(() => import("@/pages/meta-review/facebook/PagesReadEngagementPage").then(m => ({ default: m.PagesReadEngagementPage })));
const PagesReadUserContentPage   = lazy(() => import("@/pages/meta-review/facebook/PagesReadUserContentPage").then(m => ({ default: m.PagesReadUserContentPage })));
const PagesManageMetadataPage    = lazy(() => import("@/pages/meta-review/facebook/PagesManageMetadataPage").then(m => ({ default: m.PagesManageMetadataPage })));
const PagesManageEngagementPage  = lazy(() => import("@/pages/meta-review/facebook/PagesManageEngagementPage").then(m => ({ default: m.PagesManageEngagementPage })));
const PagesMessagingPage         = lazy(() => import("@/pages/meta-review/facebook/PagesMessagingPage").then(m => ({ default: m.PagesMessagingPage })));
// ÔöÇÔöÇ Meta App Review ÔÇö Instagram (Fase B) ÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇ
const InstagramFacebookLoginHubPage  = lazy(() => import("@/pages/meta-review/instagram/InstagramFacebookLoginHubPage").then(m => ({ default: m.InstagramFacebookLoginHubPage })));
const InstagramBasicPage             = lazy(() => import("@/pages/meta-review/instagram/InstagramBasicPage").then(m => ({ default: m.InstagramBasicPage })));
const InstagramManageCommentsPage    = lazy(() => import("@/pages/meta-review/instagram/InstagramManageCommentsPage").then(m => ({ default: m.InstagramManageCommentsPage })));
const InstagramManageMessagesPage    = lazy(() => import("@/pages/meta-review/instagram/InstagramManageMessagesPage").then(m => ({ default: m.InstagramManageMessagesPage })));
const InstagramLoginHubPage          = lazy(() => import("@/pages/meta-review/instagram/InstagramLoginHubPage").then(m => ({ default: m.InstagramLoginHubPage })));
const InstagramBusinessBasicPage     = lazy(() => import("@/pages/meta-review/instagram/InstagramBusinessBasicPage").then(m => ({ default: m.InstagramBusinessBasicPage })));
const InstagramBusinessMessagesPage  = lazy(() => import("@/pages/meta-review/instagram/InstagramBusinessMessagesPage").then(m => ({ default: m.InstagramBusinessMessagesPage })));
const InstagramBusinessCommentsPage  = lazy(() => import("@/pages/meta-review/instagram/InstagramBusinessCommentsPage").then(m => ({ default: m.InstagramBusinessCommentsPage })));
// ÔöÇÔöÇ Meta App Review ÔÇö Fase C ÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇ
const WhatsAppReviewHubPage  = lazy(() => import("@/pages/meta-review/whatsapp/WhatsAppReviewHubPage").then(m => ({ default: m.WhatsAppReviewHubPage })));
const WhatsAppManagementPage = lazy(() => import("@/pages/meta-review/whatsapp/WhatsAppManagementPage").then(m => ({ default: m.WhatsAppManagementPage })));
const WhatsAppMessagingPage  = lazy(() => import("@/pages/meta-review/whatsapp/WhatsAppMessagingPage").then(m => ({ default: m.WhatsAppMessagingPage })));
const HumanAgentPage         = lazy(() => import("@/pages/meta-review/human-agent/HumanAgentPage").then(m => ({ default: m.HumanAgentPage })));
const AnalyticsAdsPage       = lazy(() => import("@/pages/meta-review/analytics/AnalyticsAdsPage").then(m => ({ default: m.AnalyticsAdsPage })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
});

function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-screen bg-[#0F172A]">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#7C3AED] border-t-transparent" />
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <PendingAuthProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <DynamicFavicon />
              <DynamicTitle />
              <UserPreferencesProvider>
                <Routes>

                  {/* ── Admin Login ── */}
                  <Route path="/admin/login" element={<LoginPage />} />
                  {/* Redirect /login → /admin/login para compatibilidade */}
                  <Route path="/login" element={<Navigate to="/admin/login" replace />} />
                  <Route path="/complete-registration" element={<CompleteRegistrationPage />} />
                  <Route path="/set-password" element={<SetPasswordPage />} />
                  <Route path="/redefine-senha" element={<SetPasswordPage />} />
                  <Route path="/profile-setup" element={<ProtectedRoute><ProfileSetupPage /></ProtectedRoute>} />

                  {/* ÔöÇÔöÇ Timeclock ÔöÇÔöÇ */}
                  <Route path="/timeclock/entry"  element={<ProtectedRoute><TimeclockEntryPage /></ProtectedRoute>} />
                  <Route path="/timeclock/locked" element={<ProtectedRoute><TimeClockLockedPage /></ProtectedRoute>} />

                  {/* ÔöÇÔöÇ Admin Shell (AppLayout) ÔöÇÔöÇ */}
                  <Route element={<ProtectedRoute><TimeclockGuard><AppLayout /></TimeclockGuard></ProtectedRoute>}>
                    <Route path="/timeclock/punch" element={<TimeClockPunchPage />} />
                    <Route path="/team/me"         element={<MyProfilePage />} />
                    <Route element={<ModuleGuard />}>
                      <Route path="/"                    element={<DashboardPage />} />
                      <Route path="/performance"         element={<Navigate to="/?tab=performance" replace />} />
                      <Route path="/kanban"              element={<LeadsKanbanPage />} />
                      <Route path="/leads"               element={<Navigate to="/kanban" replace />} />
                      <Route path="/listas"              element={<Navigate to="/kanban?tab=listas" replace />} />
                      <Route path="/leads-pending"       element={<Navigate to="/kanban?tab=pendentes" replace />} />
                      <Route path="/closers-performance" element={<Navigate to="/kanban?tab=performance" replace />} />
                      <Route path="/clients"             element={<ClientsPage />} />
                      <Route path="/clients/:clientId"   element={<ClientsPage />} />
                      <Route path="/integrations"        element={<IntegrationsPage />} />
                      <Route path="/suppliers"           element={<SuppliersModulePage />} />
                      <Route path="/financial"           element={<FinancialPage />} />
                      <Route path="/agenda"              element={<Agenda />} />
                      <Route path="/projects"            element={<ProjectsPage />} />
                      <Route path="/projects/:projectId" element={<ProjectDetailsPage />} />
                      <Route path="/goals"               element={<GoalsPage />} />
                      <Route path="/whatsapp"            element={<WhatsApp />} />
                      <Route path="/meetings"            element={<Navigate to="/" replace />} />
                      <Route path="/team"                element={<TeamPage />} />
                      <Route path="/team/360"            element={<Avaliacao360Page />} />
                      <Route path="/team/edit/:id"       element={<EditCollaboratorPage />} />
                      <Route path="/team/employees/:profileId" element={<TeamPage />} />
                      <Route path="/campaign-reports"    element={<CampaignReports />} />
                      <Route path="/general-reports"     element={<GeneralReports />} />
                      <Route path="/reports"             element={<ReportsPage />} />
                      <Route path="/sales-analytics"     element={<SalesDashboardPage />} />
                      <Route path="/audit"               element={<AuditPage />} />
                      <Route path="/fiscal"              element={<Navigate to="/financial?tab=nfse" replace />} />
                      <Route path="/recruitment"         element={<Navigate to="/team" replace />} />
                      <Route path="/authorizations"      element={<AuthorizationsPage />} />
                      <Route path="/c8control"           element={<C8ControlPage />} />
                      <Route path="/settings"            element={<SettingsPage />} />
                      {/* ÔöÇÔöÇ Flow Builder ÔöÇÔöÇ */}
                      <Route path="/flow-builder"        element={<Suspense fallback={<PageLoader />}><FlowBuilderPage /></Suspense>} />
                      {/* ÔöÇÔöÇ Comercial ÔöÇÔöÇ */}
                      <Route path="/comercial/propostas"        element={<PropostasPage />} />
                      <Route path="/comercial/propostas/nova"   element={<Suspense fallback={<PageLoader />}><PropostaWizardPage /></Suspense>} />
                      <Route path="/comercial/propostas/:id"    element={<Suspense fallback={<PageLoader />}><PropostaEditorPage /></Suspense>} />
                      <Route path="/comercial/propostas/:id/detalhes" element={<Suspense fallback={<PageLoader />}><PropostaDetalhesPage /></Suspense>} />
                      <Route path="/comercial/dashboard"        element={<Suspense fallback={<PageLoader />}><ComercialDashboardPage /></Suspense>} />
                      <Route path="/comercial/configuracoes/contratos" element={<Suspense fallback={<PageLoader />}><ContractTemplatePage /></Suspense>} />
                      {/* ÔöÇÔöÇ Content Operations (admin) ÔöÇÔöÇ */}
                      <Route path="/content"                   element={<Suspense fallback={<PageLoader />}><ContentIndexPage /></Suspense>} />
                      <Route path="/content/cliente/:clientId" element={<Suspense fallback={<PageLoader />}><ContentClientPage /></Suspense>} />
                      <Route path="/content/itens"             element={<Suspense fallback={<PageLoader />}><ContentItensPage /></Suspense>} />
                      <Route path="/content/itens/:itemId"     element={<Suspense fallback={<PageLoader />}><ContentItemDetailPage /></Suspense>} />
                      <Route path="/content/campanhas"         element={<Suspense fallback={<PageLoader />}><ContentCampanhasPage /></Suspense>} />
                      <Route path="/content/planejamento"      element={<Suspense fallback={<PageLoader />}><ContentPlanejamentoPage /></Suspense>} />
                      <Route path="/content/briefing"          element={<Suspense fallback={<PageLoader />}><ContentBriefingPage /></Suspense>} />
                      <Route path="/content/entregaveis"       element={<Suspense fallback={<PageLoader />}><ContentEntregaveisPage /></Suspense>} />
                      <Route path="/content/parceiros"         element={<Suspense fallback={<PageLoader />}><ContentParceirosPage /></Suspense>} />
                      {/* ── Meta App Review (admin-authenticated) ── */}
                      <Route path="/meta-review"                                element={<Suspense fallback={<PageLoader />}><MetaReviewIndexPage /></Suspense>} />
                      <Route path="/meta-review/facebook-login"                 element={<Suspense fallback={<PageLoader />}><FacebookLoginDemoPage /></Suspense>} />
                      <Route path="/meta-review/facebook"                       element={<Suspense fallback={<PageLoader />}><FacebookPagesHubPage /></Suspense>} />
                      <Route path="/meta-review/pages-show-list"                element={<Suspense fallback={<PageLoader />}><PagesShowListPage /></Suspense>} />
                      <Route path="/meta-review/pages-read-engagement"          element={<Suspense fallback={<PageLoader />}><PagesReadEngagementPage /></Suspense>} />
                      <Route path="/meta-review/pages-read-user-content"        element={<Suspense fallback={<PageLoader />}><PagesReadUserContentPage /></Suspense>} />
                      <Route path="/meta-review/pages-manage-metadata"          element={<Suspense fallback={<PageLoader />}><PagesManageMetadataPage /></Suspense>} />
                      <Route path="/meta-review/pages-manage-engagement"        element={<Suspense fallback={<PageLoader />}><PagesManageEngagementPage /></Suspense>} />
                      <Route path="/meta-review/pages-messaging"                element={<Suspense fallback={<PageLoader />}><PagesMessagingPage /></Suspense>} />
                      <Route path="/meta-review/instagram-facebook-login"                   element={<Suspense fallback={<PageLoader />}><InstagramFacebookLoginHubPage /></Suspense>} />
                      <Route path="/meta-review/instagram-facebook-login/basic"             element={<Suspense fallback={<PageLoader />}><InstagramBasicPage /></Suspense>} />
                      <Route path="/meta-review/instagram-facebook-login/comments"          element={<Suspense fallback={<PageLoader />}><InstagramManageCommentsPage /></Suspense>} />
                      <Route path="/meta-review/instagram-facebook-login/messages"          element={<Suspense fallback={<PageLoader />}><InstagramManageMessagesPage /></Suspense>} />
                      <Route path="/meta-review/instagram-login"                            element={<Suspense fallback={<PageLoader />}><InstagramLoginHubPage /></Suspense>} />
                      <Route path="/meta-review/instagram-login/basic"                      element={<Suspense fallback={<PageLoader />}><InstagramBusinessBasicPage /></Suspense>} />
                      <Route path="/meta-review/instagram-login/messages"                   element={<Suspense fallback={<PageLoader />}><InstagramBusinessMessagesPage /></Suspense>} />
                      <Route path="/meta-review/instagram-login/comments"                   element={<Suspense fallback={<PageLoader />}><InstagramBusinessCommentsPage /></Suspense>} />
                      <Route path="/meta-review/whatsapp"            element={<Suspense fallback={<PageLoader />}><WhatsAppReviewHubPage /></Suspense>} />
                      <Route path="/meta-review/whatsapp/management" element={<Suspense fallback={<PageLoader />}><WhatsAppManagementPage /></Suspense>} />
                      <Route path="/meta-review/whatsapp/messaging"  element={<Suspense fallback={<PageLoader />}><WhatsAppMessagingPage /></Suspense>} />
                      <Route path="/meta-review/human-agent"         element={<Suspense fallback={<PageLoader />}><HumanAgentPage /></Suspense>} />
                      <Route path="/meta-review/analytics-ads"       element={<Suspense fallback={<PageLoader />}><AnalyticsAdsPage /></Suspense>} />
                    </Route>
                  </Route>

                  {/* ── Rotas públicas sem autenticação ── */}
                  <Route path="/booking/:slug"                   element={<BookingPage />} />
                  <Route path="/booking/:slug/action/:token"     element={<Suspense fallback={<PageLoader />}><BookingActionPage /></Suspense>} />
                  <Route path="/form/:slug/:formSlug"            element={<Suspense fallback={<PageLoader />}><LeadFormPage /></Suspense>} />
                  <Route path="/pixel-test/:slug"                element={<Suspense fallback={<PageLoader />}><PixelTestPage /></Suspense>} />
                  <Route path="/oauth/callback"                  element={<OAuthCallbackPage />} />
                  <Route path="/vagas/*"                         element={<PublicVagasRouter />} />

                  {/* ── Fallback ── */}
                  <Route path="*" element={<NotFound />} />

                </Routes>
              </UserPreferencesProvider>
            </BrowserRouter>
          </TooltipProvider>
        </PendingAuthProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
