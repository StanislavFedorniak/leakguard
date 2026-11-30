import {
  findingRisk,
  type Page,
  type RepositoryDetails,
  repositoryRisk,
  type RepositorySummary,
  type Severity,
} from '@leakguard/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, Not } from 'typeorm';
import { ON_BRANCH } from '../findings/finding-queries.js';
import { Finding } from '../findings/finding.entity.js';
import { Scan } from '../scans/scan.entity.js';
import { toScanSummary } from '../scans/scan-summary.js';
import type { ListRepositoriesDto } from './list-repositories.dto.js';
import { RepositoryAccessService } from './repository-access.service.js';
import type { RepositoryEntity } from './repository.entity.js';

/** `%` and `_` are wildcards of LIKE; the user means them literally. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, String.raw`\$&`);
}

function toSummary(repository: RepositoryEntity): RepositorySummary {
  return {
    id: repository.id,
    installationId: repository.installationId,
    fullName: repository.fullName,
    defaultBranch: repository.defaultBranch,
    isPrivate: repository.isPrivate,
  };
}

@Injectable()
export class RepositoriesService {
  constructor(
    private readonly access: RepositoryAccessService,
    private readonly dataSource: DataSource,
  ) {}

  async list(userId: string, query: ListRepositoriesDto): Promise<Page<RepositorySummary>> {
    const { page, limit, installationId, search } = query;
    const builder = this.access.visibleTo(userId);
    if (installationId) {
      builder.andWhere('repository.installationId = :installationId', { installationId });
    }
    if (search) {
      builder.andWhere('repository.fullName ILIKE :pattern', {
        pattern: `%${escapeLike(search)}%`,
      });
    }
    const [repositories, total] = await builder
      .orderBy('repository.fullName')
      // Names are not unique; without a second key rows could repeat on two pages.
      .addOrderBy('repository.id')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return { items: repositories.map(toSummary), total, page, limit };
  }

  async details(userId: string, repositoryId: string): Promise<RepositoryDetails> {
    const [repository, role] = await Promise.all([
      this.access
        .visibleTo(userId)
        .andWhere('repository.id = :repositoryId', { repositoryId })
        .getOne(),
      this.access.findRole(userId, repositoryId),
    ]);
    if (!repository || !role) {
      throw new NotFoundException();
    }
    const [groups, lastScan] = await Promise.all([
      this.openFindings(repositoryId),
      this.dataSource.manager.findOne(Scan, {
        where: { repositoryId, type: Not('incremental') },
        order: { createdAt: 'DESC', id: 'DESC' },
      }),
    ]);
    const openFindings: Record<Severity, number> = { low: 0, medium: 0, high: 0, critical: 0 };
    for (const { severity, count } of groups) {
      openFindings[severity] += count;
    }
    const { isPrivate } = repository;
    return {
      ...toSummary(repository),
      role,
      risk: repositoryRisk(
        groups.map(({ severity, onBranch, count }) => ({
          risk: findingRisk({ severity, onBranch, isPrivate }),
          count,
        })),
      ),
      openFindings,
      lastScan: lastScan && toScanSummary(lastScan),
    };
  }

  /** Findings of the same risk are counted together. */
  private openFindings(
    repositoryId: string,
  ): Promise<{ severity: Severity; onBranch: boolean; count: number }[]> {
    return this.dataSource.manager
      .createQueryBuilder(Finding, 'finding')
      .select('finding.severity', 'severity')
      .addSelect(ON_BRANCH, 'onBranch')
      .addSelect('CAST(COUNT(*) AS integer)', 'count')
      .where(`finding.repositoryId = :repositoryId AND finding.status = 'open'`, { repositoryId })
      .groupBy('1, 2')
      .getRawMany();
  }
}
