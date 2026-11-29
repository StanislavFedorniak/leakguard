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
