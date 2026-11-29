import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { DelayedError, type Job } from 'bullmq';
import { QueueName } from '../../queue/queue.constants.js';
import { GitHubAppError } from '../github/github-app-client.js';
import { InstallationReconciler } from './installation-reconciler.service.js';
import type { InstallationSyncJob } from './installation-sync.queue.js';

@Processor(QueueName.InstallationSync)
export class InstallationSyncProcessor extends WorkerHost {
  private readonly logger = new Logger(InstallationSyncProcessor.name);

  constructor(private readonly reconciler: InstallationReconciler) {
    super();
  }

  async process(job: Job<InstallationSyncJob>, token?: string): Promise<void> {
    const { installationId } = job.data;
    try {
      await this.reconciler.reconcile(installationId);
      this.logger.log(`Installation ${installationId} synchronized`);
    } catch (error) {
      const reason = error instanceof GitHubAppError ? error.reason : 'error';
      this.logger.warn(`Installation ${installationId} not synchronized: ${reason}`);
      if (!(error instanceof GitHubAppError)) {
        throw error;
      }
      if (error.reason === 'unavailable') {
        return;
      }
      if (error.retryAt && token) {
        // Does not count as an attempt: the job did nothing wrong.
        await job.moveToDelayed(error.retryAt.getTime(), token);
        throw new DelayedError();
      }
      throw error;
    }
  }
}
