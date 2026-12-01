import type { FindingSummary } from '@leakguard/shared';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

/** Name of a rule in the current language. The id of a custom rule is a UUID and says nothing. */
export function useRuleName() {
  const { t } = useTranslation();

  return useCallback(
    ({ ruleId, category }: Pick<FindingSummary, 'ruleId' | 'category'>): string =>
      category === 'custom'
        ? t('findings.customRule')
        : t(`rules.${ruleId}`, { defaultValue: ruleId }),
    [t],
  );
}
