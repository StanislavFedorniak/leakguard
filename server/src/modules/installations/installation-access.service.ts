import type { MemberRole } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { InstallationMember } from './installation-member.entity.js';

@Injectable()
export class InstallationAccessService {
  constructor(
    @InjectRepository(InstallationMember)
    private readonly members: Repository<InstallationMember>,
  ) {}

  /** Null when the user is not a member, or the installation is suspended or deleted. */
  async findRole(userId: string, installationId: string): Promise<MemberRole | null> {
    const member = await this.members.findOneBy({
      userId,
      installationId,
      installation: { suspendedAt: IsNull(), deletedAt: IsNull() },
    });
    return member?.role ?? null;
  }
}
