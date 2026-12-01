import { SCAN_ERROR_CODES } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { LoadError } from '@/components/LoadError';
import { Alert } from '@/components/ui/Alert';
import { ExternalLink } from '@/components/ui/ExternalLink';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { TextLink } from '@/components/ui/TextLink';
import { useRepository } from '@/features/repositories/useRepository';
import { ScanStats } from '@/features/scans/ScanStats';
import { useRefreshWhenDone, useScan } from '@/features/scans/useScans';
import { useFormat } from '@/hooks/useFormat';
import { findingsPath } from '@/lib/finding-filters';
import { commitUrl } from '@/lib/github-urls';
import { isActive } from '@/lib/poll-delay';

export function ScanPage() {
  const { t } = useTranslation();
  const format = useFormat();
  const { scanId = '' } = useParams();
  const { data: scan, error } = useScan(scanId);
  const { data: repository } = useRepository(scan?.repositoryId);
  useRefreshWhenDone(scan?.repositoryId, [scan]);

  if (!scan) {
    return error ? (
      <LoadError error={error} message={t('scans.unavailable')} />
    ) : (
      <Skeleton label={t('scans.loading')} />
    );
  }
  const errorCode = SCAN_ERROR_CODES.find((code) => code === scan.errorCode) ?? 'internal_error';
  return (
    <article className="flex flex-col gap-6">
      <TextLink to={`/repositories/${scan.repositoryId}`}>
        {repository?.fullName ?? t('scans.backToRepository')}
      </TextLink>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">{t(`scans.types.${scan.type}`)}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StatusBadge status={scan.status} label={t(`scans.statuses.${scan.status}`)} />
          <time dateTime={scan.createdAt}>{format.dateTime(scan.createdAt)}</time>
          {scan.headSha && repository && (
            <ExternalLink href={commitUrl(repository.fullName, scan.headSha)}>
              {t('github.commit', { sha: scan.headSha.slice(0, 7) })}
            </ExternalLink>
          )}
        </div>
      </div>
      {isActive(scan) && <output>{t('scans.inProgress')}</output>}
      {scan.status === 'failed' && <Alert>{t(`scans.errors.${errorCode}`)}</Alert>}
      {scan.status === 'completed' && (
        <>
          <ScanStats scan={scan} />
          <TextLink to={findingsPath({ repositoryId: scan.repositoryId, sort: 'newest' })}>
            {t('scans.openFindings')}
          </TextLink>
        </>
      )}
    </article>
  );
}
