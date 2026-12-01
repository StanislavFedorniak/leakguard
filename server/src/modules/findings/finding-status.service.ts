import { canTransition } from '@leakguard/shared';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RepositoryAccessService } from '../repositories/repository-access.service.js';
import { SecretTextPolicy } from '../secret-text/secret-text-policy.js';
import type { ChangeFindingStatusDto } from './change-finding-status.dto.js';
import { FindingStatusChange } from './finding-status-change.entity.js';
import { Finding } from './finding.entity.js';

@Injectable()
export class FindingStatusService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: RepositoryAccessService,
    private readonly texts: SecretTextPolicy,
  ) {}

  /** Returns the id of the stored change. */
  async change(userId: string, findingId: string, dto: ChangeFindingStatusDto): Promise<string> {
    const { from, to } = dto;
    if (!canTransition(from, to)) {
      throw new BadRequestException('A finding is either closed or reopened');
    }
    const comment = dto.comment?.trim() || null;
    if (comment && this.texts.containsSecret(comment)) {
      // Never quotes the comment.
      throw new UnprocessableEntityException('The comment contains a secret');
    }
    return this.dataSource.transaction(async (manager) => {
      const query = manager
        .createQueryBuilder(Finding, 'finding')
        .where('finding.id = :findingId', { findingId })
        // Waits for a user or a scan that is changing the status now.
        .setLock('pessimistic_write');
      const finding = await this.access.restrict(query, 'finding.repositoryId', userId).getOne();
      if (!finding) {
        throw new NotFoundException();
      }
      if (finding.status !== from) {
        throw new ConflictException('The status has been changed meanwhile');
      }
      await manager.update(Finding, finding.id, { status: to });
      const { id } = await manager.save(
        manager.create(FindingStatusChange, {
          findingId: finding.id,
          fromStatus: from,
          toStatus: to,
          changedById: userId,
          comment,
        }),
      );
      return id;
    });
  }
}
