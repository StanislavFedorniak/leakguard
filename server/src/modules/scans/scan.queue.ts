import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';
import { withTimeout } from '../../queue/with-timeout.js';

export interface ScanJob {
  readonly scanId: string;
}

@Injectable()
export class ScanQueue {
  private readonly logger = new Logger(ScanQueue.name);

  constructor(@InjectQueue(QueueName.ScanInitial) private readonly queue: Queue<ScanJob>) {}

  async addOrThrow(scanIds: readonly string[]): Promise<void> {
    if (scanIds.length === 0) {
      return;
    }
    const jobs = scanIds.map((scanId) => ({
      name: 'scan',
      data: { scanId },
      // Adding a scan that is queued, delayed or running does nothing.
      opts: { deduplication: { id: scanId } },
    }));
    await withTimeout(this.queue.addBulk(jobs));
  }

  /** Never fails: what is not queued now is queued by the next sweep. */
  async add(scanIds: readonly string[]): Promise<void> {
    try {
      await this.addOrThrow(scanIds);
    } catch (error) {
      this.logger.error(
        `Scans were not queued: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }
  }
}
