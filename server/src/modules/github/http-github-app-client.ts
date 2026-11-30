import { Injectable } from '@nestjs/common';
import { RequestError } from '@octokit/request-error';
import { GitHubAppAuth, toAppError } from './github-app-auth.js';
import { type GitHubAppClient, GitHubAppError } from './github-app-client.js';
import {
  type GitHubInstallation,
  type GitHubRepository,
  toGitHubInstallation,
  toGitHubRepository,
} from './github-types.js';
import { fetchAllPages, PAGE_SIZE } from './paginate.js';

/** 10 000 repositories per installation. */
const MAX_PAGES = 100;

@Injectable()
export class HttpGitHubAppClient implements GitHubAppClient {
  constructor(private readonly auth: GitHubAppAuth) {}

  async findInstallation(installationGithubId: string): Promise<GitHubInstallation | null> {
    try {
      const octokit = await this.auth.asApp();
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
      const octokit = await this.auth.asApp();
      await octokit.request('GET /app');
    } catch (error) {
      throw toAppError(error);
    }
  }

  async listInstallationIds(): Promise<string[]> {
    try {
      const octokit = await this.auth.asApp();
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
    const octokit = await this.auth.asInstallation(installationGithubId, {
      // The list needs no access to file contents.
      permissions: { metadata: 'read' },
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
