import type { Page, RepositoryDetails, RepositorySummary } from '@leakguard/shared';
import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import type { Session } from '../auth/auth.service.js';
import { CurrentSession } from '../auth/session.guard.js';
import { ListRepositoriesDto } from './list-repositories.dto.js';
import { RepositoriesService } from './repositories.service.js';

@Controller('repositories')
export class RepositoriesController {
  constructor(private readonly repositories: RepositoriesService) {}

  @Get()
  list(
    @CurrentSession() session: Session,
    @Query() query: ListRepositoriesDto,
  ): Promise<Page<RepositorySummary>> {
    return this.repositories.list(session.userId, query);
  }

  @Get(':repositoryId')
  details(
    @CurrentSession() session: Session,
    @Param('repositoryId', ParseUUIDPipe) repositoryId: string,
  ): Promise<RepositoryDetails> {
    return this.repositories.details(session.userId, repositoryId);
  }
}
