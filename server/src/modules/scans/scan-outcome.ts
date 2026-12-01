import type { FindingKind, OccurrenceSource, Severity } from '@leakguard/shared';

export interface FoundOccurrence {
  readonly source: OccurrenceSource;
  readonly commitSha: string;
  readonly path: string;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
  readonly ruleId: string;
  readonly score: number | null;
  readonly severity: Severity;
}

/** Everything that may be stored about a finding. There is no raw secret in it. */
export interface FoundFinding {
  readonly kind: FindingKind;
  /** Unique within a scan. */
  readonly fingerprint: string;
  readonly ruleId: string;
  readonly category: string | null;
  readonly severity: Severity;
  readonly score: number | null;
  readonly maskedPreview: string | null;
  readonly suggestions: readonly string[];
  readonly occurrences: readonly FoundOccurrence[];
}

export interface ReadCommit {
  readonly sha: string;
  readonly committedAt: Date;
}

/** A `head` occurrence an earlier scan has stored. */
export interface KnownOccurrence {
  readonly kind: FindingKind;
  readonly path: string;
  readonly ruleId: string;
}

/** What a scan has learned, ready to be stored. */
export interface ScanOutcome {
  /** Null for an empty repository. */
  readonly headSha: string | null;
  readonly rulesHash: string;
  readonly findings: readonly FoundFinding[];
  readonly commits: readonly ReadCommit[];
  readonly filesTotal: number;
  readonly filesScanned: number;
  readonly filesTruncated: number;
  /** Categories by rule id, for the rules that report secrets. */
  readonly categories: Readonly<Record<string, string>>;
  /**
   * Whether an occurrence that the scan did not see is really gone. It is not if the scan did not
   * look there: a limit, an ignored path, a switched off rule.
   */
  isGone(this: void, occurrence: KnownOccurrence): boolean;
}
