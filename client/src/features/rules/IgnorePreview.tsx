import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/Badge';
import { TextArea } from '@/components/ui/TextArea';
import { previewIgnore } from '@/lib/ignore-preview';
import { MAX_SAMPLE_LENGTH } from '@/lib/rule-preview';
import { IGNORE_TONES } from '@/lib/tones';

type IgnorePreviewProps = {
  existing: readonly string[];
  pattern: string;
};

/** What the pattern does to sample paths, computed in the browser. */
export function IgnorePreview({ existing, pattern }: IgnorePreviewProps) {
  const { t } = useTranslation();
  const [sample, setSample] = useState('');
  const results = previewIgnore(existing, pattern, sample);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <TextArea
        isCode
        label={t('ruleSettings.ignore.sample')}
        hint={t('ruleSettings.ignore.sampleHint')}
        value={sample}
        maxLength={MAX_SAMPLE_LENGTH}
        onChange={setSample}
      />
      {results.length > 0 && (
        <ul aria-label={t('ruleSettings.preview.title')} className="flex flex-col gap-2 text-sm">
          {results.map(({ path, outcome }) => (
            <li key={path} className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 break-all">{path}</code>
              <Badge tone={IGNORE_TONES[outcome]}>
                {t(`ruleSettings.ignore.outcome.${outcome}`)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
