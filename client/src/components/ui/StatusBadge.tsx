import { type AnyStatus, STATUS_TONES } from '@/lib/tones';
import { Badge } from './Badge';

type StatusBadgeProps = {
  status: AnyStatus;
  label: string;
};

export function StatusBadge({ status, label }: StatusBadgeProps) {
  return <Badge tone={STATUS_TONES[status]}>{label}</Badge>;
}
