import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { GitHubProfile } from '../github/github-oauth-client.js';
import { User } from './user.entity.js';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  findById(id: string): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  /**
   * Creates the user or refreshes the profile. The key is the numeric GitHub id:
   * a login can be renamed and then taken by somebody else.
   */
  async upsertFromGitHub(profile: GitHubProfile): Promise<User> {
    const { githubId, login, avatarUrl } = profile;
    // ON CONFLICT: two parallel first sign-ins must not fail on the unique key.
    await this.users.upsert({ githubId, login, avatarUrl }, ['githubId']);
    return this.users.findOneByOrFail({ githubId });
  }
}
