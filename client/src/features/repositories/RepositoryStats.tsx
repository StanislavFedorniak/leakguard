import { type RepositoryDetails, SEVERITIES } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { SeverityBadge } from '@/components/ui/SeverityBadge';
import { StatCard } from '@/components/ui/StatCard';
import { TextLink } from '@/components/ui/TextLink';
import { useFormat } from '@/hooks/useFormat';
import { findingsPath } from '@/lib/finding-filters';

type RepositoryStatsProps = {
  repository: RepositoryDetails;
};

/** Risk index and open findings, the most severe first. */
export function RepositoryStats({ repository }: RepositoryStatsProps) {
  const { t } = useTranslation();
  const format = useFormat();

  return (
    <dl className="grid grid-cols-2 gap-3 *:first:col-span-2 lg:grid-cols-5 lg:*:first:col-span-1">
      <StatCard
        label={t('repository.risk')}
        value={format.risk(repository.risk)}
        hint={t('repository.riskHint')}
      />
      {SEVERITIES.toReversed().map((severity) => (
        <StatCard
          key={severity}
          label={<SeverityBadge severity={severity} label={t(`severity.${severity}`)} />}
          value={format.number(repository.openFindings[severity])}
          hint={
            <TextLink
              to={findingsPath({ repositoryId: repository.id, severities: [severity] })}
              label={t('repository.openFindingsOf', { severity: t(`severity.${severity}`) })}
            >
              {t('repository.openFindings')}
            </TextLink>
          }
        />
      ))}
    </dl>
  );
}
