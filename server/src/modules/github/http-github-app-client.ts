import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/core';
import { RequestError } from '@octokit/request-error';
import { decodePrivateKey, type WorkerEnvironmentVariables } from '../../config/env.validation.js';
import { type GitHubAppClient, GitHubAppError } from './github-app-client.js';
import { type GitHubRepository, toGitHubRepository } from './github-types.js';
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

function toAppError(error: unknown): GitHubAppError {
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
  // 404: deleted, 403: suspended.
  const gone = error.status === 404 || error.status === 403;
  return new GitHubAppError(gone ? 'unavailable' : 'failed');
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

  async listAllRepositories(installationGithubId: string): Promise<GitHubRepository[]> {
    try {
      return await this.load(installationGithubId);
    } catch (error) {
      throw toAppError(error);
    }
  }

  private async load(installationGithubId: string): Promise<GitHubRepository[]> {
    const { token } = await this.auth({
      type: 'installation',
      installationId: installationGithubId,
      // The list needs no access to file contents.
      permissions: { metadata: 'read' },
    });
    const octokit = new Octokit({
      auth: token,
      userAgent: 'leakguard',
      request: { fetch: fetchWithTimeout },
    });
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
}
