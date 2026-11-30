import type { Page, ScanSummary } from '@leakguard/shared';
import {
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { PageQueryDto } from '../../common/page-query.dto.js';
import type { Session } from '../auth/auth.service.js';
import { CurrentSession } from '../auth/session.guard.js';
import { RepositoryOwnerGuard } from '../repositories/repository-owner.guard.js';
import { ScansService } from './scans.service.js';
import { toScanSummary } from './scan-summary.js';

@Controller()
export class ScansController {
  constructor(private readonly scans: ScansService) {}

  @Get('repositories/:repositoryId/scans')
  list(
    @CurrentSession() session: Session,
    @Param('repositoryId', ParseUUIDPipe) repositoryId: string,
    @Query() query: PageQueryDto,
  ): Promise<Page<ScanSummary>> {
    return this.scans.list(session.userId, repositoryId, query);
  }

  @UseGuards(RepositoryOwnerGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('repositories/:repositoryId/scans')
  async start(
    @CurrentSession() session: Session,
    @Param('repositoryId', ParseUUIDPipe) repositoryId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ScanSummary> {
    const result = await this.scans.start(session.userId, repositoryId);
    if (result.outcome === 'active') {
      throw new ConflictException('A scan is already queued or running');
    }
    if (result.outcome === 'too_soon') {
      res.setHeader('Retry-After', result.retryAfterSeconds);
      throw new HttpException('Scanned too recently', HttpStatus.TOO_MANY_REQUESTS);
    }
    return toScanSummary(result.scan);
  }

  @Get('scans/:id')
  details(
    @CurrentSession() session: Session,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ScanSummary> {
    return this.scans.details(session.userId, id);
  }
}
