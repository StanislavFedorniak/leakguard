import type { GitHubInstallationAccess } from './github-types.js';

/** Injection token of `GitHubUserClient`. Tests replace it with a fake. */
export const GITHUB_USER_CLIENT = Symbol('GITHUB_USER_CLIENT');

/** Reads GitHub on behalf of a signed-in user. */
export interface GitHubUserClient {
  /** Installations and repositories the user can access. The token is used only for this call. */
  fetchAccess(accessToken: string): Promise<GitHubInstallationAccess[]>;
}

/** Carries no details from GitHub: they might quote the token. */
export class GitHubAccessError extends Error {
  constructor() {
    super('GitHub did not return the access of the user');
    this.name = 'GitHubAccessError';
  }
}
