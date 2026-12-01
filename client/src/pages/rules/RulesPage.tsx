import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { isNotFound } from '@/api/http';
import { LoadError } from '@/components/LoadError';
import { Badge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/Skeleton';
import { TextLink } from '@/components/ui/TextLink';
import { useInstallations } from '@/features/repositories/useRepositories';
import { BuiltinRules } from '@/features/rules/BuiltinRules';
import { CustomRules } from '@/features/rules/CustomRules';
import { IgnorePaths } from '@/features/rules/IgnorePaths';
import { OutdatedNotice } from '@/features/rules/OutdatedNotice';
import { useRules } from '@/features/rules/useRules';

export function RulesPage() {
  const { t } = useTranslation();
  const { installationId = '' } = useParams();
  const { data: settings, error } = useRules(installationId);
  const { data: installations } = useInstallations();
  const account = installations?.items.find(({ id }) => id === installationId);

  // What was loaded before the access was removed is not shown any longer.
  if (error && (!settings || isNotFound(error))) {
    return <LoadError error={error} message={t('ruleSettings.unavailable')} />;
  }
  if (!settings) {
    return <Skeleton label={t('ruleSettings.loading')} />;
  }
  return (
    <article key={installationId} className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <TextLink to="/repositories">{t('repository.back')}</TextLink>
        <h1 className="text-2xl font-bold break-words">
          {account
            ? t('ruleSettings.titleOf', { name: account.accountLogin })
            : t('ruleSettings.title')}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={settings.role === 'owner' ? 'positive' : 'neutral'}>
            {t(`installations.role.${settings.role}`)}
          </Badge>
          {settings.role !== 'owner' && (
            <span className="text-sm">{t('ruleSettings.readOnly')}</span>
          )}
        </div>
      </div>
      <OutdatedNotice installationId={installationId} settings={settings} />
      <BuiltinRules installationId={installationId} settings={settings} />
      <CustomRules installationId={installationId} settings={settings} />
      <IgnorePaths installationId={installationId} settings={settings} />
    </article>
  );
}
