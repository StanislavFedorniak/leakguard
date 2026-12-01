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
import { InstallationAccessService } from './installation-access.service.js';

/**
 * Only for owners of the installation in `:installationId`. One the user is not a member of does not
 * exist for them.
 */
@Injectable()
export class InstallationOwnerGuard implements CanActivate {
  constructor(private readonly access: InstallationAccessService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { installationId } = context.switchToHttp().getRequest<Request>().params;
    // Guards run before pipes, so the id has not been validated yet.
    const role = isUUID(installationId, 'all')
      ? await this.access.findRole(sessionOf(context).userId, String(installationId))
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
