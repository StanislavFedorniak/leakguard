import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { WorkerEnvironmentVariables } from '../../config/env.validation.js';
import { SessionStore } from '../auth/session-store.js';
import { AccessStore } from '../installations/access-store.js';
import { InstallationSyncQueue } from '../installations/installation-sync.queue.js';
import { ScanQueue } from '../scans/scan.queue.js';
import { ScanScheduler } from '../scans/scan-scheduler.service.js';
import { WebhookDelivery, type WebhookStatus } from './webhook-delivery.entity.js';
import { AUTHORIZATION_EVENT, INSTALLATION_EVENTS, PUSH_EVENT } from './webhook-event.js';

/** Acts on stored deliveries. */
@Injectable()
export class WebhookDeliveryService {
  private readonly pushDelayMs: number;

  constructor(
    private readonly dataSource: DataSource,
    private readonly store: AccessStore,
    private readonly sessions: SessionStore,
    private readonly syncQueue: InstallationSyncQueue,
    private readonly scans: ScanScheduler,
    private readonly scanQueue: ScanQueue,
    config: ConfigService<WorkerEnvironmentVariables, true>,
  ) {
    this.pushDelayMs = config.get('SCAN_PUSH_DELAY_MS', { infer: true });
  }

  /** Safe to repeat: everything it does is idempotent. */
  async process(deliveryId: string): Promise<void> {
    const delivery = await this.dataSource.getRepository(WebhookDelivery).findOneBy({ deliveryId });
    if (delivery?.status !== 'received') {
      return;
    }
    const { event, installationGithubId, repositoryGithubId, userGithubId } = delivery;
    if (INSTALLATION_EVENTS.has(event) && installationGithubId) {
      await this.syncQueue.addOrThrow([installationGithubId]);
    } else if (event === AUTHORIZATION_EVENT && userGithubId) {
      await this.signOutEverywhere(userGithubId);
    } else if (event === PUSH_EVENT && repositoryGithubId) {
      // The stored scan is an outbox of its own, so a queue that is down is not an error.
      const scans = await this.scans.scheduleIncremental(repositoryGithubId);
      await this.scanQueue.add(scans, { delayMs: this.pushDelayMs });
    }
    await this.finish(deliveryId, 'processed');
  }

  async markFailed(deliveryId: string): Promise<void> {
    await this.finish(deliveryId, 'failed');
  }

  private async signOutEverywhere(userGithubId: string): Promise<void> {
    const userId = await this.dataSource.transaction((manager) =>
      this.store.forgetUserAccess(manager, userGithubId),
    );
    if (userId) {
      await this.sessions.revokeAll(userId);
    }
  }

  private async finish(deliveryId: string, status: WebhookStatus): Promise<void> {
    await this.dataSource
      .getRepository(WebhookDelivery)
      .update({ deliveryId, status: 'received' }, { status });
  }
}
