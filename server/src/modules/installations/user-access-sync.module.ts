import { Module } from '@nestjs/common';
import { QueueModule } from '../../queue/queue.module.js';
import { GitHubModule } from '../github/github.module.js';
import { AccessStore } from './access-store.js';
import { InstallationSyncQueue } from './installation-sync.queue.js';
import { UserAccessSyncService } from './user-access-sync.service.js';

/** API side: copies the access of a user at sign-in. */
@Module({
  imports: [GitHubModule, QueueModule],
  providers: [AccessStore, InstallationSyncQueue, UserAccessSyncService],
  exports: [UserAccessSyncService],
})
export class UserAccessSyncModule {}
