import type {
  FindingDetails,
  FindingOccurrenceItem,
  FindingStatusChangeItem,
  FindingSummary,
  Page,
} from '@leakguard/shared';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { PageQueryDto } from '../../common/page-query.dto.js';
import type { Session } from '../auth/auth.service.js';
import { CurrentSession } from '../auth/session.guard.js';
import { ChangeFindingStatusDto } from './change-finding-status.dto.js';
import { FindingStatusService } from './finding-status.service.js';
import { FindingsService } from './findings.service.js';
import { ListFindingsDto } from './list-findings.dto.js';

@Controller('findings')
export class FindingsController {
  constructor(
    private readonly findings: FindingsService,
    private readonly statuses: FindingStatusService,
  ) {}

  @Get()
  list(
    @CurrentSession() session: Session,
    @Query() query: ListFindingsDto,
  ): Promise<Page<FindingSummary>> {
    return this.findings.list(session.userId, query);
  }

  @Get(':id')
  details(
    @CurrentSession() session: Session,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<FindingDetails> {
    return this.findings.details(session.userId, id);
  }

  @Get(':id/occurrences')
  occurrences(
    @CurrentSession() session: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PageQueryDto,
  ): Promise<Page<FindingOccurrenceItem>> {
    return this.findings.occurrences(session.userId, id, query);
  }

  @Get(':id/status-changes')
  statusChanges(
    @CurrentSession() session: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PageQueryDto,
  ): Promise<Page<FindingStatusChangeItem>> {
    return this.findings.statusChanges(session.userId, id, query);
  }

  @Post(':id/status-changes')
  async changeStatus(
    @CurrentSession() session: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChangeFindingStatusDto,
  ): Promise<FindingStatusChangeItem> {
    return this.findings.statusChange(await this.statuses.change(session.userId, id, body));
  }
}
