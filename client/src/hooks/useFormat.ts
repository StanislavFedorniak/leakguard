import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDateTime, formatDuration, formatNumber, formatRisk } from '@/lib/format';

/** Formatters in the current language. */
export function useFormat() {
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language;

  return useMemo(
    () => ({
      dateTime: (iso: string) => formatDateTime(iso, language),
      number: (value: number) => formatNumber(value, language),
      risk: (value: number) => formatRisk(value, language),
      duration: (ms: number) => formatDuration(ms, language),
    }),
    [language],
  );
}
