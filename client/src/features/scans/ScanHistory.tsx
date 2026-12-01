import type { Page, ScanSummary } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { PageNavigation } from '@/components/PageNavigation';
import { type Column, DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { TextLink } from '@/components/ui/TextLink';
import { useFormat } from '@/hooks/useFormat';
import { scanDurationMs } from '@/lib/scan-duration';

type ScanHistoryProps = {
  scans: Page<ScanSummary>;
  page: number;
  onPageChange: (page: number) => void;
};

export function ScanHistory({ scans, page, onPageChange }: ScanHistoryProps) {
  const { t } = useTranslation();
  const format = useFormat();

  if (scans.total === 0) {
    return <EmptyState title={t('scans.none.title')} description={t('scans.none.description')} />;
  }
  const columns: Column<ScanSummary>[] = [
    {
      key: 'createdAt',
      header: t('scans.createdAt'),
      render: (scan) => (
        <TextLink to={`/scans/${scan.id}`}>
          <time dateTime={scan.createdAt}>{format.dateTime(scan.createdAt)}</time>
        </TextLink>
      ),
    },
    { key: 'type', header: t('scans.type'), render: (scan) => t(`scans.types.${scan.type}`) },
    {
      key: 'status',
      header: t('scans.status'),
      render: (scan) => (
        <StatusBadge status={scan.status} label={t(`scans.statuses.${scan.status}`)} />
      ),
    },
    {
      key: 'duration',
      header: t('scans.duration'),
      render: (scan) => {
        const duration = scanDurationMs(scan);
        return duration === null ? '—' : format.duration(duration);
      },
    },
    {
      key: 'newFindings',
      header: t('scans.newFindings'),
      render: (scan) => (scan.status === 'completed' ? format.number(scan.newFindings) : '—'),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <DataTable
        caption={t('scans.title')}
        columns={columns}
        rows={scans.items}
        rowKey={({ id }) => id}
      />
      <PageNavigation page={page} total={scans.total} limit={scans.limit} onChange={onPageChange} />
    </div>
  );
}
