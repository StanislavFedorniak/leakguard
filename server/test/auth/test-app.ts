import { Writable } from 'node:stream';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type {
  GitHubOAuthClient,
  GitHubProfile,
} from '../../src/modules/github/github-oauth-client.js';
import type { GitHubInstallationAccess } from '../../src/modules/github/github-types.js';
import {
  GitHubAccessError,
  type GitHubUserClient,
} from '../../src/modules/github/github-user-client.js';
import { GitHubOAuthError } from '../../src/modules/github/github-oauth-client.js';
import { pkceChallenge } from '../../src/modules/auth/login-attempt-store.js';
import { requireTestDatabaseUrl } from '../database/helpers.js';

export const APP_URL = 'http://app.test';
export const JWT_SECRET = 'fake-jwt-secret-'.repeat(3);
export const WEBHOOK_SECRET = 'fake-webhook-secret-'.repeat(2);

/** Behaves like GitHub: a code works once and only with the verifier of its challenge. */
export class FakeGitHub implements GitHubOAuthClient, GitHubUserClient {
  readonly token = 'ghu_FAKE_TOKEN_FOR_TESTS';
  profile: GitHubProfile = { githubId: '1', login: 'octocat', avatarUrl: null };
  failing = false;
  /** What the signed-in user can access. */
  access: GitHubInstallationAccess[] = [];
  accessFailing = false;
  private readonly challenges = new Map<string, string>();

  authorizeUrl({ state, codeChallenge }: { state: string; codeChallenge: string }): string {
    const code = `code-${state}`;
    this.challenges.set(code, codeChallenge);
    return `https://github.test/authorize?${new URLSearchParams({ state, code }).toString()}`;
  }

  exchangeCode({ code, codeVerifier }: { code: string; codeVerifier: string }): Promise<string> {
    const challenge = this.challenges.get(code);
    this.challenges.delete(code);
    return !this.failing && challenge === pkceChallenge(codeVerifier)
      ? Promise.resolve(this.token)
      : Promise.reject(new GitHubOAuthError('exchange'));
  }

  fetchUser(accessToken: string): Promise<GitHubProfile> {
    return accessToken === this.token
      ? Promise.resolve(this.profile)
      : Promise.reject(new GitHubOAuthError('profile'));
  }

  fetchAccess(accessToken: string): Promise<GitHubInstallationAccess[]> {
    return accessToken === this.token && !this.accessFailing
      ? Promise.resolve(this.access)
      : Promise.reject(new GitHubAccessError());
  }
}

export interface TestApp {
  readonly app: NestExpressApplication;
  readonly baseUrl: string;
  readonly github: FakeGitHub;
  /** Everything written to the log so far. */
  logs(): string;
}

/** Starts the real application with a fake GitHub. */
export async function createTestApp(): Promise<TestApp> {
  const redisUrl = process.env.TEST_REDIS_URL;
  if (!redisUrl) {
    throw new Error('TEST_REDIS_URL is not set');
  }
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
    REDIS_URL: redisUrl,
    APP_URL,
    GITHUB_APP_CLIENT_ID: 'fake-client-id',
    GITHUB_APP_CLIENT_SECRET: 'fake-client-secret',
    GITHUB_APP_SLUG: 'fake-app',
    GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET,
    JWT_SECRET,
    TRUSTED_PROXY_HOPS: '1',
  });

  // The environment is validated when the module is loaded, so it is imported only now.
  const { AppModule } = await import('../../src/app.module.js');
  const { configureApp } = await import('../../src/configure-app.js');
  const { GITHUB_OAUTH_CLIENT } = await import('../../src/modules/github/github-oauth-client.js');
  const { GITHUB_USER_CLIENT } = await import('../../src/modules/github/github-user-client.js');
  const { LOG_DESTINATION } = await import('../../src/logging/logging.module.js');

  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  const github = new FakeGitHub();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GITHUB_OAUTH_CLIENT)
    .useValue(github)
    .overrideProvider(GITHUB_USER_CLIENT)
    .useValue(github)
    .overrideProvider(LOG_DESTINATION)
    .useValue(stream)
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  // One listener for the whole file: otherwise supertest opens and closes one per request.
  await app.listen(0, '127.0.0.1');
  const baseUrl = await app.getUrl();
  return { app, baseUrl, github, logs: () => lines.join('') };
}
