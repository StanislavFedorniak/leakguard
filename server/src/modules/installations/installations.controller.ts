import { Controller, Get } from '@nestjs/common';
import type { InstallationList } from '@leakguard/shared';
import type { Session } from '../auth/auth.service.js';
import { CurrentSession } from '../auth/session.guard.js';
import { InstallationsService } from './installations.service.js';

@Controller('installations')
export class InstallationsController {
  constructor(private readonly installations: InstallationsService) {}

  @Get()
  list(@CurrentSession() session: Session): Promise<InstallationList> {
    return this.installations.listForUser(session.userId);
  }
}
