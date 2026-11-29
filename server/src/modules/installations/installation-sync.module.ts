import { Module } from '@nestjs/common';
import { GitHubAppModule } from '../github/github-app.module.js';
import { AccessStore } from './access-store.js';
import { InstallationReconciler } from './installation-reconciler.service.js';
import { InstallationSyncProcessor } from './installation-sync.processor.js';

/** Worker side: reconciles installations with GitHub. */
@Module({
  imports: [GitHubAppModule],
  providers: [AccessStore, InstallationReconciler, InstallationSyncProcessor],
})
export class InstallationSyncModule {}
