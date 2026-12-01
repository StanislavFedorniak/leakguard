import { MAX_CUSTOM_PATTERN_LENGTH } from '@leakguard/detector';
import {
  CREDENTIAL_CLASSES,
  CUSTOM_RULE_NAME_MAX_LENGTH,
  type CustomRuleItem,
  MAX_CUSTOM_RULES,
} from '@leakguard/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { RangeField } from '@/components/ui/RangeField';
import { SelectField } from '@/components/ui/SelectField';
import { TextField } from '@/components/ui/TextField';
import { useFormat } from '@/hooks/useFormat';
import { checkRule, EMPTY_DRAFT, type RuleDraft, toDraft, toRule } from '@/lib/rule-draft';
import { RulePreview } from './RulePreview';
import { SaveError } from './SaveError';
import { useSaveCustomRule } from './useRules';

type RuleEditorProps = {
  installationId: string;
  /** Null: a new rule. */
  rule: CustomRuleItem | null;
  onClose: () => void;
};

const KEYWORDS_MAX_LENGTH = 1000;

export function RuleEditor({ installationId, rule, onClose }: RuleEditorProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const [draft, setDraft] = useState<RuleDraft>(() => (rule ? toDraft(rule) : EMPTY_DRAFT));
  const [isSubmitted, setIsSubmitted] = useState(false);
  const { mutate, isPending, error } = useSaveCustomRule(installationId);

  const change = (next: Partial<RuleDraft>) => setDraft((current) => ({ ...current, ...next }));
  const value = toRule(draft);
  const errors = checkRule(value);
  const title = rule
    ? t('ruleSettings.custom.editNamed', { name: rule.name })
    : t('ruleSettings.custom.new');
  return (
    <form
      aria-label={title}
      className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      onSubmit={(event) => {
        event.preventDefault();
        setIsSubmitted(true);
        if (Object.keys(errors).length === 0) {
          mutate({ id: rule?.id ?? null, rule: value }, { onSuccess: onClose });
        }
      }}
    >
      <h3 className="text-lg font-semibold break-words">{title}</h3>
      <div className="grid gap-4 lg:grid-cols-2">
        <TextField
          label={t('ruleSettings.custom.name')}
          error={
            isSubmitted && errors.name
              ? t(`ruleSettings.custom.nameError.${errors.name}`)
              : undefined
          }
          value={draft.name}
          maxLength={CUSTOM_RULE_NAME_MAX_LENGTH}
          onChange={(name) => change({ name })}
        />
        <SelectField
          label={t('ruleSettings.custom.class')}
          value={draft.credentialClass}
          options={CREDENTIAL_CLASSES.map((item) => ({
            value: item,
            label: t(`ruleSettings.custom.classes.${item}`),
          }))}
          onChange={(credentialClass) => change({ credentialClass })}
        />
        <TextField
          isCode
          label={t('ruleSettings.pattern')}
          hint={t('ruleSettings.custom.patternHint')}
          error={
            errors.pattern && (isSubmitted || draft.pattern !== '')
              ? t(`ruleSettings.custom.patternError.${errors.pattern}`)
              : undefined
          }
          value={draft.pattern}
          maxLength={MAX_CUSTOM_PATTERN_LENGTH}
          onChange={(pattern) => change({ pattern })}
        />
        <TextField
          isCode
          label={t('ruleSettings.custom.keywords')}
          hint={t('ruleSettings.custom.keywordsHint')}
          error={errors.keywords && t(`ruleSettings.custom.keywordsError.${errors.keywords}`)}
          value={draft.keywords}
          maxLength={KEYWORDS_MAX_LENGTH}
          onChange={(keywords) => change({ keywords })}
        />
        <RangeField
          label={t('ruleSettings.custom.confidence')}
          hint={t('ruleSettings.custom.confidenceHint')}
          value={draft.confidence}
          text={format.number(draft.confidence)}
          min={0}
          max={1}
          step={0.01}
          onChange={(confidence) => change({ confidence })}
        />
        <div className="flex flex-col gap-2">
          <Checkbox
            label={t('ruleSettings.custom.caseInsensitive')}
            checked={draft.caseInsensitive}
            onChange={(caseInsensitive) => change({ caseInsensitive })}
          />
          <Checkbox
            label={t('ruleSettings.custom.enabled')}
            checked={draft.enabled}
            onChange={(enabled) => change({ enabled })}
          />
        </div>
      </div>
      <RulePreview rule={value} />
      <SaveError
        error={error}
        conflict={t('ruleSettings.custom.conflict', { max: MAX_CUSTOM_RULES })}
      />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" disabled={isPending}>
          {t('ruleSettings.save')}
        </Button>
        <Button variant="secondary" disabled={isPending} onClick={onClose}>
          {t('ruleSettings.cancel')}
        </Button>
      </div>
    </form>
  );
}
