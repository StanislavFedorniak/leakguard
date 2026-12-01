import {
  type FindingDetails,
  type FindingLocation,
  type FindingOccurrenceItem,
  type FindingStatusChangeItem,
  type FindingSummary,
  type Page,
  riskFactors,
} from '@leakguard/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type SelectQueryBuilder } from 'typeorm';
import type { PageQueryDto } from '../../common/page-query.dto.js';
import { RepositoryAccessService } from '../repositories/repository-access.service.js';
import { RepositoryEntity } from '../repositories/repository.entity.js';
import { FindingOccurrence } from './finding-occurrence.entity.js';
import { CUSTOM_RULE_NAME, ON_BRANCH, RISK, RISK_PARAMETERS } from './finding-queries.js';
import { FindingStatusChange } from './finding-status-change.entity.js';
import { Finding } from './finding.entity.js';
import type { ListFindingsDto } from './list-findings.dto.js';

type FindingRow = Omit<
  FindingSummary,
  'location' | 'occurrenceCount' | 'firstSeenAt' | 'lastSeenAt'
> &
  Pick<FindingDetails, 'score' | 'suggestions'> & {
    isPrivate: boolean;
    firstSeenAt: Date;
    lastSeenAt: Date;
  };

interface Places {
  readonly location: FindingLocation;
  readonly occurrenceCount: number;
}

function toSummary(row: FindingRow, places: Places | undefined): FindingSummary {
  return {
    id: row.id,
    repositoryId: row.repositoryId,
    repositoryFullName: row.repositoryFullName,
    kind: row.kind,
    ruleId: row.ruleId,
    customRuleName: row.customRuleName,
    category: row.category,
    severity: row.severity,
    status: row.status,
    maskedPreview: row.maskedPreview,
    onBranch: row.onBranch,
    risk: row.risk,
    location: places?.location ?? null,
    occurrenceCount: places?.occurrenceCount ?? 0,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
  };
}

function toOccurrenceItem(occurrence: FindingOccurrence): FindingOccurrenceItem {
  return {
    id: occurrence.id,
    source: occurrence.source,
    commitSha: occurrence.commitSha,
    path: occurrence.path,
    startLine: occurrence.startLine,
    startColumn: occurrence.startColumn,
    endLine: occurrence.endLine,
    endColumn: occurrence.endColumn,
    ruleId: occurrence.ruleId,
    score: occurrence.score,
    severity: occurrence.severity,
  };
}

function toChangeItem(change: FindingStatusChange): FindingStatusChangeItem {
  const { changedBy } = change;
  return {
    id: change.id,
    from: change.fromStatus,
    to: change.toStatus,
    changedBy: changedBy && { login: changedBy.login, avatarUrl: changedBy.avatarUrl },
    comment: change.comment,
    createdAt: change.createdAt.toISOString(),
  };
}

