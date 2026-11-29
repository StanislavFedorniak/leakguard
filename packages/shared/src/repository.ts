/** Item of `GET /api/v1/repositories`. */
export interface RepositorySummary {
  id: string;
  installationId: string;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
}

export const REPOSITORY_SEARCH_MAX_LENGTH = 100;
