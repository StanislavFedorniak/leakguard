import { Injectable, Logger } from '@nestjs/common';
import { GitHubAppError } from '../github/github-app-client.js';
import { ScanLifecycle } from './scan-lifecycle.service.js';
import { ScanNotSavedError, ScanResultStore } from './scan-result-store.js';
import { ScanRunner } from './scan-runner.service.js';

@Injectable()
export class ScanService {
  private readonly logger = new Logger(ScanService.name);

  constructor(
    private readonly lifecycle: ScanLifecycle,
    private readonly runner: ScanRunner,
    private readonly store: ScanResultStore,
  ) {}

  /** Safe to repeat. Throws what a later attempt may fix; the rest ends the scan as failed. */
  async process(scanId: string): Promise<void> {
    const target = await this.lifecycle.start(scanId);
    if (!target) {
      return;
    }
    if (!target.isAccessible) {
      await this.lifecycle.fail(scanId, 'repository_unavailable');
      return;
    }
    try {
      const outcome = await this.runner.run(target);
      await this.store.save(target, outcome);
      this.logger.log(
        `Scan ${scanId} completed: ${outcome.filesScanned} of ${outcome.filesTotal} files, ` +
          `${outcome.commits.length} commits, ${outcome.findings.length} findings`,
      );
    } catch (error) {
      if (error instanceof ScanNotSavedError && error.reason === 'finished') {
        return;
      }
      const isUnavailable =
        error instanceof ScanNotSavedError ||
        (error instanceof GitHubAppError && error.reason === 'unavailable');
      if (!isUnavailable) {
        throw error;
      }
      this.logger.warn(`Scan ${scanId} stopped: the repository is not available`);
      await this.lifecycle.fail(scanId, 'repository_unavailable');
    }
  }
}
