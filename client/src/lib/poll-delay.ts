import type { ScanSummary } from '@leakguard/shared';

const MIN_DELAY_MS = 2_000;
const MAX_DELAY_MS = 15_000;
const AGE_SHARE = 0.2;

export function isActive({ status }: Pick<ScanSummary, 'status'>): boolean {
  return status === 'queued' || status === 'running';
}

/**
 * Time until the next question about a scan: a fifth of its age, within [2 s, 15 s]. The end of a
 * scan is noticed at most max(2 s, 20 % of its age) late, not counting the request itself, and long
 * scans cost few requests. The limits also absorb a clock that differs from the server's.
 */
export function pollDelay(createdAt: string, now: number): number {
  const age = now - Date.parse(createdAt);
  return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, age * AGE_SHARE));
}

/**
 * Ids of the active scans. Answers of different age may disagree about a scan; an ended scan never
 * becomes active again, so the answer that says it has ended is the newer one.
 */
export function activeScanIds(scans: readonly (ScanSummary | null | undefined)[]): string[] {
  const known = scans.filter((scan) => scan !== null && scan !== undefined);
  const ended = new Set(known.filter((scan) => !isActive(scan)).map(({ id }) => id));
  return [...new Set(known.map(({ id }) => id))].filter((id) => !ended.has(id));
}

/** For `refetchInterval`: false when there is nothing left to wait for. */
export function pollInterval(
  scans: readonly (ScanSummary | null | undefined)[],
  now = Date.now(),
): number | false {
  const delays = scans.flatMap((scan) =>
    scan && isActive(scan) ? [pollDelay(scan.createdAt, now)] : [],
  );
  return delays.length > 0 ? Math.min(...delays) : false;
}
