import type { GitHubInstallation, GitHubRepository } from './github-types.js';

/** Injection token of `GitHubAppClient`. Available only in the worker. */
export const GITHUB_APP_CLIENT = Symbol('GITHUB_APP_CLIENT');

/** Acts as the GitHub App itself. */
export interface GitHubAppClient {
  /** Returns null only when GitHub says that the installation does not exist. */
  findInstallation(installationGithubId: string): Promise<GitHubInstallation | null>;

  /** Ids of all installations of the app. */
  listInstallationIds(): Promise<string[]>;

  /** The complete list, or an error: a partial list would hide repositories and grant roles. */
  listAllRepositories(installationGithubId: string): Promise<GitHubRepository[]>;
}

/**
 * - `unavailable`: the installation is deleted or suspended, a retry will not help;
 * - `rate_limited`: GitHub asks to wait until `retryAt`;
 * - `incomplete`: the list changed while it was read or exceeds the limit;
 * - `failed`: anything else.
 */
export type GitHubAppErrorReason = 'unavailable' | 'rate_limited' | 'incomplete' | 'failed';

/** Carries no details from GitHub: they might quote a token. */
export class GitHubAppError extends Error {
  constructor(
    readonly reason: GitHubAppErrorReason,
    readonly retryAt: Date | null = null,
  ) {
    super(`GitHub App request failed: ${reason}`);
    this.name = 'GitHubAppError';
  }
}
