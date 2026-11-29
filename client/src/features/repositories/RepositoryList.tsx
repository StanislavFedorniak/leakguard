import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { Skeleton } from '@/components/ui/Skeleton';
import type { RepositoryFilters } from '@/lib/repository-filters';
import { useRepositories } from './useRepositories';

type RepositoryListProps = {
  filters: RepositoryFilters;
  onPageChange: (page: number) => void;
};

export function RepositoryList({ filters, onPageChange }: RepositoryListProps) {
  const { t } = useTranslation();
  const { data, isError } = useRepositories(filters);

  if (isError) {
    return <Alert>{t('repositories.unavailable')}</Alert>;
  }
  if (!data) {
    return <Skeleton label={t('repositories.loading')} />;
  }
  if (data.total === 0) {
    const filtered = filters.search !== '' || filters.installationId !== '';
    const reason = filtered ? 'nothingFound' : 'noRepositories';
    return (
      <EmptyState
        title={t(`repositories.${reason}.title`)}
        description={t(`repositories.${reason}.description`)}
      />
    );
  }
  const pageCount = Math.ceil(data.total / data.limit);
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label={t('repositories.title')} className="flex flex-col gap-3">
        {data.items.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <a
              href={`https://github.com/${item.fullName}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 basis-full rounded font-medium sm:flex-1 sm:basis-0 break-words text-emerald-700 hover:underline focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none dark:text-emerald-400"
            >
              {item.fullName}
            </a>
            <Badge>{item.defaultBranch}</Badge>
            <Badge tone={item.isPrivate ? 'warning' : 'neutral'}>
              {t(item.isPrivate ? 'repositories.private' : 'repositories.public')}
            </Badge>
          </li>
        ))}
      </ul>
      <Pagination
        // A page beyond the end (an old link) still leads back to the last one.
        page={Math.min(filters.page, pageCount + 1)}
        pageCount={pageCount}
        labels={{
          navigation: t('pagination.navigation'),
          previous: t('pagination.previous'),
          next: t('pagination.next'),
          position: t('pagination.position', { page: filters.page, total: pageCount }),
        }}
        onChange={onPageChange}
      />
    </div>
  );
}
