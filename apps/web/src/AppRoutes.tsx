import { Route, Routes } from 'react-router';
import { RequireAuth, RequirePermission } from './auth/guards';
import { AppLayout } from './layout/AppLayout';
import { AuditPage } from './pages/admin/AuditPage';
import { UserCreatePage } from './pages/admin/UserCreatePage';
import { UserDetailPage } from './pages/admin/UserDetailPage';
import { UsersPage } from './pages/admin/UsersPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { MfaEnrollPage } from './pages/auth/MfaEnrollPage';
import { MfaVerifyPage } from './pages/auth/MfaVerifyPage';
import { ProfilePage } from './pages/auth/ProfilePage';
import { SetPasswordPage } from './pages/auth/SetPasswordPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';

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
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
