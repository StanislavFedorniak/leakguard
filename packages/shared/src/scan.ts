export const SCAN_TYPES = ['initial', 'incremental', 'manual'] as const;

export type ScanType = (typeof SCAN_TYPES)[number];

/** `queued` → `running` → `completed` | `failed`. */
export const SCAN_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;

export type ScanStatus = (typeof SCAN_STATUSES)[number];

/** A code, not a message: messages may quote file contents. */
export const SCAN_ERROR_CODES = [
  'repository_unavailable',
  'github_error',
  'internal_error',
] as const;

export type ScanErrorCode = (typeof SCAN_ERROR_CODES)[number];

/** Response of `GET /api/v1/scans/:id` and item of the scans of a repository. */
export interface ScanSummary {
  id: string;
  repositoryId: string;
  type: ScanType;
  status: ScanStatus;
  headSha: string | null;
  filesTotal: number;
  filesScanned: number;
  filesSkipped: number;
  /** Files and diffs the custom rules did not finish within the step budget. */
  filesTruncated: number;
  commitsScanned: number;
  newFindings: number;
  /** One of `SCAN_ERROR_CODES`. */
  errorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}
