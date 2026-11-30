import { Module } from '@nestjs/common';
import { RepositoriesModule } from '../repositories/repositories.module.js';
import { CommentPolicy } from './comment-policy.js';
import { FindingStatusService } from './finding-status.service.js';
import { FindingsController } from './findings.controller.js';
import { FindingsService } from './findings.service.js';

@Module({
  imports: [RepositoriesModule],
  controllers: [FindingsController],
  providers: [CommentPolicy, FindingStatusService, FindingsService],
})
export class FindingsModule {}
