import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GITHUB_APP_CLIENT, type GitHubAppClient } from '../github/github-app-client.js';
import { AccessStore } from './access-store.js';
import { Installation } from './installation.entity.js';

/** Brings the repositories and the roles of an installation in line with GitHub. */
@Injectable()
export class InstallationReconciler {
  constructor(
    private readonly dataSource: DataSource,
    private readonly store: AccessStore,
    @Inject(GITHUB_APP_CLIENT) private readonly github: GitHubAppClient,
  ) {}

  /** Idempotent. Nothing changes unless GitHub returned the complete list. */
  async reconcile(installationId: string): Promise<void> {
    const installation = await this.dataSource
      .getRepository(Installation)
      .findOneBy({ id: installationId });
    if (!installation || installation.suspendedAt) {
      return;
    }
    const repositories = await this.github.listAllRepositories(installation.githubId);

    await this.dataSource.transaction(async (manager) => {
      const locked = await manager.findOne(Installation, {
        where: { id: installationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked || locked.suspendedAt) {
        return;
      }
      await this.store.upsertRepositories(
        manager,
        repositories.map((item) => ({ ...item, installationId })),
      );
      await this.store.markRemoved(
        manager,
        installationId,
        repositories.map(({ githubId }) => githubId),
      );
      await manager.update(Installation, installationId, { repositoriesSyncedAt: new Date() });
      await this.store.recalculateRoles(manager, [installationId], { mayRaise: true });
    });
  }
}
