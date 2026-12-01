import type { RuleSettings } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useFormat } from '@/hooks/useFormat';
import { SaveError } from './SaveError';
import { useRefreshAfterRescan, useStartRescans } from './useRules';

type OutdatedNoticeProps = {
  installationId: string;
  settings: RuleSettings;
};

/** Says that results are older than the rules, and lets an owner scan again. */
export function OutdatedNotice({ installationId, settings }: OutdatedNoticeProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const { mutate, isPending, error } = useStartRescans(installationId);
  const { total, scanning } = settings.outdated;
  useRefreshAfterRescan(settings.outdated);

  if (total === 0) {
    return <output>{t('ruleSettings.outdated.none')}</output>;
  }
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950">
      <output>
        {t('ruleSettings.outdated.total', { total: format.number(total) })}{' '}
        {scanning > 0 && t('ruleSettings.outdated.scanning', { scanning: format.number(scanning) })}
      </output>
      <p className="text-sm text-slate-700 dark:text-slate-300">
        {t('ruleSettings.outdated.hint')}
      </p>
      {settings.role === 'owner' && (
        <div className="flex flex-col gap-3 sm:items-start">
          <Button disabled={isPending || scanning >= total} onClick={() => mutate(undefined)}>
            {t('ruleSettings.outdated.rescan')}
          </Button>
          <SaveError error={error} />
        </div>
      )}
    </div>
  );
}
