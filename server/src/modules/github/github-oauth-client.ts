/** Injection token of `GitHubOAuthClient`. Tests replace it with a fake. */
export const GITHUB_OAUTH_CLIENT = Symbol('GITHUB_OAUTH_CLIENT');

export interface GitHubProfile {
  readonly githubId: string;
  readonly login: string;
  readonly avatarUrl: string | null;
}

export interface GitHubOAuthClient {
  /** URL of the GitHub page where the user approves the sign-in. */
  authorizeUrl(params: { state: string; codeChallenge: string }): string;
  /** Exchanges a one-time code for a user access token. The token must never be stored. */
  exchangeCode(params: { code: string; codeVerifier: string }): Promise<string>;
  fetchUser(accessToken: string): Promise<GitHubProfile>;
}

/** Carries no details from GitHub: they might quote the code or the token. */
export class GitHubOAuthError extends Error {
  constructor(step: 'exchange' | 'profile') {
    super(`GitHub OAuth failed: ${step}`);
    this.name = 'GitHubOAuthError';
  }
}
