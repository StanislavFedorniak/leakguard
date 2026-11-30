import { Module } from '@nestjs/common';
import { validateWorkerEnv } from './config/env.validation.js';
import { CoreModule } from './core/core.module.js';
import { InstallationSyncModule } from './modules/installations/installation-sync.module.js';
import { MaintenanceModule } from './modules/maintenance/maintenance.module.js';
import { ScanProcessingModule } from './modules/scans/scan-processing.module.js';
import { WebhookProcessingModule } from './modules/webhooks/webhook-processing.module.js';

/** Root module of the background worker process. Queue processors are registered here. */
@Module({
  imports: [
    CoreModule.register(validateWorkerEnv),
    InstallationSyncModule,
    WebhookProcessingModule,
    ScanProcessingModule,
    MaintenanceModule,
  ],
})
export class WorkerModule {}
