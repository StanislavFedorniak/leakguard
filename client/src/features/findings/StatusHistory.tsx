import { useTranslation } from 'react-i18next';
import { PageNavigation } from '@/components/PageNavigation';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useFormat } from '@/hooks/useFormat';
import { useStatusChanges } from './useFindings';

type StatusHistoryProps = {
  findingId: string;
  page: number;
  onPageChange: (page: number) => void;
};

/** Who decided what and why, the newest first. */
export function StatusHistory({ findingId, page, onPageChange }: StatusHistoryProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const { data, isError } = useStatusChanges(findingId, page);

  if (isError) {
    return <Alert>{t('findings.history.unavailable')}</Alert>;
  }
  if (!data) {
    return <Skeleton label={t('findings.history.loading')} />;
  }
  if (data.total === 0) {
    return (
      <EmptyState
        title={t('findings.history.none.title')}
        description={t('findings.history.none.description')}
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <ol aria-label={t('findings.history.title')} className="flex flex-col gap-3">
        {data.items.map(({ id, from, to, changedBy, comment, createdAt }) => (
          <li
            key={id}
            className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={from} label={t(`findings.statuses.${from}`)} />
              <span aria-hidden="true">→</span>
              <StatusBadge status={to} label={t(`findings.statuses.${to}`)} />
            </div>
            <p className="text-sm break-words text-slate-600 dark:text-slate-300">
              {changedBy?.login ?? t('findings.history.system')}
              {' · '}
              <time dateTime={createdAt}>{format.dateTime(createdAt)}</time>
            </p>
            {comment && <p className="break-words whitespace-pre-wrap">{comment}</p>}
          </li>
        ))}
      </ol>
      <PageNavigation page={page} total={data.total} limit={data.limit} onChange={onPageChange} />
    </div>
  );
}
