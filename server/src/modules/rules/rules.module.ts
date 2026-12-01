import { Module } from '@nestjs/common';
import { InstallationsModule } from '../installations/installations.module.js';
import { RepositoriesModule } from '../repositories/repositories.module.js';
import { ScanSchedulingModule } from '../scans/scan-scheduling.module.js';
import { SecretTextModule } from '../secret-text/secret-text.module.js';
import { CustomRulesService } from './custom-rules.service.js';
import { IgnorePathsService } from './ignore-paths.service.js';
import { RescansService } from './rescans.service.js';
import { RulesController } from './rules.controller.js';
import { RulesService } from './rules.service.js';
import { RulesetModule } from './ruleset.module.js';

/** API side: rule settings of installations. */
@Module({
  imports: [
    InstallationsModule,
    RepositoriesModule,
    RulesetModule,
    ScanSchedulingModule,
    SecretTextModule,
  ],
  controllers: [RulesController],
  providers: [RulesService, CustomRulesService, IgnorePathsService, RescansService],
})
export class RulesModule {}
