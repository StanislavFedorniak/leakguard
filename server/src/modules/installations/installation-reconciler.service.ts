import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GITHUB_APP_CLIENT, type GitHubAppClient } from '../github/github-app-client.js';
import { ScanQueue } from '../scans/scan.queue.js';
import { ScanScheduler } from '../scans/scan-scheduler.service.js';
import { AccessStore } from './access-store.js';
import { Installation } from './installation.entity.js';

/**
 * Brings an installation, its repositories and its roles in line with GitHub. What has happened
 * does not matter, only what GitHub says now, so events may be repeated, late or out of order.
 */
@Injectable()
export class InstallationReconciler {
  constructor(
    private readonly dataSource: DataSource,
    private readonly store: AccessStore,
    private readonly scans: ScanScheduler,
    private readonly scanQueue: ScanQueue,
    @Inject(GITHUB_APP_CLIENT) private readonly github: GitHubAppClient,
  ) {}

  /** Idempotent. Repositories change only when GitHub returned the complete list. */
  async reconcile(installationGithubId: string): Promise<void> {
    const installation = await this.github.findInstallation(installationGithubId);
    if (!installation) {
      await this.dataSource.transaction((manager) =>
        this.store.markDeleted(manager, installationGithubId),
      );
      return;
    }
    if (installation.suspendedAt) {
      // GitHub does not list repositories now. Suspended installations are hidden when read.
      await this.dataSource.transaction((manager) =>
        this.store.upsertInstallations(manager, [installation]),
      );
      return;
    }
    const repositories = await this.github.listAllRepositories(installationGithubId);

    const scans = await this.dataSource.transaction(async (manager) => {
      const ids = await this.store.upsertInstallations(manager, [installation]);
      const installationId = ids.get(installationGithubId);
      if (!installationId) {
        throw new Error('A synchronized row was not saved');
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
      return [
        ...(await this.scans.scheduleInitial(manager, installationId)),
        ...(await this.scans.scheduleMissed(manager, installationId, repositories)),
      ];
    });
    await this.scanQueue.add(scans);
  }
}
