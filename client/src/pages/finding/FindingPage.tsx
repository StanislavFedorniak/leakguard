import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import { isNotFound } from '@/api/http';
import { LoadError } from '@/components/LoadError';
import { Badge } from '@/components/ui/Badge';
import { SeverityBadge } from '@/components/ui/SeverityBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { TextLink } from '@/components/ui/TextLink';
import { ChangeStatus } from '@/features/findings/ChangeStatus';
import { OccurrenceList } from '@/features/findings/OccurrenceList';
import { RemediationPlan } from '@/features/findings/RemediationPlan';
import { RiskBreakdown } from '@/features/findings/RiskBreakdown';
import { StatusHistory } from '@/features/findings/StatusHistory';
import { useFinding } from '@/features/findings/useFindings';
import { useFormat } from '@/hooks/useFormat';
import { useRuleName } from '@/hooks/useRuleName';
import { findingsPath } from '@/lib/finding-filters';
import { parsePage, withPage } from '@/lib/page-param';

export function FindingPage() {
  const { t } = useTranslation();
  const format = useFormat();
  const ruleName = useRuleName();
  const { findingId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: finding, error } = useFinding(findingId);

  // What was loaded before the access was removed is not shown any longer.
  if (error && (!finding || isNotFound(error))) {
    return <LoadError error={error} message={t('findings.unavailableOne')} />;
  }
  if (!finding) {
    return <Skeleton label={t('findings.loadingOne')} />;
  }
  return (
    <article className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <TextLink to={findingsPath({ repositoryId: finding.repositoryId })}>
          {t('findings.ofRepository', { name: finding.repositoryFullName })}
        </TextLink>
        <h1 className="text-2xl font-bold break-words">{ruleName(finding)}</h1>
        {finding.maskedPreview && (
          <code className="text-lg break-all">{finding.maskedPreview}</code>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={finding.severity} label={t(`severity.${finding.severity}`)} />
          <StatusBadge status={finding.status} label={t(`findings.statuses.${finding.status}`)} />
          <Badge>{t(`findings.kinds.${finding.kind}`)}</Badge>
          <Badge>{t(`findings.places.${finding.onBranch ? 'branch' : 'history'}`)}</Badge>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('findings.seen', {
            first: format.dateTime(finding.firstSeenAt),
            last: format.dateTime(finding.lastSeenAt),
          })}
        </p>
      </div>
      <RiskBreakdown finding={finding} />
      {finding.status === 'open' && <RemediationPlan finding={finding} />}
      <ChangeStatus key={finding.id} finding={finding} />
      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('findings.occurrences.title')}</h2>
        <OccurrenceList
          finding={finding}
          page={parsePage(params, 'places')}
          onPageChange={(page) => setParams(withPage(params, 'places', page))}
        />
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('findings.history.title')}</h2>
        <StatusHistory
          findingId={finding.id}
          page={parsePage(params, 'history')}
          onPageChange={(page) => setParams(withPage(params, 'history', page))}
        />
      </section>
    </article>
  );
}
