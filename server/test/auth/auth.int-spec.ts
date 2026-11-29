import { JwtService } from '@nestjs/jwt';
import type { Redis } from 'ioredis';
import request, { type Response } from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionStore } from '../../src/modules/auth/session-store.js';
import { User } from '../../src/modules/users/user.entity.js';
import { REQUEST_REDIS } from '../../src/redis/redis.module.js';
import { createEmptyTestDataSource } from '../database/helpers.js';
import { APP_URL, createTestApp, JWT_SECRET, type TestApp } from './test-app.js';

const API = '/api/v1/auth';

let test: TestApp;
let nextAddress = 1;

beforeAll(async () => {
  const dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
  await dataSource.destroy();
  test = await createTestApp();
});

afterAll(async () => {
  await test.app.close();
});

beforeEach(() => {
  test.github.failing = false;
  test.github.profile = { githubId: '1', login: 'octocat', avatarUrl: null };
  // Every test is another client, so that they do not share one rate limit.
  nextAddress += 1;
});

function http() {
  return request.agent(test.baseUrl).set('X-Forwarded-For', `10.0.0.${nextAddress}`);
}

function plain() {
  return request(test.baseUrl);
}

function cookiesOf(response: Response): string[] {
  const header: unknown = response.headers['set-cookie'];
  return Array.isArray(header) ? header.map(String) : [];
}

/** Value of a Set-Cookie header, as the browser would send it back. */
function cookie(response: Response, name: string): string {
  const found = cookiesOf(response).find((value) => value.startsWith(`${name}=`));
  expect(found, `cookie ${name}`).toBeDefined();
  return found?.split(';')[0] ?? '';
}

async function startLogin(agent = http()) {
  const response = await agent.get(`${API}/github`).expect(302);
  const url = new URL(response.headers.location ?? '');
  return {
    agent,
    loginCookie: cookie(response, 'leakguard_login'),
    code: url.searchParams.get('code') ?? '',
    state: url.searchParams.get('state') ?? '',
  };
}

async function signIn() {
  const { agent, code, state } = await startLogin();
  const response = await agent.get(`${API}/github/callback`).query({ code, state });
  expect(response.headers.location).toBe(`${APP_URL}/repositories`);
  return { agent, response, session: cookie(response, 'leakguard_session') };
}

function expectError(response: Response, reason: string): void {
  expect(response.status).toBe(302);
  expect(response.headers.location).toBe(`${APP_URL}/login?error=${reason}`);
  expect(cookiesOf(response).some((value) => /^leakguard_session=[^;]/.test(value))).toBe(false);
}

function requestMe(token: string) {
  return plain().get(`${API}/me`).set('Cookie', `leakguard_session=${token}`);
}

async function currentClaims() {
  const { session } = await signIn();
  const token = session.split('=')[1] ?? '';
  const claims = new JwtService().decode<{ sid: string; sub: string }>(token);
  return { token, sid: claims.sid, sub: claims.sub };
}

describe('sign-in', () => {
  it('creates the user and the session', async () => {
    const { agent, response } = await signIn();

    const attributes = cookiesOf(response).find((value) => value.startsWith('leakguard_session='));
    expect(attributes).toMatch(/HttpOnly/);
    expect(attributes).toMatch(/SameSite=Lax/);
    const me = await agent.get(`${API}/me`).expect(200);
    expect(me.body).toEqual({ id: expect.any(String), login: 'octocat', avatarUrl: null });
  });

  it('recognises a renamed user by the GitHub id', async () => {
    const first = await (await signIn()).agent.get(`${API}/me`);
    test.github.profile = { githubId: '1', login: 'renamed', avatarUrl: 'https://a.test/1' };
    const second = await (await signIn()).agent.get(`${API}/me`);

    expect(second.body).toEqual({
      id: (first.body as { id: string }).id,
      login: 'renamed',
      avatarUrl: 'https://a.test/1',
    });
  });

  it('never exposes the GitHub token', async () => {
    const { agent, response } = await signIn();
    const me = await agent.get(`${API}/me`);
    const redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
    const keys = await redis.keys('*session*');
    const stored = await Promise.all(
      keys.filter((key) => key.startsWith('session:')).map((key) => redis.get(key)),
    );
    const users = await test.app.get(DataSource).getRepository(User).find();

    const visible = JSON.stringify([response.headers, me.body, keys, stored, users]) + test.logs();
    expect(visible).not.toContain(test.github.token);
  });

  it('keeps the code, the state and the cookies out of the log', async () => {
    const { code, state, agent } = await startLogin();
    const response = await agent.get(`${API}/github/callback`).query({ code, state });
    const session = cookie(response, 'leakguard_session').split('=')[1] ?? '';

    const logs = test.logs();
    expect(logs).toContain('/api/v1/auth/github/callback');
    expect(logs).not.toContain(state);
    expect(logs).not.toContain(session);
  });
});

