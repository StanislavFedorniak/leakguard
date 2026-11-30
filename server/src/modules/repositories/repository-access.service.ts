import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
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
}
