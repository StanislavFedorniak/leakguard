import { Module } from '@nestjs/common';
import { QueueModule } from '../../queue/queue.module.js';
import { InstallationSyncQueue } from './installation-sync.queue.js';

@Module({
  imports: [QueueModule],
  providers: [InstallationSyncQueue],
  exports: [InstallationSyncQueue],
})
export class InstallationSyncQueueModule {}
