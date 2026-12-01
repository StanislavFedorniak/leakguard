import { type CustomRuleItem, MAX_CUSTOM_RULES, type RuleSettings } from '@leakguard/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { type Column, DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { useFormat } from '@/hooks/useFormat';
import { RuleEditor } from './RuleEditor';
import { SaveError } from './SaveError';
import { useDeleteCustomRule } from './useRules';

type CustomRulesProps = {
  installationId: string;
  settings: RuleSettings;
};

const NEW = 'new';

export function CustomRules({ installationId, settings }: CustomRulesProps) {
  const { t } = useTranslation();
  const format = useFormat();
  /** The id of the rule that is being edited, or `NEW`. */
  const [editing, setEditing] = useState<string | null>(null);
  const { mutate: remove, isPending, error } = useDeleteCustomRule(installationId);
  const { customRules } = settings;
  const isOwner = settings.role === 'owner';
  const edited = customRules.find(({ id }) => id === editing) ?? null;
  // The edited rule may have been deleted meanwhile.
  const isEditing = isOwner && (editing === NEW || edited !== null);

  const columns: Column<CustomRuleItem>[] = [
    { key: 'name', header: t('ruleSettings.custom.name'), render: ({ name }) => name },
    {
      key: 'pattern',
      header: t('ruleSettings.pattern'),
      render: ({ pattern }) => <code className="text-xs break-all">{pattern}</code>,
    },
    {
      key: 'class',
      header: t('ruleSettings.custom.class'),
      render: ({ credentialClass }) => t(`ruleSettings.custom.classes.${credentialClass}`),
    },
    {
      key: 'confidence',
      header: t('ruleSettings.custom.confidence'),
      render: ({ confidence }) => format.number(confidence),
    },
    {
      key: 'state',
      header: t('ruleSettings.custom.state'),
      render: ({ enabled }) => (
        <Badge tone={enabled ? 'positive' : 'neutral'}>
          {t(enabled ? 'ruleSettings.custom.on' : 'ruleSettings.custom.off')}
        </Badge>
      ),
    },
  ];
  if (isOwner) {
    columns.push({
      key: 'actions',
      header: t('ruleSettings.actions'),
      render: ({ id, name }) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            label={t('ruleSettings.custom.editNamed', { name })}
            onClick={() => setEditing(id)}
          >
            {t('ruleSettings.edit')}
          </Button>
          <ConfirmButton
            labels={{
              action: t('ruleSettings.deleteNamed', { name }),
              confirm: t('ruleSettings.confirmDeleteNamed', { name }),
              cancel: t('ruleSettings.cancel'),
            }}
            texts={{ action: t('ruleSettings.delete'), confirm: t('ruleSettings.confirmDelete') }}
            disabled={isPending}
            onConfirm={() => remove(id)}
          />
        </div>
      ),
    });
  }
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{t('ruleSettings.custom.title')}</h2>
        {isOwner && !isEditing && (
          <Button disabled={customRules.length >= MAX_CUSTOM_RULES} onClick={() => setEditing(NEW)}>
            {t('ruleSettings.custom.add')}
          </Button>
        )}
      </div>
      <SaveError error={error} />
      {isOwner && customRules.length >= MAX_CUSTOM_RULES && (
        <p>{t('ruleSettings.custom.limit', { max: MAX_CUSTOM_RULES })}</p>
      )}
      {isEditing && (
        <RuleEditor
          key={editing}
          installationId={installationId}
          rule={edited}
          onClose={() => setEditing(null)}
        />
      )}
      {customRules.length === 0 ? (
        <EmptyState
          title={t('ruleSettings.custom.none.title')}
          description={t('ruleSettings.custom.none.description')}
        />
      ) : (
        <DataTable
          caption={t('ruleSettings.custom.title')}
          columns={columns}
          rows={customRules}
          rowKey={({ id }) => id}
        />
      )}
    </section>
  );
}
