import { Module } from '@nestjs/common';
import { QueueModule } from '../../queue/queue.module.js';
import { ScanQueue } from './scan.queue.js';
import { ScanScheduler } from './scan-scheduler.service.js';

@Module({
  imports: [QueueModule],
  providers: [ScanQueue, ScanScheduler],
  exports: [ScanQueue, ScanScheduler],
})
export class ScanSchedulingModule {}
