import type { FindingDetails, FindingOccurrenceItem } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { PageNavigation } from '@/components/PageNavigation';
import { Alert } from '@/components/ui/Alert';
import { type Column, DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { ExternalLink } from '@/components/ui/ExternalLink';
import { SeverityBadge } from '@/components/ui/SeverityBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import { commitUrl, findingUrl } from '@/lib/github-urls';
import { FindingPlace } from './FindingPlace';
import { useOccurrences } from './useFindings';

type OccurrenceListProps = {
  finding: FindingDetails;
  page: number;
  onPageChange: (page: number) => void;
};

export function OccurrenceList({ finding, page, onPageChange }: OccurrenceListProps) {
  const { t } = useTranslation();
  const { data, isError } = useOccurrences(finding.id, page);
  const { kind, repositoryFullName } = finding;

  if (isError) {
    return <Alert>{t('findings.occurrences.unavailable')}</Alert>;
  }
  if (!data) {
    return <Skeleton label={t('findings.occurrences.loading')} />;
  }
  if (data.total === 0) {
    return (
      <EmptyState
        title={t('findings.occurrences.none.title')}
        description={t('findings.occurrences.none.description')}
      />
    );
  }
  const columns: Column<FindingOccurrenceItem>[] = [
    {
      key: 'place',
      header: t('findings.place'),
      render: (occurrence) => {
        const place = <FindingPlace kind={kind} location={occurrence} />;
        const url = findingUrl(kind, repositoryFullName, occurrence);
        return url ? <ExternalLink href={url}>{place}</ExternalLink> : place;
      },
    },
    {
      key: 'source',
      header: t('findings.occurrences.source'),
      render: ({ source }) => t(`findings.occurrences.sources.${source}`),
    },
    {
      key: 'commit',
      header: t('findings.occurrences.commit'),
      render: ({ commitSha }) => (
        <ExternalLink href={commitUrl(repositoryFullName, commitSha)}>
          <code>{commitSha.slice(0, 7)}</code>
        </ExternalLink>
      ),
    },
    {
      key: 'severity',
      header: t('findings.severity'),
      render: ({ severity }) => (
        <SeverityBadge severity={severity} label={t(`severity.${severity}`)} />
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <DataTable
        caption={t('findings.occurrences.title')}
        columns={columns}
        rows={data.items}
        rowKey={({ id }) => id}
      />
      <PageNavigation page={page} total={data.total} limit={data.limit} onChange={onPageChange} />
    </div>
  );
}
