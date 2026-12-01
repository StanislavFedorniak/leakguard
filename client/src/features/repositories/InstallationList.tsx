import type { InstallationSummary } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/Badge';
import { TextLink } from '@/components/ui/TextLink';

type InstallationListProps = {
  installations: readonly InstallationSummary[];
};

/** Accounts the app is installed on, with the role of the user. */
export function InstallationList({ installations }: InstallationListProps) {
  const { t } = useTranslation();

  return (
    <ul aria-label={t('installations.title')} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {installations.map((item) => (
        <li
          key={item.id}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <span
            className="min-w-0 basis-full truncate font-medium sm:flex-1 sm:basis-0"
            title={item.accountLogin}
          >
            {item.accountLogin}
          </span>
          <Badge>{t(`installations.type.${item.accountType}`)}</Badge>
          <Badge tone={item.role === 'owner' ? 'positive' : 'neutral'}>
            {t(`installations.role.${item.role}`)}
          </Badge>
          {item.suspended && <Badge tone="warning">{t('installations.suspended')}</Badge>}
          {!item.suspended && (
            <TextLink
              to={`/installations/${item.id}/rules`}
              label={t('ruleSettings.titleOf', { name: item.accountLogin })}
            >
              {t('ruleSettings.title')}
            </TextLink>
          )}
          {item.syncing && <Badge tone="warning">{t('installations.syncing')}</Badge>}
        </li>
      ))}
    </ul>
  );
}
