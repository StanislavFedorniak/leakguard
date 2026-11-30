import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SessionStore } from '../auth/session-store.js';
import { AccessStore } from '../installations/access-store.js';
import { InstallationSyncQueue } from '../installations/installation-sync.queue.js';
import { WebhookDelivery, type WebhookStatus } from './webhook-delivery.entity.js';
import { AUTHORIZATION_EVENT, INSTALLATION_EVENTS } from './webhook-event.js';

/** Acts on stored deliveries. */
@Injectable()
export class WebhookDeliveryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly store: AccessStore,
    private readonly sessions: SessionStore,
    private readonly syncQueue: InstallationSyncQueue,
  ) {}

  /** Safe to repeat: everything it does is idempotent. */
  async process(deliveryId: string): Promise<void> {
    const delivery = await this.dataSource.getRepository(WebhookDelivery).findOneBy({ deliveryId });
    if (delivery?.status !== 'received') {
      return;
    }
    const { event, installationGithubId, userGithubId } = delivery;
    if (INSTALLATION_EVENTS.has(event) && installationGithubId) {
      await this.syncQueue.addOrThrow([installationGithubId]);
    } else if (event === AUTHORIZATION_EVENT && userGithubId) {
      await this.signOutEverywhere(userGithubId);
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
