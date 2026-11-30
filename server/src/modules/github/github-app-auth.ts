import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/core';
import { RequestError } from '@octokit/request-error';
import { decodePrivateKey, type WorkerEnvironmentVariables } from '../../config/env.validation.js';
import { GitHubAppError } from './github-app-client.js';

const DEFAULT_TIMEOUT_MS = 10_000;
/** Used when GitHub limits the rate without saying for how long. */
const DEFAULT_WAIT_MS = 60_000;

export type ResponseHeaders = Readonly<Record<string, string | number | undefined>>;

export interface InstallationTokenOptions {
  readonly permissions: Record<string, string>;
  /** GitHub ids; the token cannot read anything else. */
  readonly repositoryGithubIds?: readonly string[];
  readonly timeoutMs?: number;
}

/** Every request, including the ones auth-app makes for tokens, gets a deadline. */
function fetchWithTimeout(timeoutMs: number): typeof fetch {
  return (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

/** When to come back after GitHub has limited the rate. */
export function retryTime(headers: ResponseHeaders): Date {
  const now = Date.now();
  const retryAfter = Number(headers['retry-after']);
  if (retryAfter > 0) {
    return new Date(now + retryAfter * 1000);
  }
  const reset = Number(headers['x-ratelimit-reset']) * 1000;
  return new Date(reset > now ? reset : now + DEFAULT_WAIT_MS);
}

/** `gone`: the statuses that mean the installation cannot be used any more. */
export function toAppError(error: unknown, gone: readonly number[] = []): GitHubAppError {
  if (error instanceof GitHubAppError) {
    return error;
  }
  if (!(error instanceof RequestError)) {
    return new GitHubAppError('failed');
  }
  const headers: ResponseHeaders = error.response?.headers ?? {};
  const limited =
    error.status === 429 ||
    (error.status === 403 &&
      (headers['retry-after'] !== undefined || String(headers['x-ratelimit-remaining']) === '0'));
  if (limited) {
    return new GitHubAppError('rate_limited', retryTime(headers));
  }
  return new GitHubAppError(gone.includes(error.status) ? 'unavailable' : 'failed');
}

/** Authenticates as the app and as its installations. */
@Injectable()
export class GitHubAppAuth {
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(config: ConfigService<WorkerEnvironmentVariables, true>) {
    const { request } = new Octokit({
      userAgent: 'leakguard',
      request: { fetch: fetchWithTimeout(DEFAULT_TIMEOUT_MS) },
    });
    // One instance for the process: it caches installation tokens in memory until they expire.
    this.auth = createAppAuth({
      appId: config.get('GITHUB_APP_CLIENT_ID', { infer: true }),
      privateKey: decodePrivateKey(config.get('GITHUB_APP_PRIVATE_KEY', { infer: true })),
      request,
    });
  }

  async asApp(): Promise<Octokit> {
    const { token } = await this.auth({ type: 'app' });
    return this.withToken(token, DEFAULT_TIMEOUT_MS);
  }

  async asInstallation(
    installationGithubId: string,
    { permissions, repositoryGithubIds, timeoutMs }: InstallationTokenOptions,
  ): Promise<Octokit> {
    const { token } = await this.auth({
      type: 'installation',
      installationId: installationGithubId,
      permissions,
      ...(repositoryGithubIds ? { repositoryIds: repositoryGithubIds.map(Number) } : {}),
    });
    return this.withToken(token, timeoutMs ?? DEFAULT_TIMEOUT_MS);
  }

  private withToken(token: string, timeoutMs: number): Octokit {
    return new Octokit({
      auth: token,
      userAgent: 'leakguard',
      request: { fetch: fetchWithTimeout(timeoutMs) },
    });
  }
}
