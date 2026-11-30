import type { Page, ScanSummary } from '@leakguard/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { PageQueryDto } from '../../common/page-query.dto.js';
import { RepositoryAccessService } from '../repositories/repository-access.service.js';
import { Scan } from './scan.entity.js';
import { ScanQueue } from './scan.queue.js';
import { type ManualScanResult, ScanScheduler } from './scan-scheduler.service.js';
import { toScanSummary } from './scan-summary.js';

/** What users see and start. `ScanService` runs scans in the worker. */
@Injectable()
export class ScansService {
  constructor(
    @InjectRepository(Scan) private readonly scans: Repository<Scan>,
    private readonly access: RepositoryAccessService,
    private readonly scheduler: ScanScheduler,
    private readonly queue: ScanQueue,
  ) {}

  async list(
    userId: string,
    repositoryId: string,
    { page, limit }: PageQueryDto,
  ): Promise<Page<ScanSummary>> {
    // Otherwise a hidden repository would look like one without scans.
    if (!(await this.access.findRole(userId, repositoryId))) {
      throw new NotFoundException();
    }
    const [scans, total] = await this.scans.findAndCount({
      where: { repositoryId },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items: scans.map(toScanSummary), total, page, limit };
  }

  async details(userId: string, id: string): Promise<ScanSummary> {
    const query = this.scans.createQueryBuilder('scan').where('scan.id = :id', { id });
    const scan = await this.access.restrict(query, 'scan.repositoryId', userId).getOne();
    if (!scan) {
      throw new NotFoundException();
    }
    return toScanSummary(scan);
  }

  /** The caller has checked that the user is an owner. */
  async start(userId: string, repositoryId: string): Promise<ManualScanResult> {
    const result = await this.scheduler.scheduleManual(repositoryId, userId);
    if (result.outcome === 'scheduled') {
      await this.queue.add([result.scan.id]);
    }
    return result;
  }
}
