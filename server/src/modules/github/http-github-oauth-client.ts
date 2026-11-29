import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Octokit } from '@octokit/core';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';
import {
  type GitHubOAuthClient,
  GitHubOAuthError,
  type GitHubProfile,
} from './github-oauth-client.js';

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const TIMEOUT_MS = 10_000;

@Injectable()
export class HttpGitHubOAuthClient implements GitHubOAuthClient {
  constructor(private readonly config: ConfigService<ApiEnvironmentVariables, true>) {}

  authorizeUrl({ state, codeChallenge }: { state: string; codeChallenge: string }): string {
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_id: this.config.get('GITHUB_APP_CLIENT_ID', { infer: true }),
      redirect_uri: this.redirectUri(),
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    }).toString();
    return url.toString();
  }

  async exchangeCode({
    code,
    codeVerifier,
  }: {
    code: string;
    codeVerifier: string;
  }): Promise<string> {
    let body: unknown;
    try {
      const response = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({
          client_id: this.config.get('GITHUB_APP_CLIENT_ID', { infer: true }),
          client_secret: this.config.get('GITHUB_APP_CLIENT_SECRET', { infer: true }),
          code,
          redirect_uri: this.redirectUri(),
          code_verifier: codeVerifier,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      body = await response.json();
    } catch {
      throw new GitHubOAuthError('exchange');
    }
    // GitHub reports a bad code with status 200 and an `error` field.
    if (
      typeof body === 'object' &&
      body !== null &&
      'access_token' in body &&
      typeof body.access_token === 'string'
    ) {
      return body.access_token;
    }
    throw new GitHubOAuthError('exchange');
  }

  async fetchUser(accessToken: string): Promise<GitHubProfile> {
    try {
      const octokit = new Octokit({ auth: accessToken, userAgent: 'leakguard' });
      const { data } = await octokit.request('GET /user', {
        request: { signal: AbortSignal.timeout(TIMEOUT_MS) },
      });
      return {
        githubId: String(data.id),
        login: data.login,
        avatarUrl: data.avatar_url || null,
      };
    } catch {
      throw new GitHubOAuthError('profile');
    }
  }

  private redirectUri(): string {
    return `${this.config.get('APP_URL', { infer: true })}/api/v1/auth/github/callback`;
  }
}
