import { DEFAULT_MIN_SCORE } from '@leakguard/detector';
import type { SaveCustomRule } from '@leakguard/shared';
import { useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SeverityBadge } from '@/components/ui/SeverityBadge';
import { TextArea } from '@/components/ui/TextArea';
import { TextField } from '@/components/ui/TextField';
import { useFormat } from '@/hooks/useFormat';
import { MAX_SAMPLE_LENGTH, previewRule, toSegments } from '@/lib/rule-preview';

type RulePreviewProps = {
  rule: SaveCustomRule;
};

const DEFAULT_PATH = 'src/config.ts';

/** Runs the rule on a sample in the browser; the sample is sent nowhere. */
export function RulePreview({ rule }: RulePreviewProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const [path, setPath] = useState(DEFAULT_PATH);
  const [sample, setSample] = useState('');

  // The sample and the result must belong together, so they are deferred as one value.
  const key = useDeferredValue(JSON.stringify({ rule, path, sample }));
  const { text, preview } = useMemo(() => {
    const input: { rule: SaveCustomRule; path: string; sample: string } = JSON.parse(key);
    return { text: input.sample, preview: previewRule(input.rule, input.path, input.sample) };
  }, [key]);

  return (
    <fieldset className="flex min-w-0 flex-col gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
      <legend className="sr-only">{t('ruleSettings.preview.title')}</legend>
      <h4 className="font-medium">{t('ruleSettings.preview.title')}</h4>
      <TextArea
        isCode
        label={t('ruleSettings.preview.sample')}
        hint={t('ruleSettings.preview.local')}
        value={sample}
        maxLength={MAX_SAMPLE_LENGTH}
        onChange={setSample}
      />
      <TextField
        isCode
        label={t('ruleSettings.preview.path')}
        hint={t('ruleSettings.preview.pathHint')}
        value={path}
        maxLength={256}
        onChange={setPath}
      />
      {preview && text !== '' && (
        <div aria-live="polite" className="flex min-w-0 flex-col gap-3">
          {preview.isIgnored && <span>{t('ruleSettings.preview.ignored')}</span>}
          {preview.isIncomplete && <span>{t('ruleSettings.preview.incomplete')}</span>}
          {!preview.isIgnored && preview.matches.length === 0 && (
            <span>{t('ruleSettings.preview.none')}</span>
          )}
          {preview.matches.length > 0 && (
            <>
              <code className="block max-h-60 overflow-auto rounded-md bg-slate-100 p-3 text-sm break-all whitespace-pre-wrap dark:bg-slate-800">
                {toSegments(text, preview.matches).map(({ start, text: part, match }) =>
                  match ? (
                    <mark
                      key={start}
                      className={
                        match.isReported
                          ? 'rounded bg-emerald-200 dark:bg-emerald-800 dark:text-white'
                          : 'rounded bg-slate-300 dark:bg-slate-600 dark:text-white'
                      }
                    >
                      {part}
                    </mark>
                  ) : (
                    <span key={start}>{part}</span>
                  ),
                )}
              </code>
              <ul className="flex flex-col gap-2 text-sm">
                {preview.matches.map((match) => (
                  <li key={match.start} className="flex flex-wrap items-center gap-2">
                    <span>
                      {t(
                        match.isReported
                          ? 'ruleSettings.preview.reported'
                          : 'ruleSettings.preview.tooLow',
                        {
                          line: match.line,
                          score: format.number(match.score),
                          min: format.number(DEFAULT_MIN_SCORE),
                        },
                      )}
                    </span>
                    {match.isReported && (
                      <SeverityBadge
                        severity={match.severity}
                        label={t(`severity.${match.severity}`)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </fieldset>
  );
}
