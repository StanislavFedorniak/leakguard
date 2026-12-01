import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import { LoadError } from '@/components/LoadError';
import { Badge } from '@/components/ui/Badge';
import { ExternalLink } from '@/components/ui/ExternalLink';
import { Skeleton } from '@/components/ui/Skeleton';
import { TextLink } from '@/components/ui/TextLink';
import { RepositoryStats } from '@/features/repositories/RepositoryStats';
import { useRepository } from '@/features/repositories/useRepository';
import { ScanHistory } from '@/features/scans/ScanHistory';
import { StartScan } from '@/features/scans/StartScan';
import { useRefreshWhenDone, useScans } from '@/features/scans/useScans';
import { repositoryUrl } from '@/lib/github-urls';
import { parsePage } from '@/lib/page-param';
import { activeScanIds } from '@/lib/poll-delay';

export function RepositoryPage() {
  const { t } = useTranslation();
  const { repositoryId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const page = parsePage(params);
  const { data: repository, error } = useRepository(repositoryId);
  const scans = useScans(repositoryId, page);

  const known = [repository?.lastScan, ...(scans.data?.items ?? [])];
  // Only a full scan prevents another one.
  const isScanning = activeScanIds(known).some((id) => id === repository?.lastScan?.id);
  useRefreshWhenDone(repositoryId, known);

  if (!repository) {
    return error ? (
      <LoadError error={error} message={t('repository.unavailable')} />
    ) : (
      <Skeleton label={t('repository.loading')} />
    );
  }
  return (
    <article className="flex flex-col gap-6">
      <TextLink to="/repositories">{t('repository.back')}</TextLink>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-bold break-words">{repository.fullName}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge>{repository.defaultBranch}</Badge>
            <Badge tone={repository.isPrivate ? 'warning' : 'neutral'}>
              {t(repository.isPrivate ? 'repositories.private' : 'repositories.public')}
            </Badge>
            <Badge tone={repository.role === 'owner' ? 'positive' : 'neutral'}>
              {t(`installations.role.${repository.role}`)}
            </Badge>
            <ExternalLink href={repositoryUrl(repository.fullName)}>
              {t('github.open')}
            </ExternalLink>
            <TextLink to={`/installations/${repository.installationId}/rules`}>
              {t('ruleSettings.title')}
            </TextLink>
          </div>
        </div>
        <StartScan
          key={repositoryId}
          repositoryId={repositoryId}
          isOwner={repository.role === 'owner'}
          isScanning={isScanning}
        />
      </div>
      <RepositoryStats repository={repository} />
      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{t('scans.title')}</h2>
        {scans.data && (
          <ScanHistory
            scans={scans.data}
            page={page}
            onPageChange={(next) => setParams(next > 1 ? { page: String(next) } : {})}
          />
        )}
        {!scans.data && scans.error && (
          <LoadError error={scans.error} message={t('scans.unavailable')} />
        )}
        {!scans.data && !scans.error && <Skeleton label={t('scans.loading')} />}
      </section>
    </article>
  );
}
