import { Module } from '@nestjs/common';
import { SessionsModule } from '../auth/sessions.module.js';
import { AccessStore } from '../installations/access-store.js';
import { InstallationSyncQueueModule } from '../installations/installation-sync-queue.module.js';
import { ScanSchedulingModule } from '../scans/scan-scheduling.module.js';
import { WebhookDeliveryProcessor } from './webhook-delivery.processor.js';
import { WebhookDeliveryService } from './webhook-delivery.service.js';

/** Worker side: acts on stored webhooks. */
@Module({
  imports: [SessionsModule, InstallationSyncQueueModule, ScanSchedulingModule],
  providers: [AccessStore, WebhookDeliveryService, WebhookDeliveryProcessor],
})
export class WebhookProcessingModule {}
