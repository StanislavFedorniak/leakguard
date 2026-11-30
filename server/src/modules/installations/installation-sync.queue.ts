import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';
import { withTimeout } from '../../queue/with-timeout.js';

/** The id of GitHub, because a webhook may be about an installation we have not seen yet. */
export interface InstallationSyncJob {
  readonly installationGithubId: string;
}

@Injectable()
export class InstallationSyncQueue {
  private readonly logger = new Logger(InstallationSyncQueue.name);

  constructor(
    @InjectQueue(QueueName.InstallationSync) private readonly queue: Queue<InstallationSyncJob>,
  ) {}

  /** Requests a reconciliation, or fails. */
  async addOrThrow(installationGithubIds: readonly string[]): Promise<void> {
    if (installationGithubIds.length === 0) {
      return;
    }
    const jobs = installationGithubIds.map((installationGithubId) => ({
      name: 'sync',
      data: { installationGithubId },
      opts: {
        // A request that arrives while a job runs starts one more: the running job
        // may have read GitHub before the change.
        deduplication: { id: installationGithubId, keepLastIfActive: true },
      },
    }));
    await withTimeout(this.queue.addBulk(jobs));
  }

  /** Never fails: the sign-in works without it, and the next one requests it again. */
  async add(installationGithubIds: readonly string[]): Promise<void> {
    try {
      await this.addOrThrow(installationGithubIds);
    } catch (error) {
      this.logger.error(
        `Synchronization was not queued: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }
  }
}
