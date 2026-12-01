import type { FindingSummary } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { type Column, DataTable } from '@/components/ui/DataTable';
import { SeverityBadge } from '@/components/ui/SeverityBadge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { TextLink } from '@/components/ui/TextLink';
import { useFormat } from '@/hooks/useFormat';
import { useRuleName } from '@/hooks/useRuleName';
import { FindingPlace } from './FindingPlace';

type FindingsTableProps = {
  findings: readonly FindingSummary[];
};

export function FindingsTable({ findings }: FindingsTableProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const ruleName = useRuleName();

  const columns: Column<FindingSummary>[] = [
    {
      key: 'finding',
      header: t('findings.finding'),
      render: (finding) => (
        <>
          <TextLink to={`/findings/${finding.id}`}>{ruleName(finding)}</TextLink>
          {finding.maskedPreview && (
            <code className="block text-xs break-all">{finding.maskedPreview}</code>
          )}
        </>
      ),
    },
    {
      key: 'severity',
      header: t('findings.severity'),
      render: ({ severity }) => (
        <SeverityBadge severity={severity} label={t(`severity.${severity}`)} />
      ),
    },
    { key: 'risk', header: t('findings.risk.title'), render: ({ risk }) => format.risk(risk) },
    {
      key: 'status',
      header: t('findings.status'),
      render: ({ status }) => (
        <StatusBadge status={status} label={t(`findings.statuses.${status}`)} />
      ),
    },
    {
      key: 'place',
      header: t('findings.place'),
      render: ({ kind, location, repositoryFullName, onBranch }) => (
        <>
          <span className="block font-medium break-all">{repositoryFullName}</span>
          {location && <FindingPlace kind={kind} location={location} />}
          {!onBranch && (
            <span className="block text-xs text-slate-600 dark:text-slate-400">
              {t('findings.places.history')}
            </span>
          )}
        </>
      ),
    },
    {
      key: 'firstSeenAt',
      header: t('findings.firstSeenAt'),
      render: ({ firstSeenAt }) => (
        <time dateTime={firstSeenAt}>{format.dateTime(firstSeenAt)}</time>
      ),
    },
  ];
  return (
    <DataTable
      caption={t('findings.title')}
      columns={columns}
      rows={findings}
      rowKey={({ id }) => id}
    />
  );
}
