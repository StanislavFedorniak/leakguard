import { useTranslation } from 'react-i18next';
import { Navigate, Outlet } from 'react-router';
import { Alert } from '@/components/ui/Alert';
import { useCurrentUser } from './useAuth';

/**
 * Route wrapper for signed-in users. Only a convenience of the interface:
 * the server checks the session on every request.
 */
export function RequireAuth() {
  const { t } = useTranslation();
  const { data: user, isError } = useCurrentUser();

  if (user) {
    return <Outlet />;
  }
  if (user === null) {
    return <Navigate to="/login" replace />;
  }
  if (isError) {
    return <Alert>{t('auth.unavailable')}</Alert>;
  }
  return <output>{t('auth.checking')}</output>;
}
