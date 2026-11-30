import { Module } from '@nestjs/common';
import { QueueModule } from '../../queue/queue.module.js';
import { GitHubAppModule } from '../github/github-app.module.js';
import { InstallationSyncQueueModule } from '../installations/installation-sync-queue.module.js';
import { ScanSchedulingModule } from '../scans/scan-scheduling.module.js';
import { WebhookDeliveryQueueModule } from '../webhooks/webhook-delivery-queue.module.js';
import { MaintenanceProcessor } from './maintenance.processor.js';
import { MaintenanceService } from './maintenance.service.js';

/** Worker side: scheduled tasks. */
@Module({
  imports: [
    QueueModule,
    GitHubAppModule,
    InstallationSyncQueueModule,
    ScanSchedulingModule,
    WebhookDeliveryQueueModule,
  ],
  providers: [MaintenanceService, MaintenanceProcessor],
})
export class MaintenanceModule {}
