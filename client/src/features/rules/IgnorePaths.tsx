import { type IgnorePathItem, MAX_IGNORE_PATHS, type RuleSettings } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { type Column, DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { TextLink } from '@/components/ui/TextLink';
import { AddIgnorePath } from './AddIgnorePath';
import { SaveError } from './SaveError';
import { useDeleteIgnorePath } from './useRules';

type IgnorePathsProps = {
  installationId: string;
  settings: RuleSettings;
};

export function IgnorePaths({ installationId, settings }: IgnorePathsProps) {
  const { t } = useTranslation();
  const { mutate: remove, isPending, error } = useDeleteIgnorePath(installationId);
  const { ignorePaths } = settings;
  const isOwner = settings.role === 'owner';

  const columns: Column<IgnorePathItem>[] = [
    {
      key: 'pattern',
      header: t('ruleSettings.pattern'),
      render: ({ pattern }) => <code className="break-all">{pattern}</code>,
    },
    {
      key: 'scope',
      header: t('ruleSettings.ignore.scope'),
      render: ({ repositoryId, repositoryFullName }) =>
        repositoryId === null ? (
          t('ruleSettings.ignore.allRepositories')
        ) : (
          <TextLink to={`/repositories/${repositoryId}`}>{repositoryFullName}</TextLink>
        ),
    },
  ];
  if (isOwner) {
    columns.push({
      key: 'actions',
      header: t('ruleSettings.actions'),
      render: ({ id, pattern }) => (
        <ConfirmButton
          labels={{
            action: t('ruleSettings.deleteNamed', { name: pattern }),
            confirm: t('ruleSettings.confirmDeleteNamed', { name: pattern }),
            cancel: t('ruleSettings.cancel'),
          }}
          texts={{ action: t('ruleSettings.delete'), confirm: t('ruleSettings.confirmDelete') }}
          disabled={isPending}
          onConfirm={() => remove(id)}
        />
      ),
    });
  }
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('ruleSettings.ignore.title')}</h2>
      <p className="text-sm text-slate-600 dark:text-slate-300">{t('ruleSettings.ignore.hint')}</p>
      <SaveError error={error} />
      {ignorePaths.length === 0 ? (
        <EmptyState
          title={t('ruleSettings.ignore.none.title')}
          description={t('ruleSettings.ignore.none.description')}
        />
      ) : (
        <DataTable
          caption={t('ruleSettings.ignore.title')}
          columns={columns}
          rows={ignorePaths}
          rowKey={({ id }) => id}
        />
      )}
      {isOwner &&
        (ignorePaths.length >= MAX_IGNORE_PATHS ? (
          <p>{t('ruleSettings.ignore.limit', { max: MAX_IGNORE_PATHS })}</p>
        ) : (
          <AddIgnorePath installationId={installationId} ignorePaths={ignorePaths} />
        ))}
    </section>
  );
}
