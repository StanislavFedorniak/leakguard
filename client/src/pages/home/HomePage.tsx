import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { LOGIN_URL } from '@/api/auth';
import { LinkButton } from '@/components/ui/LinkButton';
import { useCurrentUser } from '@/features/auth/useAuth';
import { HealthPanel } from '@/features/health/HealthPanel';

export function HomePage() {
  const { t } = useTranslation();
  const { data: user } = useCurrentUser();

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold sm:text-4xl">{t('app.name')}</h1>
        <p className="max-w-2xl text-slate-600 sm:text-lg dark:text-slate-300">
          {t('app.tagline')}
        </p>
        {user === null && (
          <div>
            <LinkButton href={LOGIN_URL}>{t('auth.signInWithGitHub')}</LinkButton>
          </div>
        )}
        {user && (
          <Link
            to="/repositories"
            className="self-start rounded text-emerald-700 underline focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none dark:text-emerald-400"
          >
            {t('repositories.open')}
          </Link>
        )}
      </section>
      <HealthPanel />
    </div>
  );
}
