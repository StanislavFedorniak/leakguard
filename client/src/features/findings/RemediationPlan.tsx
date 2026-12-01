import type { FindingDetails } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/Badge';
import { remediationPlan } from '@/lib/remediation';
import { PRIORITY_TONES } from '@/lib/tones';

type RemediationPlanProps = {
  finding: FindingDetails;
};

export function RemediationPlan({ finding }: RemediationPlanProps) {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('remediation.title')}</h2>
      <ol className="flex list-decimal flex-col gap-3 pl-6">
        {remediationPlan(finding).map(({ code, variant, priority }) => {
          const key = variant ? `remediation.revoke.${variant}` : `remediation.steps.${code}`;
          return (
            <li key={code}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium">{t(`${key}.title`)}</h3>
                <Badge tone={PRIORITY_TONES[priority]}>
                  {t(`remediation.priority.${priority}`)}
                </Badge>
              </div>
              <p className="break-words text-slate-600 dark:text-slate-300">
                {t(`${key}.description`)}
              </p>
              {code === 'add-gitignore' && finding.suggestions.length > 0 && (
                <pre className="mt-2 rounded-md bg-slate-100 p-3 text-sm break-all whitespace-pre-wrap dark:bg-slate-800">
                  {finding.suggestions.join('\n')}
                </pre>
              )}
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(finding.kind === 'gitignore' ? 'remediation.afterGitignore' : 'remediation.after')}
      </p>
    </section>
  );
}
