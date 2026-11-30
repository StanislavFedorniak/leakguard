import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';
import type { WebhookDeliveryJob } from './webhook-delivery.queue.js';
import { WebhookDeliveryService } from './webhook-delivery.service.js';

@Processor(QueueName.WebhookDelivery)
export class WebhookDeliveryProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhookDeliveryProcessor.name);

  constructor(private readonly deliveries: WebhookDeliveryService) {
    super();
  }

  async process(job: Job<WebhookDeliveryJob>): Promise<void> {
    const { deliveryId } = job.data;
    try {
      await this.deliveries.process(deliveryId);
    } catch (error) {
      this.logger.warn(
        `Delivery ${deliveryId} not processed: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
        await this.deliveries.markFailed(deliveryId);
      }
      throw error;
    }
  }
}
