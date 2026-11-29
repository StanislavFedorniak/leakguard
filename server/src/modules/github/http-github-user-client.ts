import { Injectable } from '@nestjs/common';
import { Octokit } from '@octokit/core';
import {
  type GitHubInstallation,
  type GitHubInstallationAccess,
  toGitHubRepository,
} from './github-types.js';
import { GitHubAccessError, type GitHubUserClient } from './github-user-client.js';
import { fetchAllPages, PAGE_SIZE } from './paginate.js';

/** The user waits for the sign-in, so the whole synchronization has one deadline. */
const DEADLINE_MS = 30_000;
/** 5000 items. Beyond that the user simply sees less, never more. */
const MAX_PAGES = 50;

async function requestInstallations(octokit: Octokit, page: number, signal: AbortSignal) {
  const { data } = await octokit.request('GET /user/installations', {
    per_page: PAGE_SIZE,
    page,
    request: { signal },
  });
  return data;
}

type InstallationPayload = Awaited<
  ReturnType<typeof requestInstallations>
>['installations'][number];

/** Returns null for accounts that are neither users nor organizations (enterprises). */
function toInstallation(data: InstallationPayload): GitHubInstallation | null {
  const { account } = data;
  if (!account || !('login' in account)) {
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

@Injectable()
export class HttpGitHubUserClient implements GitHubUserClient {
  async fetchAccess(accessToken: string): Promise<GitHubInstallationAccess[]> {
    try {
      const octokit = new Octokit({ auth: accessToken, userAgent: 'leakguard' });
      return await this.load(octokit, AbortSignal.timeout(DEADLINE_MS));
    } catch {
      throw new GitHubAccessError();
    }
  }

  private async load(octokit: Octokit, signal: AbortSignal): Promise<GitHubInstallationAccess[]> {
    const { items } = await fetchAllPages(
      async (page) => {
        const data = await requestInstallations(octokit, page, signal);
        return { total: data.total_count, items: data.installations };
      },
      (item) => String(item.id),
      MAX_PAGES,
    );
    const result: GitHubInstallationAccess[] = [];
    for (const item of items) {
      const installation = toInstallation(item);
      if (installation) {
        const repositories = installation.suspendedAt
          ? []
          : await this.loadRepositories(octokit, item.id, signal);
        result.push({ installation, repositories });
      }
    }
    return result;
  }

  private async loadRepositories(octokit: Octokit, installationId: number, signal: AbortSignal) {
    const { items } = await fetchAllPages(
      async (page) => {
        const { data } = await octokit.request(
          'GET /user/installations/{installation_id}/repositories',
          {
            installation_id: installationId,
            per_page: PAGE_SIZE,
            page,
            request: { signal },
          },
        );
        return { total: data.total_count, items: data.repositories };
      },
      (item) => String(item.id),
      MAX_PAGES,
    );
    return items.map((item) => ({
      ...toGitHubRepository(item),
      isAdmin: item.permissions?.admin === true,
    }));
  }
}
