import { IgnoreMatcher, isIgnoredByDefault } from '@leakguard/detector';
import type { IgnorePathItem } from '@leakguard/shared';

export const MAX_PREVIEW_PATHS = 100;

/**
 * - `default`: never scanned, whatever the settings are;
 * - `already`: skipped without the new pattern too;
 * - `skipped` and `restored`: what the new pattern changes;
 * - `scanned`: not affected.
 */
export type IgnoreOutcome = 'default' | 'already' | 'skipped' | 'restored' | 'scanned';

/** The patterns that apply to the scope, in their order. */
export function patternsOf(
  paths: readonly IgnorePathItem[],
  repositoryId: string | null,
): string[] {
  const own = (scope: string | null) =>
    paths.filter((path) => path.repositoryId === scope).map(({ pattern }) => pattern);
  return repositoryId === null ? own(null) : [...own(null), ...own(repositoryId)];
}

function outcomeOf(path: string, before: IgnoreMatcher, after: IgnoreMatcher): IgnoreOutcome {
  if (isIgnoredByDefault(path)) {
    return 'default';
  }
  if (before.isIgnored(path)) {
    return after.isIgnored(path) ? 'already' : 'restored';
  }
  return after.isIgnored(path) ? 'skipped' : 'scanned';
}

/** What a new pattern would do to sample paths, one per line. It comes last in its scope. */
export function previewIgnore(
  existing: readonly string[],
  pattern: string,
  sample: string,
): { path: string; outcome: IgnoreOutcome }[] {
  const before = IgnoreMatcher.fromPatterns(existing);
  const after = IgnoreMatcher.fromPatterns([...existing, pattern]);
  const paths = sample.split('\n').map((line) => line.trim());
  return [...new Set(paths)]
    .filter((path) => path !== '')
    .slice(0, MAX_PREVIEW_PATHS)
    .map((path) => ({ path, outcome: outcomeOf(path, before, after) }));
}
