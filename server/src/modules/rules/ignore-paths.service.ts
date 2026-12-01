import { validateIgnorePattern } from '@leakguard/detector';
import { type IgnorePathItem, MAX_IGNORE_PATHS } from '@leakguard/shared';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import { isUniqueViolation } from '../../database/unique-violation.js';
import { RepositoryAccessService } from '../repositories/repository-access.service.js';
import { SecretTextPolicy } from '../secret-text/secret-text-policy.js';
import type { AddIgnorePathDto } from './add-ignore-path.dto.js';
import { IgnorePath } from './ignore-path.entity.js';
import { lockRules } from './lock-rules.js';

/** Needs the repository. */
export function toIgnorePathItem(path: IgnorePath): IgnorePathItem {
  const { id, pattern, repositoryId, repository } = path;
  return { id, pattern, repositoryId, repositoryFullName: repository?.fullName ?? null };
}

/** The caller has checked that the user is an owner. */
@Injectable()
export class IgnorePathsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: RepositoryAccessService,
    private readonly texts: SecretTextPolicy,
  ) {}

  async add(
    userId: string,
    installationId: string,
    dto: AddIgnorePathDto,
  ): Promise<IgnorePathItem> {
    const { pattern } = dto;
    const repositoryId = dto.repositoryId ?? null;
    if (this.texts.containsSecret(pattern)) {
      throw new UnprocessableEntityException('The pattern contains a secret');
    }
    const invalid = validateIgnorePattern(pattern);
    if (invalid) {
      throw new UnprocessableEntityException(`Invalid pattern: ${invalid}`);
    }
    if (repositoryId !== null && !(await this.isVisible(userId, installationId, repositoryId))) {
      throw new NotFoundException();
    }
    try {
      return await this.dataSource.transaction(async (manager) => {
        await lockRules(manager, installationId);
        if ((await manager.countBy(IgnorePath, { installationId })) >= MAX_IGNORE_PATHS) {
          throw new ConflictException(`At most ${MAX_IGNORE_PATHS} ignored paths`);
        }
        const path = manager.create(IgnorePath, { installationId, repositoryId, pattern });
        const { id } = await manager.save(path);
        return toIgnorePathItem(
          await manager.findOneOrFail(IgnorePath, {
            where: { id },
            relations: { repository: true },
          }),
        );
      });
    } catch (error) {
      throw isUniqueViolation(error) ? new ConflictException('The path is ignored already') : error;
    }
  }

  async remove(userId: string, installationId: string, id: string): Promise<void> {
    const { manager } = this.dataSource;
    const visible = await this.access.visibleIds(userId, installationId);
    const { affected } = await manager.delete(IgnorePath, [
      { id, installationId, repositoryId: IsNull() },
      { id, installationId, repositoryId: In(visible) },
    ]);
    if (!affected) {
      throw new NotFoundException();
    }
  }

  private isVisible(
    userId: string,
    installationId: string,
    repositoryId: string,
  ): Promise<boolean> {
    return this.access
      .visibleTo(userId)
      .andWhere('repository.id = :repositoryId', { repositoryId })
      .andWhere('repository.installationId = :installationId', { installationId })
      .getExists();
  }
}
