import type { FindingDetails } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { StatCard } from '@/components/ui/StatCard';
import { useFormat } from '@/hooks/useFormat';

type RiskBreakdownProps = {
  finding: FindingDetails;
};

const FACTORS = ['impact', 'visibility', 'exposure'] as const;

/** The index and the three factors it is the product of. */
export function RiskBreakdown({ finding }: RiskBreakdownProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const { risk, riskFactors, score } = finding;

  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label={t('findings.risk.title')}
          value={format.risk(risk)}
          hint={t('findings.risk.hint')}
        />
        {FACTORS.map((factor) => (
          <StatCard
            key={factor}
            label={t(`findings.risk.${factor}`)}
            value={format.number(riskFactors[factor])}
            hint={t(`findings.risk.${factor}Hint`)}
          />
        ))}
      </dl>
      {score !== null && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('findings.score', { score: format.number(Math.round(score * 100) / 100) })}
        </p>
      )}
    </div>
  );
}
