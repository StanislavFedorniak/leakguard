import { Module } from '@nestjs/common';
import { GitHubModule } from '../github/github.module.js';
import { AccessStore } from './access-store.js';
import { InstallationSyncQueueModule } from './installation-sync-queue.module.js';
import { UserAccessSyncService } from './user-access-sync.service.js';

/** API side: copies the access of a user at sign-in. */
@Module({
  imports: [GitHubModule, InstallationSyncQueueModule],
  providers: [AccessStore, UserAccessSyncService],
  exports: [UserAccessSyncService],
})
export class UserAccessSyncModule {}
