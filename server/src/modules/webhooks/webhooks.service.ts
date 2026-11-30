import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WebhookDeliveryQueue } from './webhook-delivery.queue.js';
import type { WebhookEvent } from './webhook-event.js';

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly queue: WebhookDeliveryQueue,
  ) {}

  /**
   * Stores the delivery and asks the worker to process it. The stored row is an outbox: if the
   * queue does not answer, the worker finds the row later, so the delivery is still accepted.
   */
  async receive(deliveryId: string, webhook: WebhookEvent): Promise<void> {
    const stored: unknown[] = await this.dataSource.query(
      // A repeated delivery changes nothing, unless processing has failed before.
      `INSERT INTO webhook_delivery
         (delivery_id, event, action, installation_github_id, repository_github_id, user_github_id,
          status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (delivery_id) DO UPDATE SET status = 'received'
       WHERE webhook_delivery.status = 'failed'
       RETURNING id`,
      [
        deliveryId,
        webhook.event,
        webhook.action,
        webhook.installationGithubId,
        webhook.repositoryGithubId,
        webhook.userGithubId,
        webhook.actionable ? 'received' : 'skipped',
      ],
    );
    if (stored.length === 0 || !webhook.actionable) {
      return;
    }
    try {
      await this.queue.add([deliveryId]);
    } catch (error) {
      this.logger.warn(
        `Delivery ${deliveryId} was not queued: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }
  }
}
