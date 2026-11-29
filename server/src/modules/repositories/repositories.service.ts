import type { Page, RepositorySummary } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import type { ListRepositoriesDto } from './list-repositories.dto.js';
import { RepositoryAccessService } from './repository-access.service.js';

/** `%` and `_` are wildcards of LIKE; the user means them literally. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, String.raw`\$&`);
}

@Injectable()
export class RepositoriesService {
  constructor(private readonly access: RepositoryAccessService) {}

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

    const items = repositories.map((repository) => ({
      id: repository.id,
      installationId: repository.installationId,
      fullName: repository.fullName,
      defaultBranch: repository.defaultBranch,
      isPrivate: repository.isPrivate,
    }));
    return { items, total, page, limit };
  }
}
