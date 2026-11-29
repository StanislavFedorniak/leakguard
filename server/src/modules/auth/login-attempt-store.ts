import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REQUEST_REDIS } from '../../redis/redis.module.js';
import { LOGIN_TTL_SECONDS } from './auth.constants.js';

const attemptKey = (state: string): string => `login:${state}`;

export interface LoginAttempt {
  readonly state: string;
  readonly codeChallenge: string;
}

/** PKCE (RFC 7636): GitHub gets the hash now and the verifier itself with the code. */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/**
 * Pending sign-ins. The PKCE verifier stays on the server, and `consume` removes
 * the record atomically, so a state works at most once.
 */
@Injectable()
export class LoginAttemptStore {
  constructor(@Inject(REQUEST_REDIS) private readonly redis: Redis) {}

  async create(): Promise<LoginAttempt> {
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    await this.redis.set(attemptKey(state), verifier, 'EX', LOGIN_TTL_SECONDS);
    return { state, codeChallenge: pkceChallenge(verifier) };
  }

  /** Returns the PKCE verifier, or null when the state is unknown, expired or already used. */
  consume(state: string): Promise<string | null> {
    return this.redis.getdel(attemptKey(state));
  }
}
