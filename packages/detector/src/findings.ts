import { SEVERITIES } from '@leakguard/shared';
import type { Severity } from '@leakguard/shared';
import { fingerprintSecret } from './fingerprint.js';
import type { Fingerprinter } from './fingerprint.js';
import type { Detection, RuleCategory } from './types.js';

/** A detection together with where it was found. */
export interface LocatedDetection {
  readonly path: string;
  /** Commit that introduced or contains the occurrence; absent for working-tree scans. */
  readonly commitSha?: string;
  readonly detection: Detection;
}

export interface FindingOccurrence {
  readonly path: string;
  readonly commitSha?: string;
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly endColumn: number;
  readonly ruleId: string;
  readonly score: number;
  readonly severity: Severity;
}

/**
 * One secret, possibly seen in many files and commits. Rule, severity, score and preview
 * are taken from its strongest occurrence (severity, then score). Contains no raw secret.
 */
export interface FindingCandidate {
  readonly fingerprint: string;
  readonly ruleId: string;
  readonly category: RuleCategory;
  readonly severity: Severity;
  readonly score: number;
  readonly maskedPreview: string;
  /** The fingerprint was marked as a false positive earlier: keep for audit, do not alert. */
  readonly suppressed: boolean;
  readonly occurrences: readonly FindingOccurrence[];
}

export interface GroupOptions {
  readonly fingerprinter: Fingerprinter;
  /** Fingerprints of findings marked as `false_positive`. */
  readonly suppressedFingerprints?: ReadonlySet<string>;
}

/** What is kept of the strongest detection. The raw secret is deliberately left out. */
type Best = Pick<Detection, 'ruleId' | 'category' | 'severity' | 'score' | 'maskedPreview'>;

interface Group {
  best: Best;
  readonly occurrences: Map<string, FindingOccurrence>;
}

export function severityRank(severity: Severity): number {
  return SEVERITIES.indexOf(severity);
}

/**
 * The worst location decides: a key in `.env` stays critical even if its copy in a
 * test got a higher score.
 */
function isStronger(a: Best, b: Best): boolean {
  const bySeverity = severityRank(a.severity) - severityRank(b.severity);
  return bySeverity > 0 || (bySeverity === 0 && a.score > b.score);
}

function occurrenceKey(item: LocatedDetection): string {
  const { detection } = item;
  return `${item.commitSha ?? ''}\u0000${item.path}\u0000${detection.line}:${detection.column}`;
}

/** Collects detections one by one, so that raw secrets need not outlive the file they are in. */
export interface FindingAggregator {
  add(item: LocatedDetection): void;
  /** Candidates ordered by severity, then score, both descending. */
  result(): FindingCandidate[];
}

/**
 * Deduplicates detections: all occurrences of the same secret (same fingerprint)
 * across files and commits become one candidate. Adding is O(1) with a hash map.
 * The same location reported twice (e.g. a re-scan of a commit) is kept once.
 * The secret is fingerprinted when it is added and not kept afterwards.
 */
export function createFindingAggregator(options: GroupOptions): FindingAggregator {
  const groups = new Map<string, Group>();
  const suppressed = options.suppressedFingerprints ?? new Set<string>();

  function add(item: LocatedDetection): void {
    const { detection } = item;
    const { ruleId, category, severity, score, maskedPreview } = detection;
    const fingerprint = fingerprintSecret(detection.secret, options.fingerprinter);
    const best: Best = { ruleId, category, severity, score, maskedPreview };
    let group = groups.get(fingerprint);
    if (!group) {
      group = { best, occurrences: new Map() };
      groups.set(fingerprint, group);
    } else if (isStronger(best, group.best)) {
      group.best = best;
    }
    const key = occurrenceKey(item);
    if (!group.occurrences.has(key)) {
      group.occurrences.set(key, {
        path: item.path,
        ...(item.commitSha === undefined ? {} : { commitSha: item.commitSha }),
        line: detection.line,
        column: detection.column,
        endLine: detection.endLine,
        endColumn: detection.endColumn,
        ruleId,
        score,
        severity,
      });
    }
  }

  function result(): FindingCandidate[] {
    const candidates = [...groups].map(([fingerprint, { best, occurrences }]) => ({
      fingerprint,
      ...best,
      suppressed: suppressed.has(fingerprint),
      occurrences: [...occurrences.values()],
    }));
    return candidates.toSorted(
      (a, b) => severityRank(b.severity) - severityRank(a.severity) || b.score - a.score,
    );
  }

  return { add, result };
}

/** Deduplicates a whole collection at once. */
export function groupDetections(
  items: Iterable<LocatedDetection>,
  options: GroupOptions,
): FindingCandidate[] {
  const aggregator = createFindingAggregator(options);
  for (const item of items) {
    aggregator.add(item);
  }
  return aggregator.result();
}
