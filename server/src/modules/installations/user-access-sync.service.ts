import { Inject, Injectable } from '@nestjs/common';
import type { MemberRole } from '@leakguard/shared';
import { DataSource } from 'typeorm';
import type { GitHubInstallationAccess } from '../github/github-types.js';
import { GITHUB_USER_CLIENT, type GitHubUserClient } from '../github/github-user-client.js';
import type { User } from '../users/user.entity.js';
import { AccessStore } from './access-store.js';
import { InstallationSyncQueue } from './installation-sync.queue.js';

/** Organization roles follow from the access, so they are not decided here. */
function knownRole({ installation }: GitHubInstallationAccess, user: User): MemberRole | null {
  if (installation.accountType === 'organization') {
    return null;
  }
  // The numeric id: a login can be renamed and then taken by somebody else.
  return installation.accountId === user.githubId ? 'owner' : 'member';
}

/** Copies what the user can access on GitHub. Runs at every sign-in. */
@Injectable()
export class UserAccessSyncService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly store: AccessStore,
    private readonly queue: InstallationSyncQueue,
    @Inject(GITHUB_USER_CLIENT) private readonly github: GitHubUserClient,
  ) {}

  async syncUser(user: User, accessToken: string): Promise<void> {
    // Read everything first: a failure in the middle must not leave a partial update,
    // and a transaction must not stay open while GitHub answers.
    const reported = await this.github.fetchAccess(accessToken);
    const installationIds = await this.save(user, reported);

    // Only the worker can see the complete list of repositories.
    const active = reported.filter(({ installation }) => !installation.suspendedAt);
    await this.queue.add(
      active.flatMap(({ installation }) => installationIds.get(installation.githubId) ?? []),
    );
  }

  private save(
    user: User,
    reported: readonly GitHubInstallationAccess[],
  ): Promise<Map<string, string>> {
    return this.dataSource.transaction(async (manager) => {
      // Two parallel sign-ins of one user would otherwise insert the same access twice.
      await manager.query(`SELECT 1 FROM app_user WHERE id = $1 FOR UPDATE`, [user.id]);
      const ids = await this.store.upsertInstallations(
        manager,
        reported.map(({ installation }) => installation),
      );

      const memberships = reported.map((item) => ({
        installationId: this.idOf(item.installation.githubId, ids),
        role: knownRole(item, user),
      }));
      const repositories = reported.flatMap((item) =>
        item.repositories.map((repository) => ({
          ...repository,
          installationId: this.idOf(item.installation.githubId, ids),
        })),
      );
      const repositoryIds = await this.store.upsertRepositories(manager, repositories);
      const access = new Map(
        repositories.map(({ githubId, isAdmin }) => [this.idOf(githubId, repositoryIds), isAdmin]),
      );

      await this.store.replaceAccess(manager, user.id, access);
      await this.store.replaceMemberships(manager, user.id, memberships);
      // This user may see a repository that was not known before, so others may lose the role.
      await this.store.recalculateRoles(
        manager,
        memberships.map(({ installationId }) => installationId),
        { mayRaise: false },
      );
      return ids;
    });
  }

  private idOf(githubId: string, ids: ReadonlyMap<string, string>): string {
    const id = ids.get(githubId);
    if (!id) {
      throw new Error('A synchronized row was not saved');
    }
    return id;
  }
}
