import { Module } from '@nestjs/common';
import { WebhookDeliveryQueueModule } from './webhook-delivery-queue.module.js';
import { WebhooksController } from './webhooks.controller.js';
import { WebhooksService } from './webhooks.service.js';

/** API side: verifies and stores webhooks. */
@Module({
  imports: [WebhookDeliveryQueueModule],
  controllers: [WebhooksController],
  providers: [WebhooksService],
})
export class WebhooksModule {}
