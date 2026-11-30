import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REQUEST_REDIS } from '../../redis/redis.module.js';
import { SESSION_TTL_SECONDS } from './auth.constants.js';

const sessionKey = (sid: string): string => `session:${sid}`;
const userKey = (userId: string): string => `user-sessions:${userId}`;

/**
 * Server side of sessions. The JWT alone cannot be withdrawn before it expires;
 * a token is valid only while its session exists here.
 */
@Injectable()
export class SessionStore {
  private readonly logger = new Logger(SessionStore.name);

  constructor(@Inject(REQUEST_REDIS) private readonly redis: Redis) {}

  async create(userId: string): Promise<string> {
    const sid = randomBytes(32).toString('base64url');
    const now = Date.now();
    await this.run(async () => {
      const results = await this.redis
        .multi()
        .set(sessionKey(sid), userId, 'EX', SESSION_TTL_SECONDS)
        // Sorted by expiry, so that expired sessions are dropped from the index on the next sign-in.
        .zremrangebyscore(userKey(userId), '-inf', now)
        .zadd(userKey(userId), now + SESSION_TTL_SECONDS * 1000, sid)
        .expire(userKey(userId), SESSION_TTL_SECONDS)
        .exec();
      const failed = results?.find(([error]) => error)?.[0];
      if (!results || failed) {
        throw failed ?? new Error('Transaction aborted');
      }
    });
    return sid;
  }

  findUserId(sid: string): Promise<string | null> {
    return this.run(() => this.redis.get(sessionKey(sid)));
  }

  async revoke(sid: string, userId: string): Promise<void> {
    await this.run(() =>
      Promise.all([this.redis.del(sessionKey(sid)), this.redis.zrem(userKey(userId), sid)]),
    );
  }

  /** Signs the user out everywhere, e.g. when they withdraw the authorization on GitHub. */
  async revokeAll(userId: string): Promise<void> {
    await this.run(async () => {
      const sids = await this.redis.zrange(userKey(userId), 0, '-1');
      await this.redis.del(userKey(userId), ...sids.map(sessionKey));
    });
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      this.logger.error(`Redis failed: ${error instanceof Error ? error.name : 'unknown'}`);
      // Fail closed: without Redis a revoked session cannot be told from a valid one.
      throw new ServiceUnavailableException('Session storage is unavailable');
    }
  }
}
