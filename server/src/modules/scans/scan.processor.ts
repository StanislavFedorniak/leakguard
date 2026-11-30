import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { DelayedError, type Job } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';
import { GitHubAppError } from '../github/github-app-client.js';
import { ScanBusyError, ScanLifecycle } from './scan-lifecycle.service.js';
import type { ScanJob } from './scan.queue.js';
import { ScanService } from './scan.service.js';

const OPTIONS = { concurrency: 2, lockDuration: 60_000 };
/** How soon to look again whether the other scan of the repository has finished. */
const BUSY_DELAY_MS = 3000;

@Injectable()
abstract class ScanJobProcessor extends WorkerHost {
  private readonly logger = new Logger(ScanJobProcessor.name);

  constructor(
    private readonly scans: ScanService,
    private readonly lifecycle: ScanLifecycle,
  ) {
    super();
  }

  async process(job: Job<ScanJob>, token?: string): Promise<void> {
    const { scanId } = job.data;
    try {
      await this.scans.process(scanId);
    } catch (error) {
      if (error instanceof ScanBusyError && token) {
        // Does not count as an attempt, see below.
        await job.moveToDelayed(Date.now() + BUSY_DELAY_MS, token);
        throw new DelayedError();
      }
      const isGitHub = error instanceof GitHubAppError;
      // Only the name: a message may quote a statement with its parameters.
      const reason = isGitHub ? error.reason : error instanceof Error ? error.name : 'unknown';
      this.logger.warn(`Scan ${scanId} not completed: ${reason}`);
      if (isGitHub && error.retryAt && token) {
        await this.lifecycle.requeue(scanId);
        // Does not count as an attempt: the job did nothing wrong.
        await job.moveToDelayed(error.retryAt.getTime(), token);
        throw new DelayedError();
      }
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
        await this.lifecycle.fail(scanId, isGitHub ? 'github_error' : 'internal_error');
      }
      // The original must not get into Redis, where failed jobs keep their message and stack.
      // oxlint-disable-next-line preserve-caught-error
      throw new Error(`Scan failed: ${reason}`);
    }
  }

  /** A job that stalls repeatedly, e.g. because it kills its worker, fails without `process`. */
  @OnWorkerEvent('failed')
  async onFailed(job: Job<ScanJob> | undefined): Promise<void> {
    if (!job?.finishedOn) {
      return; // It will be tried again.
    }
    try {
      await this.lifecycle.fail(job.data.scanId, 'internal_error');
    } catch (error) {
      this.logger.error(
        `Scan ${job.data.scanId} not marked as failed: ${error instanceof Error ? error.name : 'unknown'}`,
      );
    }
  }
}

@Processor(QueueName.ScanInitial, OPTIONS)
export class ScanProcessor extends ScanJobProcessor {}

@Processor(QueueName.ScanIncremental, OPTIONS)
export class IncrementalScanProcessor extends ScanJobProcessor {}
