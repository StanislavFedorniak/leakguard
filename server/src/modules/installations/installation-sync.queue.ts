import { setTimeout as delay } from 'node:timers/promises';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';

export interface InstallationSyncJob {
  readonly installationId: string;
}

const ADD_TIMEOUT_MS = 1_000;

@Injectable()
export class InstallationSyncQueue {
  private readonly logger = new Logger(InstallationSyncQueue.name);

  constructor(
    @InjectQueue(QueueName.InstallationSync) private readonly queue: Queue<InstallationSyncJob>,
  ) {}

  /**
   * Requests a reconciliation. Never fails: the sign-in works without it, and the next one
   * requests it again. The timeout is needed because the BullMQ client waits for Redis forever.
   */
  async add(installationIds: readonly string[]): Promise<void> {
    if (installationIds.length === 0) {
      return;
    }
    const added = this.queue.addBulk(
      installationIds.map((installationId) => ({
        name: 'sync',
        data: { installationId },
        opts: {
          // A request that arrives while a job runs starts one more: the running job
          // may have read the list before the change.
          deduplication: { id: installationId, keepLastIfActive: true },
        },
      })),
    );
    try {
      await Promise.race([added, this.timeout()]);
    } catch (error) {
      this.logger.error(
        `Synchronization was not queued: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }
  }

  private async timeout(): Promise<never> {
    await delay(ADD_TIMEOUT_MS, undefined, { ref: false });
    throw new Error('Timeout');
  }
}
