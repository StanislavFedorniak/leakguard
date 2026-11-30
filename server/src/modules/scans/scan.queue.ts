import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';
import { withTimeout } from '../../queue/with-timeout.js';
import type { ScanRef } from './scan-scheduler.service.js';

export interface ScanJob {
  readonly scanId: string;
}

const isPush = ({ type }: ScanRef): boolean => type === 'incremental';

interface AddOptions {
  readonly delayMs?: number;
}

@Injectable()
export class ScanQueue {
  private readonly logger = new Logger(ScanQueue.name);

  constructor(
    @InjectQueue(QueueName.ScanInitial) private readonly fullScans: Queue<ScanJob>,
    // Long full scans must not delay the scans of pushes.
    @InjectQueue(QueueName.ScanIncremental) private readonly pushScans: Queue<ScanJob>,
  ) {}

  async addOrThrow(scans: readonly ScanRef[], options: AddOptions = {}): Promise<void> {
    const pushes = scans.filter(isPush);
    const full = scans.filter((scan) => !isPush(scan));
    await this.addTo(this.pushScans, pushes, options);
    await this.addTo(this.fullScans, full, options);
  }

  /** Never fails: what is not queued now is queued by the next sweep. */
  async add(scans: readonly ScanRef[], options: AddOptions = {}): Promise<void> {
    try {
      await this.addOrThrow(scans, options);
    } catch (error) {
      this.logger.error(
        `Scans were not queued: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }
  }

  private async addTo(
    queue: Queue<ScanJob>,
    scans: readonly ScanRef[],
    { delayMs = 0 }: AddOptions,
  ): Promise<void> {
    if (scans.length === 0) {
      return;
    }
    const jobs = scans.map(({ id: scanId }) => ({
      name: 'scan',
      data: { scanId },
      // Adding a scan that is queued, delayed or running does nothing.
      opts: { deduplication: { id: scanId }, delay: delayMs },
    }));
    await withTimeout(queue.addBulk(jobs));
  }
}
