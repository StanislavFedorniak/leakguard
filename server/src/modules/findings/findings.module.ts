import { Module } from '@nestjs/common';
import { RepositoriesModule } from '../repositories/repositories.module.js';
import { SecretTextModule } from '../secret-text/secret-text.module.js';
import { FindingStatusService } from './finding-status.service.js';
import { FindingsController } from './findings.controller.js';
import { FindingsService } from './findings.service.js';

@Module({
  imports: [RepositoriesModule, SecretTextModule],
  controllers: [FindingsController],
  providers: [FindingStatusService, FindingsService],
})
export class FindingsModule {}
