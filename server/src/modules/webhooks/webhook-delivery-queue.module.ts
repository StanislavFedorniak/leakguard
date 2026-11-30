import { Module } from '@nestjs/common';
import { QueueModule } from '../../queue/queue.module.js';
import { WebhookDeliveryQueue } from './webhook-delivery.queue.js';

@Module({
  imports: [QueueModule],
  providers: [WebhookDeliveryQueue],
  exports: [WebhookDeliveryQueue],
})
export class WebhookDeliveryQueueModule {}
