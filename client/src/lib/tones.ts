import type { ScanStatus, Severity } from '@leakguard/shared';
import type { BadgeTone } from '@/components/ui/Badge';

/** The only source of the colors of severities and statuses. */
export const SEVERITY_TONES: Readonly<Record<Severity, BadgeTone>> = {
  low: 'neutral',
  medium: 'warning',
  high: 'danger',
  critical: 'critical',
};

export const STATUS_TONES: Readonly<Record<ScanStatus, BadgeTone>> = {
  queued: 'neutral',
  running: 'info',
  completed: 'positive',
  failed: 'danger',
};

export type AnyStatus = keyof typeof STATUS_TONES;
