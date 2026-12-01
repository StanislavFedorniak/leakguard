import type { RiskFactors } from './risk.js';
import type { Severity } from './severity.js';

/**
 * What a finding is about: a leaked secret, a committed sensitive file (`.env`)
 * or a missing `.gitignore` entry.
 */
export const FINDING_KINDS = ['secret', 'committed_file', 'gitignore'] as const;

export type FindingKind = (typeof FINDING_KINDS)[number];

export const FINDING_STATUSES = ['open', 'resolved', 'false_positive', 'ignored'] as const;

export type FindingStatus = (typeof FINDING_STATUSES)[number];

/**
 * Where an occurrence was seen: `head` is the current state of the default branch,
 * `history` is the diff of a commit.
 */
export const OCCURRENCE_SOURCES = ['head', 'history'] as const;

export type OccurrenceSource = (typeof OCCURRENCE_SOURCES)[number];

/**
 * Finding life cycle: an open finding can be closed for one of three reasons, and a closed
 * one can only be reopened. Changing the reason therefore goes through `open`, so the
 * history always shows why the earlier decision was withdrawn.
 */
export function canTransition(from: FindingStatus, to: FindingStatus): boolean {
  return (from === 'open') !== (to === 'open');
}

export const FINDING_SORTS = ['risk', 'newest'] as const;

export type FindingSort = (typeof FINDING_SORTS)[number];

export const FINDING_COMMENT_MAX_LENGTH = 1000;

/** Place of a finding. Links to GitHub are built from it and the name of the repository. */
export interface FindingLocation {
  source: OccurrenceSource;
  commitSha: string;
  path: string;
  startLine: number;
  endLine: number;
}

/** Item of `GET /api/v1/findings`. The fingerprint never leaves the server. */
export interface FindingSummary {
  id: string;
  repositoryId: string;
  repositoryFullName: string;
  kind: FindingKind;
  ruleId: string;
  /** Of a custom rule that still exists. */
  customRuleName: string | null;
  category: string | null;
  severity: Severity;
  status: FindingStatus;
  maskedPreview: string | null;
  /** In the current state of the branch, not only in its history. */
  onBranch: boolean;
  risk: number;
  /** The strongest place, preferably on the branch. Null when no place is left. */
  location: FindingLocation | null;
  occurrenceCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

/** Response of `GET /api/v1/findings/:id`. */
export interface FindingDetails extends FindingSummary {
  score: number | null;
  /** Lines to add to `.gitignore`. */
  suggestions: string[];
  riskFactors: RiskFactors;
}

/** Item of `GET /api/v1/findings/:id/occurrences`. */
export interface FindingOccurrenceItem extends FindingLocation {
  id: string;
  startColumn: number;
  endColumn: number;
  ruleId: string;
  score: number | null;
  severity: Severity;
}

/** Item of `GET /api/v1/findings/:id/status-changes`. */
export interface FindingStatusChangeItem {
  id: string;
  from: FindingStatus;
  to: FindingStatus;
  /** Null: the system, or a user who was deleted. */
  changedBy: { login: string; avatarUrl: string | null } | null;
  comment: string | null;
  createdAt: string;
}

/** Body of `POST /api/v1/findings/:id/status-changes`. */
export interface ChangeFindingStatus {
  /** The status the user saw. The change is refused if it is not the current one. */
  from: FindingStatus;
  to: FindingStatus;
  comment?: string;
}
