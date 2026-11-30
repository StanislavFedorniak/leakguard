import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { sessionOf } from '../auth/session.guard.js';
import { RepositoryAccessService } from './repository-access.service.js';

/**
 * Only for owners of the installation the repository in `:repositoryId` belongs to.
 * A repository the user does not see does not exist for them.
 */
@Injectable()
export class RepositoryOwnerGuard implements CanActivate {
  constructor(private readonly access: RepositoryAccessService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { repositoryId } = context.switchToHttp().getRequest<Request>().params;
    // Guards run before pipes, so the id has not been validated yet.
    const role = isUUID(repositoryId, 'all')
      ? await this.access.findRole(sessionOf(context).userId, String(repositoryId))
      : null;
    if (!role) {
      throw new NotFoundException();
    }
    if (role !== 'owner') {
      throw new ForbiddenException('Only owners may do this');
    }
    return true;
  }
}
