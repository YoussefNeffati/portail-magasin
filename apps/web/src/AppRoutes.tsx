import { Navigate, Route, Routes } from 'react-router';
import { RequireAuth, RequirePermission } from './auth/guards';
import { AppLayout } from './layout/AppLayout';
import { AuditPage } from './pages/admin/AuditPage';
import { FinanceSettingsPage } from './pages/admin/FinanceSettingsPage';
import { HrSettingsPage, PersonRightsPage } from './pages/admin/HrSettingsPage';
import { LegalSettingsPage } from './pages/admin/LegalSettingsPage';
import { InterventionSettingsPage } from './pages/admin/InterventionSettingsPage';
import { UserCreatePage } from './pages/admin/UserCreatePage';
import { UserDetailPage } from './pages/admin/UserDetailPage';
import { UsersPage } from './pages/admin/UsersPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { MfaEnrollPage } from './pages/auth/MfaEnrollPage';
import { MfaVerifyPage } from './pages/auth/MfaVerifyPage';
import { ProfilePage } from './pages/auth/ProfilePage';
import { SetPasswordPage } from './pages/auth/SetPasswordPage';
import { AuditModelPage } from './pages/finance/AuditModelPage';
import { AuditPage as FinanceAuditPage } from './pages/finance/AuditPage';
import { AuditsPage, AuditStatsPage } from './pages/finance/AuditsPage';
import {
  DiscrepanciesPage,
  DiscrepancyDetailPage,
  DiscrepancyStatsPage,
} from './pages/finance/DiscrepanciesPage';
import { DiscrepancyCreatePage } from './pages/finance/DiscrepancyCreatePage';
import { FinanceHome } from './pages/finance/FinanceHome';
import { SafeFundDetailPage, SafeFundsPage } from './pages/finance/SafeFundsPage';
import { HomePage } from './pages/HomePage';
import {
  LegalAnalyticsPage,
  LegalCasePage,
  LegalCasesPage,
  MyLegalCasePage,
  MyLegalCasesPage,
} from './pages/legal/LegalCasesPage';
import { LegalDeclarePage } from './pages/legal/LegalDeclarePage';
import { LegalHome } from './pages/legal/LegalNav';
import { SafetyActionsPage } from './pages/legal/SafetyActionsPage';
import { HrHome } from './pages/hr/HrHome';
import {
  HrStatsPage,
  InspectionCreatePage,
  InspectionDetailPage,
  InspectionsPage,
} from './pages/hr/InspectionsPage';
import { SanctionCreatePage } from './pages/hr/SanctionCreatePage';
import { SanctionPage, SanctionsPage, SanctionStatusesPage } from './pages/hr/SanctionsPage';
import { InterventionCreatePage } from './pages/interventions/InterventionCreatePage';
import { InterventionDetailPage } from './pages/interventions/InterventionDetailPage';
import { InterventionsPage } from './pages/interventions/InterventionsPage';
import { InterventionStatsPage } from './pages/interventions/InterventionStatsPage';
import { EquipmentPage } from './pages/referentials/EquipmentPage';
import { ImportPage } from './pages/referentials/ImportPage';
import { PeoplePage } from './pages/referentials/PeoplePage';
import { PersonCreatePage, PersonDetailPage } from './pages/referentials/PersonDetailPage';
import { ProviderCreatePage, ProviderDetailPage } from './pages/referentials/ProviderFormPage';
import { ProvidersPage } from './pages/referentials/ProvidersPage';
import { StoreCreatePage, StoreDetailPage } from './pages/referentials/StoreDetailPage';
import { StoresPage } from './pages/referentials/StoresPage';
import { ContactsPage } from './pages/contents/ContactsPage';
import { ContentEditorPage, ContentsPage, ContentViewPage } from './pages/contents/ContentPages';
import { DocumentsPage } from './pages/contents/DocumentsPage';
import { TrainingsPage } from './pages/contents/TrainingsPage';
import { NotificationPreferencesPage } from './pages/pilotage/NotificationPreferencesPage';
import { CalendarPage, DashboardPage } from './pages/pilotage/PilotagePages';
import { SearchPage } from './pages/pilotage/Search';
import { NotFoundPage } from './pages/NotFoundPage';
import { MySuiviPage } from './pages/home/MySuiviPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="connexion" element={<LoginPage />} />
        <Route path="connexion/code" element={<MfaVerifyPage />} />
        <Route path="securite/double-authentification" element={<MfaEnrollPage />} />
        <Route path="activation" element={<SetPasswordPage mode="activation" />} />
        <Route path="mot-de-passe-oublie" element={<ForgotPasswordPage />} />
        <Route path="reinitialisation" element={<SetPasswordPage mode="reset" />} />

        <Route
          index
          element={
            <RequireAuth>
              <HomePage />
            </RequireAuth>
          }
        />
        <Route
          path="profil"
          element={
            <RequireAuth>
              <ProfilePage />
            </RequireAuth>
          }
        />
        <Route
          path="admin/utilisateurs"
          element={
            <RequireAuth>
              <RequirePermission permissions={['users.manage', 'users.manage.limited']}>
                <UsersPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="admin/utilisateurs/nouveau"
          element={
            <RequireAuth>
              <RequirePermission permissions={['users.manage', 'users.manage.limited']}>
                <UserCreatePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="admin/utilisateurs/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['users.manage', 'users.manage.limited']}>
                <UserDetailPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="admin/journal"
          element={
            <RequireAuth>
              <RequirePermission permissions={['admin']}>
                <AuditPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route path="referentiels" element={<Navigate to="/referentiels/magasins" replace />} />
        <Route
          path="referentiels/magasins"
          element={
            <RequireAuth>
              <StoresPage />
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/magasins/nouveau"
          element={
            <RequireAuth>
              <RequirePermission permissions={['admin']}>
                <StoreCreatePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/magasins/:id"
          element={
            <RequireAuth>
              <StoreDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/organigramme"
          element={
            <RequireAuth>
              <PeoplePage />
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/organigramme/nouveau"
          element={
            <RequireAuth>
              <RequirePermission permissions={['org.edit']}>
                <PersonCreatePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/organigramme/:id"
          element={
            <RequireAuth>
              <PersonDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/prestataires"
          element={
            <RequireAuth>
              <RequirePermission permissions={['presta.edit', 'di.view']}>
                <ProvidersPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/prestataires/nouveau"
          element={
            <RequireAuth>
              <RequirePermission permissions={['presta.edit']}>
                <ProviderCreatePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/prestataires/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['presta.edit', 'di.view']}>
                <ProviderDetailPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/inventaire"
          element={
            <RequireAuth>
              <RequirePermission permissions={['inv.view']}>
                <EquipmentPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="referentiels/import"
          element={
            <RequireAuth>
              <RequirePermission
                permissions={[
                  'admin',
                  'org.edit',
                  'presta.edit',
                  'inv.edit',
                  'finance.safefund.edit',
                  'users.manage',
                ]}
              >
                <ImportPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="interventions"
          element={
            <RequireAuth>
              <RequirePermission permissions={['di.view', 'di.own', 'track']}>
                <InterventionsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="interventions/nouvelle"
          element={
            <RequireAuth>
              <RequirePermission permissions={['di.create']}>
                <InterventionCreatePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="interventions/panne-bloquante"
          element={
            <RequireAuth>
              <RequirePermission permissions={['di.create']}>
                <InterventionCreatePage blocking />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="interventions/analyses"
          element={
            <RequireAuth>
              <RequirePermission permissions={['stats']}>
                <InterventionStatsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="interventions/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['di.view', 'di.own', 'track']}>
                <InterventionDetailPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="admin/parametres/interventions"
          element={
            <RequireAuth>
              <RequirePermission permissions={['admin']}>
                <InterventionSettingsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance"
          element={
            <RequireAuth>
              <RequirePermission
                permissions={[
                  'finance.discrepancy.view',
                  'finance.discrepancy.create',
                  'finance.safefund.view',
                  'finance.audit.view',
                ]}
              >
                <FinanceHome />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/ecarts"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.discrepancy.view']}>
                <DiscrepanciesPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/ecarts/nouveau"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.discrepancy.create']}>
                <DiscrepancyCreatePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/ecarts/statistiques"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.discrepancy.view']}>
                <DiscrepancyStatsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/ecarts/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.discrepancy.view']}>
                <DiscrepancyDetailPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/fonds"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.safefund.view']}>
                <SafeFundsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/fonds/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.safefund.view']}>
                <SafeFundDetailPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/audits"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.audit.view']}>
                <AuditsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/audits/statistiques"
          element={
            <RequireAuth>
              <RequirePermission permissions={['stats']}>
                <AuditStatsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/audits/modele"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.audit.model.edit']}>
                <AuditModelPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="finance/audits/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['finance.audit.view']}>
                <FinanceAuditPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="admin/parametres/finance"
          element={
            <RequireAuth>
              <RequirePermission permissions={['admin']}>
                <FinanceSettingsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh"
          element={
            <RequireAuth>
              <RequirePermission
                permissions={[
                  'hr.sanction.create',
                  'hr.sanction.view',
                  'hr.sanction.process',
                  'hr.sanction.stats',
                  'hr.inspection.declare',
                  'hr.inspection.view',
                  'hr.inspection.process',
                ]}
              >
                <HrHome />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh/sanctions"
          element={
            <RequireAuth>
              <RequirePermission permissions={['hr.sanction.view', 'hr.sanction.process']}>
                <SanctionsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh/sanctions/statuts"
          element={
            <RequireAuth>
              <RequirePermission permissions={['hr.sanction.create']}>
                <SanctionStatusesPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh/sanctions/nouvelle"
          element={
            <RequireAuth>
              <RequirePermission permissions={['hr.sanction.create']}>
                <SanctionCreatePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh/sanctions/:id"
          element={
            <RequireAuth>
              <RequirePermission
                permissions={['hr.sanction.create', 'hr.sanction.view', 'hr.sanction.process']}
              >
                <SanctionPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh/inspections"
          element={
            <RequireAuth>
              <RequirePermission permissions={['hr.inspection.view', 'hr.inspection.process']}>
                <InspectionsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh/inspections/nouvelle"
          element={
            <RequireAuth>
              <RequirePermission permissions={['hr.inspection.declare']}>
                <InspectionCreatePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh/inspections/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['hr.inspection.view', 'hr.inspection.process']}>
                <InspectionDetailPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="rh/statistiques"
          element={
            <RequireAuth>
              <RequirePermission permissions={['hr.sanction.stats']}>
                <HrStatsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="admin/parametres/rh"
          element={
            <RequireAuth>
              <RequirePermission permissions={['admin']}>
                <HrSettingsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="admin/rh/droits"
          element={
            <RequireAuth>
              <RequirePermission permissions={['admin']}>
                <PersonRightsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="juridique"
          element={
            <RequireAuth>
              <RequirePermission
                permissions={['legal.declare', 'legal.view', 'legal.edit', 'legal.analytics']}
              >
                <LegalHome />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="juridique/declarer"
          element={
            <RequireAuth>
              <RequirePermission permissions={['legal.declare']}>
                <LegalDeclarePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="juridique/mes-declarations"
          element={
            <RequireAuth>
              <RequirePermission permissions={['legal.declare']}>
                <MyLegalCasesPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="juridique/mes-declarations/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['legal.declare']}>
                <MyLegalCasePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="juridique/dossiers"
          element={
            <RequireAuth>
              <RequirePermission permissions={['legal.view', 'legal.edit']}>
                <LegalCasesPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="juridique/dossiers/:id"
          element={
            <RequireAuth>
              <RequirePermission permissions={['legal.view', 'legal.edit']}>
                <LegalCasePage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="juridique/analyses"
          element={
            <RequireAuth>
              <RequirePermission permissions={['legal.analytics']}>
                <LegalAnalyticsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="juridique/commission-securite"
          element={
            <RequireAuth>
              <RequirePermission permissions={['legal.declare', 'legal.view', 'legal.edit']}>
                <SafetyActionsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="admin/parametres/juridique"
          element={
            <RequireAuth>
              <RequirePermission permissions={['admin']}>
                <LegalSettingsPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="contenus"
          element={
            <RequireAuth>
              <ContentsPage />
            </RequireAuth>
          }
        />
        <Route
          path="contenus/nouveau"
          element={
            <RequireAuth>
              <RequirePermission permissions={['content.edit']}>
                <ContentEditorPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="contenus/:space/:slug"
          element={
            <RequireAuth>
              <ContentViewPage />
            </RequireAuth>
          }
        />
        <Route
          path="contenus/:space/:slug/modifier"
          element={
            <RequireAuth>
              <RequirePermission permissions={['content.edit']}>
                <ContentEditorPage />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route
          path="documentation"
          element={
            <RequireAuth>
              <DocumentsPage />
            </RequireAuth>
          }
        />
        <Route
          path="formations"
          element={
            <RequireAuth>
              <TrainingsPage />
            </RequireAuth>
          }
        />
        <Route
          path="contacts-utiles"
          element={
            <RequireAuth>
              <ContactsPage />
            </RequireAuth>
          }
        />
        <Route
          path="recherche"
          element={
            <RequireAuth>
              <SearchPage />
            </RequireAuth>
          }
        />
        <Route
          path="mes-suivis"
          element={
            <RequireAuth>
              <MySuiviPage />
            </RequireAuth>
          }
        />
        <Route
          path="calendrier"
          element={
            <RequireAuth>
              <CalendarPage />
            </RequireAuth>
          }
        />
        <Route
          path="tableau-de-bord"
          element={
            <RequireAuth>
              <DashboardPage />
            </RequireAuth>
          }
        />
        <Route
          path="profil/notifications"
          element={
            <RequireAuth>
              <NotificationPreferencesPage />
            </RequireAuth>
          }
        />
        <Route
          path="admin/parametres/notifications"
          element={
            <RequireAuth>
              <RequirePermission permissions={['admin']}>
                <NotificationPreferencesPage admin />
              </RequirePermission>
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
