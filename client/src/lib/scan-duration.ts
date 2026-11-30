import type { ScanSummary } from '@leakguard/shared';

/** Null until the scan has finished. */
export function scanDurationMs({ startedAt, finishedAt }: ScanSummary): number | null {
  return startedAt && finishedAt ? Date.parse(finishedAt) - Date.parse(startedAt) : null;
}
