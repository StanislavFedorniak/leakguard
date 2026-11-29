import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { LOGIN_URL } from '@/api/auth';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { LinkButton } from '@/components/ui/LinkButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { InstallationList } from '@/features/repositories/InstallationList';
import { RepositoryFilterBar } from '@/features/repositories/RepositoryFilterBar';
import { RepositoryList } from '@/features/repositories/RepositoryList';
import { useInstallations } from '@/features/repositories/useRepositories';
import { changeFilters, parseFilters, toSearchParams } from '@/lib/repository-filters';

export function RepositoriesPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const filters = parseFilters(params);
  const { data, isError } = useInstallations();

  const change = (next: Partial<typeof filters>) =>
    setParams(toSearchParams(changeFilters(filters, next)));

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold">{t('repositories.title')}</h1>
        {data && data.items.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {/* The GitHub token is not stored, so fresh access needs another pass through GitHub. */}
            <a
              href={LOGIN_URL}
              className="rounded text-emerald-700 underline focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none dark:text-emerald-400"
            >
              {t('installations.refresh')}
            </a>
            <LinkButton href={data.installUrl}>{t('installations.configure')}</LinkButton>
          </div>
        )}
      </div>
      {isError && <Alert>{t('installations.unavailable')}</Alert>}
      {!data && !isError && <Skeleton label={t('repositories.loading')} />}
      {data?.items.length === 0 && (
        <EmptyState
          title={t('installations.none.title')}
          description={t('installations.none.description')}
          action={<LinkButton href={data.installUrl}>{t('installations.install')}</LinkButton>}
        />
      )}
      {data && data.items.length > 0 && (
        <>
          <InstallationList installations={data.items} />
          <RepositoryFilterBar filters={filters} installations={data.items} onChange={change} />
          <RepositoryList filters={filters} onPageChange={(page) => change({ page })} />
        </>
      )}
    </section>
  );
}