describe('sign-in rejects', () => {
  it('a state that does not match the cookie', async () => {
    const { agent, code } = await startLogin();

    expectError(
      await agent.get(`${API}/github/callback`).query({ code, state: 'other' }),
      'invalid_state',
    );
  });

  it("another browser's callback (login CSRF)", async () => {
    const attacker = await startLogin();

    expectError(
      await plain()
        .get(`${API}/github/callback`)
        .query({ code: attacker.code, state: attacker.state }),
      'invalid_state',
    );
  });

  it("another browser's callback even when this browser has a sign-in of its own", async () => {
    const attacker = await startLogin();
    const victim = await startLogin();

    expectError(
      await victim.agent
        .get(`${API}/github/callback`)
        .query({ code: attacker.code, state: attacker.state }),
      'invalid_state',
    );
  });

  it('a state the server never issued, even with a matching cookie', async () => {
    expectError(
      await plain()
        .get(`${API}/github/callback`)
        .set('Cookie', 'leakguard_login=made-up')
        .query({ code: 'x', state: 'made-up' }),
      'invalid_state',
    );
  });

  it('a repeated callback', async () => {
    const { agent, code, state, loginCookie } = await startLogin();
    await agent.get(`${API}/github/callback`).query({ code, state }).expect(302);

    expectError(
      await plain().get(`${API}/github/callback`).set('Cookie', loginCookie).query({ code, state }),
      'invalid_state',
    );
  });

  it('a code from another sign-in (PKCE)', async () => {
    const victim = await startLogin();
    const { agent, state } = await startLogin();

    expectError(
      await agent.get(`${API}/github/callback`).query({ code: victim.code, state }),
      'github_error',
    );
  });

  it('repeated query parameters', async () => {
    const { agent, code, state } = await startLogin();

    expectError(
      await agent.get(`${API}/github/callback?code=${code}&state=${state}&state=${state}`),
      'invalid_state',
    );
  });

  it('a refusal of the user', async () => {
    const { agent, state } = await startLogin();

    expectError(
      await agent.get(`${API}/github/callback`).query({ error: 'access_denied', state }),
      'access_denied',
    );
  });

  it('without passing unknown GitHub errors on', async () => {
    const { agent, state } = await startLogin();

    expectError(
      await agent.get(`${API}/github/callback`).query({ error: '<script>', state }),
      'github_error',
    );
  });

  it('a failing GitHub', async () => {
    const { agent, code, state } = await startLogin();
    test.github.failing = true;

    expectError(await agent.get(`${API}/github/callback`).query({ code, state }), 'github_error');
  });

  it('too many attempts from one address', async () => {
    const agent = http();
    const statuses: number[] = [];
    for (let i = 0; i < 25; i++) {
      statuses.push((await agent.get(`${API}/github`)).status);
    }

    expect(statuses.filter((status) => status === 302)).toHaveLength(20);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('session', () => {
  it('is required', async () => {
    const response = await plain().get(`${API}/me`).expect(401);

    expect(response.body).toEqual({ statusCode: 401, message: 'Unauthorized' });
  });

  it('does not apply to public endpoints', async () => {
    await plain().get('/api/v1/health').expect(200);
  });

  it('accepts a genuine token (control for the tests below)', async () => {
    const { sid, sub } = await currentClaims();
    const token = new JwtService().sign(
      { sid },
      { secret: JWT_SECRET, subject: sub, issuer: 'leakguard', expiresIn: 60 },
    );

    await requestMe(token).expect(200);
  });

  it.each([
    ['another key', { secret: 'another-fake-secret-'.repeat(3) }],
    ['another issuer', { issuer: 'somebody-else' }],
    ['another algorithm', { algorithm: 'HS512' as const }],
    ['an expired lifetime', { expiresIn: -1 }],
    ['the id of another user', { subject: '00000000-0000-4000-8000-000000000000' }],
  ])('rejects a token with %s', async (_case, overrides) => {
    const { sid, sub } = await currentClaims();
    const token = new JwtService().sign(
      { sid },
      { secret: JWT_SECRET, subject: sub, issuer: 'leakguard', expiresIn: 60, ...overrides },
    );

    await requestMe(token).expect(401);
  });

  it('rejects an unsigned token (alg: none)', async () => {
    const { token } = await currentClaims();
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');

    await requestMe(`${header}.${token.split('.')[1]}.`).expect(401);
  });

  it('ends on logout, also for a copied cookie', async () => {
    const { agent, session } = await signIn();

    await agent.post(`${API}/logout`).set('Origin', APP_URL).expect(204);

    await plain().get(`${API}/me`).set('Cookie', session).expect(401);
  });

  it('can be revoked on all devices without touching other users', async () => {
    const first = await signIn();
    const second = await signIn();
    test.github.profile = { githubId: '2', login: 'other', avatarUrl: null };
    const other = await signIn();
    const { body } = await first.agent.get(`${API}/me`);

    await test.app.get(SessionStore, { strict: false }).revokeAll((body as { id: string }).id);

    await first.agent.get(`${API}/me`).expect(401);
    await second.agent.get(`${API}/me`).expect(401);
    await other.agent.get(`${API}/me`).expect(200);
  });

  it.each([undefined, 'https://evil.test', 'null', `${APP_URL}.evil.test`])(
    'cannot be ended from origin %s (CSRF)',
    async (origin) => {
      const { agent } = await signIn();
      const req = agent.post(`${API}/logout`);

      await (origin ? req.set('Origin', origin) : req).expect(403);

      await agent.get(`${API}/me`).expect(200);
    },
  );

  it('fails closed and quickly when Redis is unavailable', async () => {
    const { agent } = await signIn();
    const redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
    const get = vi.spyOn(redis, 'get').mockRejectedValue(new Error('connect redis://:fake-pass@h'));

    const response = await agent.get(`${API}/me`);
    get.mockRestore();

    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('fake-pass');
    expect(test.logs()).not.toContain('fake-pass');
  });
});

describe('request Redis client', () => {
  it('gives up instead of waiting for the server to come back', async () => {
    const redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
    const dead = redis.duplicate({ host: '127.0.0.1', port: 1 });
    dead.on('error', () => {});
    const startedAt = Date.now();

    await expect(dead.get('x')).rejects.toThrow();

    expect(Date.now() - startedAt).toBeLessThan(2_000);
    dead.disconnect();
  });
});
