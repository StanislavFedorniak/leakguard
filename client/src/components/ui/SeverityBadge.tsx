import type { Severity } from '@leakguard/shared';
import { SEVERITY_TONES } from '@/lib/tones';
import { Badge } from './Badge';

type SeverityBadgeProps = {
  severity: Severity;
  label: string;
};

export function SeverityBadge({ severity, label }: SeverityBadgeProps) {
  return <Badge tone={SEVERITY_TONES[severity]}>{label}</Badge>;
}
