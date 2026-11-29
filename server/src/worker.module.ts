import { Module } from '@nestjs/common';
import { validateWorkerEnv } from './config/env.validation.js';
import { CoreModule } from './core/core.module.js';
import { InstallationSyncModule } from './modules/installations/installation-sync.module.js';

/** Root module of the background worker process. Queue processors are registered here. */
@Module({
  imports: [CoreModule.register(validateWorkerEnv), InstallationSyncModule],
})
export class WorkerModule {}
