import { useTranslation } from 'react-i18next';
import { PageNavigation } from '@/components/PageNavigation';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useFormat } from '@/hooks/useFormat';
import { type FindingFilters, isNarrowed } from '@/lib/finding-filters';
import { FindingsTable } from './FindingsTable';
import { useFindings } from './useFindings';

type FindingListProps = {
  filters: FindingFilters;
  onPageChange: (page: number) => void;
};

export function FindingList({ filters, onPageChange }: FindingListProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const { data, isError } = useFindings(filters);

  if (isError) {
    return <Alert>{t('findings.unavailable')}</Alert>;
  }
  if (!data) {
    return <Skeleton label={t('findings.loading')} />;
  }
  if (data.total === 0) {
    const reason = isNarrowed(filters) ? 'nothingFound' : 'none';
    return (
      <EmptyState
        title={t(`findings.${reason}.title`)}
        description={t(`findings.${reason}.description`)}
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t('findings.total', { total: format.number(data.total) })}
      </p>
      <FindingsTable findings={data.items} />
      <PageNavigation
        page={filters.page}
        total={data.total}
        limit={data.limit}
        onChange={onPageChange}
      />
    </div>
  );
}
