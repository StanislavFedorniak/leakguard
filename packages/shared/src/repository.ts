import type { MemberRole } from './installation.js';
import type { ScanSummary } from './scan.js';
import type { Severity } from './severity.js';

/** Item of `GET /api/v1/repositories`. */
export interface RepositorySummary {
  id: string;
  installationId: string;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
}

export const REPOSITORY_SEARCH_MAX_LENGTH = 100;

/** Response of `GET /api/v1/repositories/:repositoryId`. */
export interface RepositoryDetails extends RepositorySummary {
  /** `owner` may start a scan. */
  role: MemberRole;
  /** Index over the open findings, within [0, 1]. */
  risk: number;
  openFindings: Record<Severity, number>;
  /** The latest full scan. */
  lastScan: ScanSummary | null;
}
