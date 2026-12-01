import { MAX_IGNORE_PATTERN_LENGTH, validateIgnorePattern } from '@leakguard/detector';
import { type IgnorePathItem, MAX_IGNORE_PATHS } from '@leakguard/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/SelectField';
import { TextField } from '@/components/ui/TextField';
import { useRepositoryOptions } from '@/features/repositories/useRepositories';
import { patternsOf } from '@/lib/ignore-preview';
import { IgnorePreview } from './IgnorePreview';
import { SaveError } from './SaveError';
import { useAddIgnorePath } from './useRules';

type AddIgnorePathProps = {
  installationId: string;
  ignorePaths: readonly IgnorePathItem[];
};

export function AddIgnorePath({ installationId, ignorePaths }: AddIgnorePathProps) {
  const { t } = useTranslation();
  const [pattern, setPattern] = useState('');
  const [repositoryId, setRepositoryId] = useState('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const { data: repositories } = useRepositoryOptions(installationId);
  const { mutate, isPending, error } = useAddIgnorePath(installationId);

  const invalid = validateIgnorePattern(pattern);
  return (
    <form
      aria-label={t('ruleSettings.ignore.new')}
      className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      onSubmit={(event) => {
        event.preventDefault();
        setIsSubmitted(true);
        if (!invalid) {
          mutate(
            { pattern, repositoryId: repositoryId || undefined },
            {
              onSuccess: () => {
                setPattern('');
                setIsSubmitted(false);
              },
            },
          );
        }
      }}
    >
      <h3 className="text-lg font-semibold">{t('ruleSettings.ignore.new')}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          isCode
          label={t('ruleSettings.pattern')}
          hint={t('ruleSettings.ignore.patternHint')}
          error={
            invalid && (isSubmitted || pattern !== '')
              ? t(`ruleSettings.ignore.patternError.${invalid}`)
              : undefined
          }
          value={pattern}
          maxLength={MAX_IGNORE_PATTERN_LENGTH}
          onChange={setPattern}
        />
        <SelectField
          label={t('ruleSettings.ignore.scope')}
          value={repositoryId}
          options={[
            { value: '', label: t('ruleSettings.ignore.allRepositories') },
            ...(repositories?.items ?? []).map(({ id, fullName }) => ({
              value: id,
              label: fullName,
            })),
          ]}
          onChange={setRepositoryId}
        />
      </div>
      <IgnorePreview
        existing={patternsOf(ignorePaths, repositoryId || null)}
        pattern={invalid ? '' : pattern}
      />
      <SaveError
        error={error}
        conflict={t('ruleSettings.ignore.conflict', { max: MAX_IGNORE_PATHS })}
      />
      <div className="flex">
        <Button type="submit" disabled={isPending}>
          {t('ruleSettings.ignore.add')}
        </Button>
      </div>
    </form>
  );
}
