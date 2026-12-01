import { Module } from '@nestjs/common';
import { GitHubAppModule } from '../github/github-app.module.js';
import { RulesetModule } from '../rules/ruleset.module.js';
import { DetectorFactory } from './detector-factory.service.js';
import { ScanLifecycle } from './scan-lifecycle.service.js';
import { ScanResultStore } from './scan-result-store.js';
import { ScanRunner } from './scan-runner.service.js';
import { IncrementalScanProcessor, ScanProcessor } from './scan.processor.js';
import { ScanService } from './scan.service.js';

/** Worker side: runs scans. */
@Module({
  imports: [GitHubAppModule, RulesetModule],
  providers: [
    DetectorFactory,
    ScanLifecycle,
    ScanResultStore,
    ScanRunner,
    ScanService,
    ScanProcessor,
    IncrementalScanProcessor,
  ],
})
export class ScanProcessingModule {}
