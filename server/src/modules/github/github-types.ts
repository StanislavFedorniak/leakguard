import type { AccountType } from '@leakguard/shared';

/** GitHub ids are 64-bit, so they are strings. */
export interface GitHubInstallation {
  readonly githubId: string;
  readonly accountId: string;
  readonly accountLogin: string;
  readonly accountType: AccountType;
  readonly suspendedAt: Date | null;
}

export interface GitHubRepository {
  readonly githubId: string;
  readonly fullName: string;
  readonly defaultBranch: string;
  readonly isPrivate: boolean;
}

/** What one user can access through one installation. */
export interface GitHubInstallationAccess {
  readonly installation: GitHubInstallation;
  /** Empty for a suspended installation: GitHub no longer confirms the access. */
  readonly repositories: readonly (GitHubRepository & { readonly isAdmin: boolean })[];
}

interface RepositoryPayload {
  id: number | bigint;
  full_name: string;
  default_branch: string;
  private: boolean;
}

export function toGitHubRepository(data: RepositoryPayload): GitHubRepository {
  return {
    githubId: String(data.id),
    fullName: data.full_name,
    defaultBranch: data.default_branch,
    isPrivate: data.private,
  };
}
