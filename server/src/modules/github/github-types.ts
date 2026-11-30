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
  /** The last push to any branch. Null when there was none. */
  readonly pushedAt: Date | null;
}

/** What one user can access through one installation. */
export interface GitHubInstallationAccess {
  readonly installation: GitHubInstallation;
  /** Empty for a suspended installation: GitHub no longer confirms the access. */
  readonly repositories: readonly (GitHubRepository & { readonly isAdmin: boolean })[];
}

interface InstallationPayload {
  id: number | bigint;
  account: object | null;
  suspended_at: string | null;
}

/** Returns null for accounts that are neither users nor organizations (enterprises). */
export function toGitHubInstallation(data: InstallationPayload): GitHubInstallation | null {
  const account: { id?: unknown; login?: unknown; type?: unknown } = data.account ?? {};
  if (typeof account.id !== 'number' || typeof account.login !== 'string') {
    return null;
  }
  if (account.type !== 'User' && account.type !== 'Organization') {
    return null;
  }
  return {
    githubId: String(data.id),
    accountId: String(account.id),
    accountLogin: account.login,
    accountType: account.type === 'User' ? 'user' : 'organization',
    suspendedAt: data.suspended_at ? new Date(data.suspended_at) : null,
  };
}

interface RepositoryPayload {
  id: number | bigint;
  full_name: string;
  default_branch: string;
  private: boolean;
  pushed_at?: string | null;
}

export function toGitHubRepository(data: RepositoryPayload): GitHubRepository {
  return {
    githubId: String(data.id),
    fullName: data.full_name,
    defaultBranch: data.default_branch,
    isPrivate: data.private,
    pushedAt: data.pushed_at ? new Date(data.pushed_at) : null,
  };
}
