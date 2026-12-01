import type { ScanSummary } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { StatCard } from '@/components/ui/StatCard';
import { useFormat } from '@/hooks/useFormat';
import { scanDurationMs } from '@/lib/scan-duration';

type ScanStatsProps = {
  scan: ScanSummary;
};

const COUNTERS = [
  'newFindings',
  'filesScanned',
  'filesSkipped',
  'filesTotal',
  'commitsScanned',
] as const;

/** Counters of a finished scan: all of them are written at once when it ends. */
export function ScanStats({ scan }: ScanStatsProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const duration = scanDurationMs(scan);

  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {COUNTERS.map((counter) => (
        <StatCard
          key={counter}
          label={t(`scans.${counter}`)}
          value={format.number(scan[counter])}
        />
      ))}
      {scan.filesTruncated > 0 && (
        <StatCard
          label={t('scans.filesTruncated')}
          value={format.number(scan.filesTruncated)}
          hint={t('scans.filesTruncatedHint')}
        />
      )}
      <StatCard
        label={t('scans.duration')}
        value={duration === null ? '—' : format.duration(duration)}
      />
    </dl>
  );
}
