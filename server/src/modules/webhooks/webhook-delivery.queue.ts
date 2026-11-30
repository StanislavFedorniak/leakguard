import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';
import { withTimeout } from '../../queue/with-timeout.js';

export interface WebhookDeliveryJob {
  /** `X-GitHub-Delivery`. */
  readonly deliveryId: string;
}

@Injectable()
export class WebhookDeliveryQueue {
  constructor(
    @InjectQueue(QueueName.WebhookDelivery) private readonly queue: Queue<WebhookDeliveryJob>,
  ) {}

  async add(deliveryIds: readonly string[]): Promise<void> {
    if (deliveryIds.length === 0) {
      return;
    }
    const jobs = deliveryIds.map((deliveryId) => ({
      name: 'process',
      data: { deliveryId },
      // Not `jobId`: a finished job stays in Redis and would block a repeated delivery.
      opts: { deduplication: { id: deliveryId } },
    }));
    await withTimeout(this.queue.addBulk(jobs));
  }
}
