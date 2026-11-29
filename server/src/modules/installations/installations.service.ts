import type { InstallationList } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';
import { InstallationMember } from './installation-member.entity.js';

@Injectable()
export class InstallationsService {
  private readonly installUrl: string;

  constructor(
    @InjectRepository(InstallationMember)
    private readonly members: Repository<InstallationMember>,
    config: ConfigService<ApiEnvironmentVariables, true>,
  ) {
    const slug = config.get('GITHUB_APP_SLUG', { infer: true });
    this.installUrl = `https://github.com/apps/${slug}/installations/new`;
  }

  async listForUser(userId: string): Promise<InstallationList> {
    const members = await this.members.find({
      where: { userId },
      relations: { installation: true },
      order: { installation: { accountLogin: 'ASC' } },
    });
    const items = members.map(({ role, installation }) => ({
      id: installation.id,
      accountLogin: installation.accountLogin,
      accountType: installation.accountType,
      role,
      suspended: installation.suspendedAt !== null,
      syncing: installation.suspendedAt === null && installation.repositoriesSyncedAt === null,
    }));
    return { items, installUrl: this.installUrl };
  }
}