@Injectable()
export class FindingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: RepositoryAccessService,
  ) {}

  async list(userId: string, query: ListFindingsDto): Promise<Page<FindingSummary>> {
    const { page, limit } = query;
    const builder = this.visible(userId);
    if (query.repositoryId) {
      builder.andWhere('finding.repositoryId = :repositoryId', {
        repositoryId: query.repositoryId,
      });
    }
    if (query.status?.length) {
      builder.andWhere('finding.status IN (:...status)', { status: query.status });
    }
    if (query.severity?.length) {
      builder.andWhere('finding.severity IN (:...severity)', { severity: query.severity });
    }
    if (query.kind) {
      builder.andWhere('finding.kind = :kind', { kind: query.kind });
    }
    if (query.onBranch !== undefined) {
      builder.andWhere(`${ON_BRANCH} = :onBranch`, { onBranch: query.onBranch });
    }
    const total = await builder.getCount();

    this.selectRow(builder);
    if (query.sort === 'risk') {
      builder.orderBy('risk', 'DESC').addOrderBy('finding.lastSeenAt', 'DESC');
    } else {
      builder.orderBy('finding.firstSeenAt', 'DESC');
    }
    const rows = await builder
      // Without a unique last key rows could repeat on two pages.
      .addOrderBy('finding.id')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany<FindingRow>();

    const places = await this.places(rows.map(({ id }) => id));
    return { items: rows.map((row) => toSummary(row, places.get(row.id))), total, page, limit };
  }

  async details(userId: string, id: string): Promise<FindingDetails> {
    const builder = this.visible(userId).andWhere('finding.id = :id', { id });
    const row = await this.selectRow(builder).getRawOne<FindingRow>();
    if (!row) {
      throw new NotFoundException();
    }
    const places = await this.places([row.id]);
    return {
      ...toSummary(row, places.get(row.id)),
      score: row.score,
      suggestions: row.suggestions,
      riskFactors: riskFactors(row),
    };
  }

  async occurrences(
    userId: string,
    findingId: string,
    { page, limit }: PageQueryDto,
  ): Promise<Page<FindingOccurrenceItem>> {
    await this.requireVisible(userId, findingId);
    const [occurrences, total] = await this.dataSource.manager.findAndCount(FindingOccurrence, {
      where: { findingId },
      // `head` precedes `history` in the enum.
      order: { source: 'ASC', severity: 'DESC', path: 'ASC', startLine: 'ASC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items: occurrences.map(toOccurrenceItem), total, page, limit };
  }

  /** The newest first. */
  async statusChanges(
    userId: string,
    findingId: string,
    { page, limit }: PageQueryDto,
  ): Promise<Page<FindingStatusChangeItem>> {
    await this.requireVisible(userId, findingId);
    const [changes, total] = await this.dataSource.manager.findAndCount(FindingStatusChange, {
      where: { findingId },
      relations: { changedBy: true },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items: changes.map(toChangeItem), total, page, limit };
  }

  /** Not limited to what a user sees: for a change the user has just made. */
  async statusChange(id: string): Promise<FindingStatusChangeItem> {
    const change = await this.dataSource.manager.findOneOrFail(FindingStatusChange, {
      where: { id },
      relations: { changedBy: true },
    });
    return toChangeItem(change);
  }

  /** Every read of findings starts here. */
  private visible(userId: string): SelectQueryBuilder<Finding> {
    const builder = this.dataSource.manager
      .createQueryBuilder(Finding, 'finding')
      .innerJoin(RepositoryEntity, 'repo', 'repo.id = finding.repositoryId');
    return this.access.restrict(builder, 'finding.repositoryId', userId);
  }

  private async requireVisible(userId: string, findingId: string): Promise<void> {
    const isVisible = await this.visible(userId)
      .andWhere('finding.id = :findingId', { findingId })
      .getExists();
    if (!isVisible) {
      throw new NotFoundException();
    }
  }

  private selectRow(builder: SelectQueryBuilder<Finding>): SelectQueryBuilder<Finding> {
    return builder
      .select('finding.id', 'id')
      .addSelect('finding.repositoryId', 'repositoryId')
      .addSelect('repo.fullName', 'repositoryFullName')
      .addSelect('repo.isPrivate', 'isPrivate')
      .addSelect('finding.kind', 'kind')
      .addSelect('finding.ruleId', 'ruleId')
      .addSelect(CUSTOM_RULE_NAME, 'customRuleName')
      .addSelect('finding.category', 'category')
      .addSelect('finding.severity', 'severity')
      .addSelect('finding.status', 'status')
      .addSelect('finding.maskedPreview', 'maskedPreview')
      .addSelect('finding.score', 'score')
      .addSelect('finding.suggestions', 'suggestions')
      .addSelect('finding.firstSeenAt', 'firstSeenAt')
      .addSelect('finding.lastSeenAt', 'lastSeenAt')
      .addSelect(ON_BRANCH, 'onBranch')
      .addSelect(RISK, 'risk')
      .setParameters(RISK_PARAMETERS);
  }

  /** One query for the whole page. */
  private async places(findingIds: readonly string[]): Promise<Map<string, Places>> {
    const rows: (FindingLocation & { findingId: string; occurrenceCount: number })[] =
      await this.dataSource.query(
        `SELECT DISTINCT ON (finding_id) finding_id AS "findingId", source,
           commit_sha AS "commitSha", path, start_line AS "startLine", end_line AS "endLine",
           (count(*) OVER (PARTITION BY finding_id))::int AS "occurrenceCount"
         FROM finding_occurrence
         WHERE finding_id = ANY($1::uuid[])
         ORDER BY finding_id, source, severity DESC, path, start_line, id`,
        [findingIds],
      );
    return new Map(
      rows.map(({ findingId, occurrenceCount, ...location }) => [
        findingId,
        { location, occurrenceCount },
      ]),
    );
  }
}
