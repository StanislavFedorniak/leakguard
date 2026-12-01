import type { FindingStatus, ScanStatus, Severity } from '@leakguard/shared';
import type { BadgeTone } from '@/components/ui/Badge';
import type { IgnoreOutcome } from './ignore-preview';
import type { StepPriority } from './remediation';

/** The only source of the colors of severities, statuses, priorities and outcomes. */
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

export const IGNORE_TONES: Readonly<Record<IgnoreOutcome, BadgeTone>> = {
  default: 'neutral',
  already: 'neutral',
  skipped: 'warning',
  restored: 'info',
  scanned: 'positive',
};

export type AnyStatus = keyof typeof STATUS_TONES;
