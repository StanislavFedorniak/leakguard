import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { LoginError } from '@leakguard/shared';
import { GITHUB_OAUTH_CLIENT, type GitHubOAuthClient } from '../github/github-oauth-client.js';
import { UserAccessSyncService } from '../installations/user-access-sync.service.js';
import { UsersService } from '../users/users.service.js';
import { LoginAttemptStore } from './login-attempt-store.js';
import { SessionStore } from './session-store.js';

export interface Session {
  readonly userId: string;
  readonly sid: string;
}

export interface CallbackParams {
  readonly code: string | undefined;
  readonly state: string | undefined;
  /** State from the cookie: proves that this browser started the sign-in. */
  readonly cookieState: string | undefined;
  /** Error code GitHub adds when the user declines. */
  readonly error: string | undefined;
  /** Session this browser already has; a successful sign-in replaces it. */
  readonly previousToken: string | undefined;
}

export class LoginFailedError extends Error {
  constructor(readonly reason: LoginError) {
    super(`Login failed: ${reason}`);
    this.name = 'LoginFailedError';
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(GITHUB_OAUTH_CLIENT) private readonly github: GitHubOAuthClient,
    private readonly attempts: LoginAttemptStore,
    private readonly sessions: SessionStore,
    private readonly users: UsersService,
    private readonly accessSync: UserAccessSyncService,
    private readonly jwt: JwtService,
  ) {}

  async startLogin(): Promise<{ state: string; redirectUrl: string }> {
    const { state, codeChallenge } = await this.attempts.create();
    return { state, redirectUrl: this.github.authorizeUrl({ state, codeChallenge }) };
  }

  /** Finishes the sign-in and returns the session token. */
  async finishLogin(params: CallbackParams): Promise<string> {
    const { code, state, cookieState, error, previousToken } = params;
    if (!state || !cookieState || !safeEqual(state, cookieState)) {
      throw new LoginFailedError('invalid_state');
    }
    // Consumed before anything else, so a failed attempt cannot be repeated either.
    const codeVerifier = await this.attempts.consume(state);
    if (!codeVerifier) {
      throw new LoginFailedError('invalid_state');
    }
    if (error || !code) {
      throw new LoginFailedError(error === 'access_denied' ? 'access_denied' : 'github_error');
    }

    // The GitHub token exists only in this scope: it is not stored, logged or returned.
    const accessToken = await this.github.exchangeCode({ code, codeVerifier });
    const user = await this.users.upsertFromGitHub(await this.github.fetchUser(accessToken));
    // Before the session: without a fresh copy of the access there is no sign-in.
    await this.accessSync.syncUser(user, accessToken);
    const sid = await this.sessions.create(user.id);
    const previous = previousToken ? await this.authenticate(previousToken) : null;
    if (previous) {
      await this.logout(previous);
    }
    return this.jwt.signAsync({ sid }, { subject: user.id });
  }

  /** Returns the session of a token, or null when the token or the session is not valid. */
  async authenticate(token: string): Promise<Session | null> {
    let payload: { sub?: unknown; sid?: unknown };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      return null;
    }
    const { sub, sid } = payload;
    if (typeof sub !== 'string' || typeof sid !== 'string') {
      return null;
    }
    const userId = await this.sessions.findUserId(sid);
    return userId === sub ? { userId, sid } : null;
  }

  logout(session: Session): Promise<void> {
    return this.sessions.revoke(session.sid, session.userId);
  }
}
