import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/core';
import { RequestError } from '@octokit/request-error';
import { decodePrivateKey, type WorkerEnvironmentVariables } from '../../config/env.validation.js';
import { type GitHubAppClient, GitHubAppError } from './github-app-client.js';
import {
  type GitHubInstallation,
  type GitHubRepository,
  toGitHubInstallation,
  toGitHubRepository,
} from './github-types.js';
import { fetchAllPages, PAGE_SIZE } from './paginate.js';

const TIMEOUT_MS = 10_000;
/** 10 000 repositories per installation. */
const MAX_PAGES = 100;
/** Used when GitHub limits the rate without saying for how long. */
const DEFAULT_WAIT_MS = 60_000;

/** Every request, including the ones auth-app makes for tokens, gets a deadline. */
const fetchWithTimeout: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

type ResponseHeaders = Record<string, string | number | undefined>;

function retryTime(headers: ResponseHeaders): Date {
  const now = Date.now();
  const retryAfter = Number(headers['retry-after']);
  if (retryAfter > 0) {
    return new Date(now + retryAfter * 1000);
  }
  const reset = Number(headers['x-ratelimit-reset']) * 1000;
  return new Date(reset > now ? reset : now + DEFAULT_WAIT_MS);
}

/** `gone`: the statuses that mean the installation cannot be used any more. */
function toAppError(error: unknown, gone: readonly number[] = []): GitHubAppError {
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

@Injectable()
export class HttpGitHubAppClient implements GitHubAppClient {
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(config: ConfigService<WorkerEnvironmentVariables, true>) {
    const { request } = new Octokit({
      userAgent: 'leakguard',
      request: { fetch: fetchWithTimeout },
    });
    // One instance for the process: it caches installation tokens in memory until they expire.
    this.auth = createAppAuth({
      appId: config.get('GITHUB_APP_CLIENT_ID', { infer: true }),
      privateKey: decodePrivateKey(config.get('GITHUB_APP_PRIVATE_KEY', { infer: true })),
      request,
    });
  }

  async findInstallation(installationGithubId: string): Promise<GitHubInstallation | null> {
    try {
      const octokit = await this.asApp();
      const { data } = await octokit.request('GET /app/installations/{installation_id}', {
        installation_id: Number(installationGithubId),
      });
      const installation = toGitHubInstallation(data);
      if (!installation) {
        // An enterprise account: not supported, but it does exist.
        throw new GitHubAppError('unavailable');
      }
      return installation;
    } catch (error) {
      if (error instanceof RequestError && error.status === 404) {
        await this.confirmAppExists();
        return null;
      }
      throw toAppError(error);
    }
  }

  /**
   * GitHub may also answer 404 when it does not know the app itself, e.g. after a mistake in the
   * configuration. That must not look as if every installation had been deleted.
   */
  private async confirmAppExists(): Promise<void> {
    try {
      const octokit = await this.asApp();
      await octokit.request('GET /app');
    } catch (error) {
      throw toAppError(error);
    }
  }

  async listInstallationIds(): Promise<string[]> {
    try {
      const octokit = await this.asApp();
      const { items } = await fetchAllPages(
        async (page) => {
          const { data } = await octokit.request('GET /app/installations', {
            per_page: PAGE_SIZE,
            page,
          });
          // This endpoint has no total.
          return { total: 0, items: data };
        },
        (item) => String(item.id),
        MAX_PAGES,
      );
      return items.map(({ id }) => String(id));
    } catch (error) {
      throw toAppError(error);
    }
  }

  async listAllRepositories(installationGithubId: string): Promise<GitHubRepository[]> {
    try {
      return await this.load(installationGithubId);
    } catch (error) {
      // 404: deleted, 403: suspended.
      throw toAppError(error, [403, 404]);
    }
  }

  private async load(installationGithubId: string): Promise<GitHubRepository[]> {
    const { token } = await this.auth({
      type: 'installation',
      installationId: installationGithubId,
      // The list needs no access to file contents.
      permissions: { metadata: 'read' },
    });
    const octokit = this.withToken(token);
    const { items, complete } = await fetchAllPages(
      async (page) => {
        const { data } = await octokit.request('GET /installation/repositories', {
          per_page: PAGE_SIZE,
          page,
        });
        return { total: data.total_count, items: data.repositories };
      },
      (item) => String(item.id),
      MAX_PAGES,
    );
    if (!complete) {
      throw new GitHubAppError('incomplete');
    }
    return items.map(toGitHubRepository);
  }

  private async asApp(): Promise<Octokit> {
    const { token } = await this.auth({ type: 'app' });
    return this.withToken(token);
  }

  private withToken(token: string): Octokit {
    return new Octokit({
      auth: token,
      userAgent: 'leakguard',
      request: { fetch: fetchWithTimeout },
    });
  }
}
