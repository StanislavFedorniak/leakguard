import type { MemberRole } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type ObjectLiteral, Repository, type SelectQueryBuilder } from 'typeorm';
import { InstallationMember } from '../installations/installation-member.entity.js';
import { RepositoryAccess } from './repository-access.entity.js';
import { RepositoryEntity } from './repository.entity.js';

/** The only place that decides which repositories a user sees. */
@Injectable()
export class RepositoryAccessService {
  constructor(
    @InjectRepository(RepositoryEntity)
    private readonly repositories: Repository<RepositoryEntity>,
  ) {}

  /** Query over the visible repositories, alias `repository`. Every read starts from it. */
  visibleTo(userId: string): SelectQueryBuilder<RepositoryEntity> {
    return (
      this.repositories
        .createQueryBuilder('repository')
        .innerJoin(
          RepositoryAccess,
          'access',
          'access.repositoryId = repository.id AND access.userId = :accessUserId',
          { accessUserId: userId },
        )
        // A resumed installation shows its repositories again, so their access rows are kept.
        .innerJoin(
          'repository.installation',
          'installation',
          'installation.suspendedAt IS NULL AND installation.deletedAt IS NULL',
        )
        .where('repository.removedAt IS NULL')
    );
  }

  /** Limits a query to the visible repositories. `column` holds the id of a repository. */
  restrict<T extends ObjectLiteral>(
    query: SelectQueryBuilder<T>,
    column: 'finding.repositoryId' | 'scan.repositoryId',
    userId: string,
  ): SelectQueryBuilder<T> {
    const visible = this.visibleTo(userId).select('repository.id');
    return query
      .andWhere(`${column} IN (${visible.getQuery()})`)
      .setParameters(visible.getParameters());
  }

  /** The visible repositories of an installation. */
  async visibleIds(userId: string, installationId: string): Promise<string[]> {
    const rows = await this.visibleTo(userId)
      .andWhere('repository.installationId = :installationId', { installationId })
      .select('repository.id', 'id')
      .getRawMany<{ id: string }>();
    return rows.map(({ id }) => id);
  }

  /** Null when the user does not see the repository. */
  async findRole(userId: string, repositoryId: string): Promise<MemberRole | null> {
    const row = await this.visibleTo(userId)
      .leftJoin(
        InstallationMember,
        'member',
        'member.installationId = installation.id AND member.userId = :accessUserId',
      )
      .andWhere('repository.id = :repositoryId', { repositoryId })
      .select('member.role', 'role')
      .getRawOne<{ role: MemberRole | null }>();
    return row ? (row.role ?? 'member') : null;
  }
}
