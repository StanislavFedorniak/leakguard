import { LOGIN_ERRORS } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { Navigate, useSearchParams } from 'react-router';
import { LOGIN_URL } from '@/api/auth';
import { Alert } from '@/components/ui/Alert';
import { LinkButton } from '@/components/ui/LinkButton';
import { useCurrentUser } from '@/features/auth/useAuth';

export function LoginPage() {
  const { t } = useTranslation();
  const { data: user } = useCurrentUser();
  const [params] = useSearchParams();
  // Anyone can craft the URL, so only known codes are shown.
  const error = LOGIN_ERRORS.find((code) => code === params.get('error'));

  // A failed refresh of the access leaves the user signed in, and the reason must be visible.
  if (user && !error) {
    return <Navigate to="/repositories" replace />;
  }
  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-5">
      <h1 className="text-2xl font-bold">{t('login.title')}</h1>
      {error && <Alert>{t(`login.error.${error}`)}</Alert>}
      <p className="text-slate-600 dark:text-slate-300">{t('login.permissions')}</p>
      <LinkButton href={LOGIN_URL}>{t('auth.signInWithGitHub')}</LinkButton>
    </section>
  );
}
