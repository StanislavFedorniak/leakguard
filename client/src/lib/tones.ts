import type { FindingStatus, ScanStatus, Severity } from '@leakguard/shared';
import type { BadgeTone } from '@/components/ui/Badge';
import type { StepPriority } from './remediation';

/** The only source of the colors of severities, statuses and priorities. */
export const SEVERITY_TONES: Readonly<Record<Severity, BadgeTone>> = {
  low: 'neutral',
  medium: 'warning',
  high: 'danger',
  critical: 'critical',
};

export const STATUS_TONES: Readonly<Record<ScanStatus | FindingStatus, BadgeTone>> = {
  queued: 'neutral',
  running: 'info',
  completed: 'positive',
  failed: 'danger',
  open: 'warning',
  resolved: 'positive',
  false_positive: 'info',
  ignored: 'neutral',
};

export const PRIORITY_TONES: Readonly<Record<StepPriority, BadgeTone>> = {
  urgent: 'critical',
  required: 'info',
  optional: 'neutral',
};

export type AnyStatus = keyof typeof STATUS_TONES;
