import type { RuleSettings } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { SaveError } from './SaveError';
import { useSetBuiltinRule } from './useRules';

type BuiltinRulesProps = {
  installationId: string;
  settings: RuleSettings;
};

const GROUPS = ['secrets', 'files'] as const;

export function BuiltinRules({ installationId, settings }: BuiltinRulesProps) {
  const { t } = useTranslation();
  const { mutate, isPending, variables, error } = useSetBuiltinRule(installationId);

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('ruleSettings.builtin.title')}</h2>
      <p className="text-sm text-slate-600 dark:text-slate-300">{t('ruleSettings.builtin.hint')}</p>
      <SaveError error={error} />
      {GROUPS.map((group) => (
        <fieldset key={group} className="flex flex-col gap-3">
          <legend className="mb-2 font-medium">{t(`ruleSettings.builtin.${group}`)}</legend>
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {settings.builtinRules
              // Rules that check configuration files have no category.
              .filter(({ category }) => (category === null) === (group === 'files'))
              .map(({ id, enabled }) => (
                <li key={id}>
                  <Checkbox
                    label={t(`rules.${id}`, { defaultValue: id })}
                    checked={enabled}
                    disabled={settings.role !== 'owner' || (isPending && variables.id === id)}
                    onChange={(next) => mutate({ id, enabled: next })}
                  />
                </li>
              ))}
          </ul>
        </fieldset>
      ))}
    </section>
  );
}
