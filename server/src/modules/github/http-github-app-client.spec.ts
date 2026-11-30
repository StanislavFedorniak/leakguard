import { createVerify, generateKeyPairSync } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerEnvironmentVariables } from '../../config/env.validation.js';
import { GitHubAppAuth } from './github-app-auth.js';
import { HttpGitHubAppClient } from './http-github-app-client.js';

const TOKEN = 'ghs_FAKE';
/** GitHub issues keys in the PKCS#1 format. */
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PUSHED_AT = '2026-11-30T10:00:00Z';
const pem = keys.privateKey.export({ type: 'pkcs1', format: 'pem' });
const values: Record<string, string> = {
  GITHUB_APP_CLIENT_ID: 'fake-client-id',
  GITHUB_APP_PRIVATE_KEY: Buffer.from(pem).toString('base64'),
};
const config = { get: (key: string) => values[key] } as unknown as ConfigService<
  WorkerEnvironmentVariables,
  true
>;

interface Call {
  readonly path: string;
  readonly authorization: string;
  readonly body: unknown;
  readonly hasDeadline: boolean;
}

let calls: Call[];
let client: HttpGitHubAppClient;

function repository(id: number) {
  return {
    id,
    full_name: `org/repo-${id}`,
    default_branch: 'main',
    private: true,
    pushed_at: PUSHED_AT,
  };
}

function repositories(first: number, count: number) {
  return Array.from({ length: count }, (_, i) => repository(first + i));
}

function stubGitHub(list: (page: number) => Response, token?: () => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      calls.push({
        path: url.pathname,
        authorization: new Headers(init?.headers).get('authorization') ?? '',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        hasDeadline: init?.signal instanceof AbortSignal,
      });
      if (url.pathname.endsWith('/access_tokens')) {
        return (
          token?.() ??
          Response.json(
            {
              token: TOKEN,
              expires_at: new Date(Date.now() + 3_600_000).toISOString(),
              permissions: { metadata: 'read' },
              repository_selection: 'all',
            },
            { status: 201 },
          )
        );
      }
      return list(Number(url.searchParams.get('page')));
    }),
  );
}

function failure(): Promise<unknown> {
  return client.listAllRepositories('7').catch((error: unknown) => error);
}

beforeEach(() => {
  calls = [];
  client = new HttpGitHubAppClient(new GitHubAppAuth(config));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('listAllRepositories', () => {
  it('uses an app token only to get an installation token with minimal rights', async () => {
    stubGitHub(() => Response.json({ total_count: 1, repositories: [repository(1)] }));

    await expect(client.listAllRepositories('7')).resolves.toEqual([
      {
        githubId: '1',
        fullName: 'org/repo-1',
        defaultBranch: 'main',
        isPrivate: true,
        pushedAt: new Date(PUSHED_AT),
      },
    ]);

    const [tokenCall, listCall] = calls;
    expect(tokenCall?.path).toBe('/app/installations/7/access_tokens');
    expect(tokenCall?.body).toEqual({ permissions: { metadata: 'read' } });
    const [header, payload, signature] = (tokenCall?.authorization ?? '')
      .replace(/^bearer /i, '')
      .split('.');
    const verifier = createVerify('RSA-SHA256').update(`${header}.${payload}`);
    expect(verifier.verify(keys.publicKey, signature ?? '', 'base64url')).toBe(true);
    expect(JSON.parse(Buffer.from(payload ?? '', 'base64url').toString())).toMatchObject({
      iss: 'fake-client-id',
    });
    expect(listCall?.path).toBe('/installation/repositories');
    expect(listCall?.authorization).toBe(`token ${TOKEN}`);
    expect(calls.every(({ hasDeadline }) => hasDeadline)).toBe(true);
  });

  it('caches the installation token', async () => {
    stubGitHub(() => Response.json({ total_count: 0, repositories: [] }));

    await client.listAllRepositories('7');
    await client.listAllRepositories('7');

    expect(calls.filter(({ path }) => path.endsWith('/access_tokens'))).toHaveLength(1);
  });

  it('reads all pages', async () => {
    stubGitHub((number) =>
      Response.json({
        total_count: 150,
        repositories: number === 1 ? repositories(1, 100) : repositories(101, 50),
      }),
    );

    await expect(client.listAllRepositories('7')).resolves.toHaveLength(150);
  });

  it('rejects a list that is shorter than GitHub says', async () => {
    stubGitHub(() => Response.json({ total_count: 2, repositories: [repository(1)] }));

    await expect(failure()).resolves.toMatchObject({ reason: 'incomplete' });
  });

  it('does not count a repeated repository twice', async () => {
    stubGitHub(() =>
      Response.json({ total_count: 2, repositories: [repository(1), repository(1)] }),
    );

    await expect(failure()).resolves.toMatchObject({ reason: 'incomplete' });
  });

  it.each([
    ['deleted', 404],
    ['suspended', 403],
  ])('reports a %s installation as unavailable', async (_case, status) => {
    stubGitHub(
      () => Response.json({}),
      () => Response.json({ message: 'x' }, { status }),
    );

    await expect(failure()).resolves.toMatchObject({ reason: 'unavailable', retryAt: null });
  });

  it('waits until the rate limit is reset', async () => {
    const reset = Math.ceil(Date.now() / 1000) + 600;
    const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) };
    stubGitHub(() => Response.json({}, { status: 403, headers }));

    await expect(failure()).resolves.toMatchObject({
      reason: 'rate_limited',
      retryAt: new Date(reset * 1000),
    });
  });

  it('obeys Retry-After of the secondary rate limit', async () => {
    stubGitHub(() => Response.json({}, { status: 403, headers: { 'retry-after': '120' } }));

    const error = await failure();

    expect(error).toMatchObject({ reason: 'rate_limited' });
    const wait = (error as { retryAt: Date }).retryAt.getTime() - Date.now();
    expect(wait).toBeGreaterThan(110_000);
    expect(wait).toBeLessThanOrEqual(120_000);
  });

  it('never retries in the past', async () => {
    stubGitHub(() => Response.json({}, { status: 429, headers: { 'x-ratelimit-reset': '1' } }));

    const error = await failure();

    expect((error as { retryAt: Date }).retryAt.getTime()).toBeGreaterThan(Date.now());
  });

  it.each([
    ['a server error', () => Response.json({ message: TOKEN }, { status: 500 })],
    [
      'a network failure',
      () => {
        throw new Error(`connect ${TOKEN}`);
      },
    ],
  ])('hides the details of %s', async (_case, answer) => {
    stubGitHub(answer);

    const error = await failure();

    expect(error).toMatchObject({ name: 'GitHubAppError', reason: 'failed' });
    expect(String(error)).not.toContain(TOKEN);
    expect(error).not.toHaveProperty('cause');
  });
});

/** Answers requests made as the app itself, by path. */
function stubApp(answers: Record<string, (page: number) => Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      calls.push({
        path: url.pathname,
        authorization: new Headers(init?.headers).get('authorization') ?? '',
        body: undefined,
        hasDeadline: init?.signal instanceof AbortSignal,
      });
      const answer = answers[url.pathname];
      if (!answer) {
        throw new Error(`Unexpected request: ${url.pathname}`);
      }
      return answer(Number(url.searchParams.get('page')));
    }),
  );
}

const status = (code: number, headers: Record<string, string> = {}) =>
  Response.json({ message: TOKEN }, { status: code, headers });

function installation(id: number, overrides: object = {}) {
  return {
    id,
    account: { id: 42, login: 'octo-org', type: 'Organization' },
    suspended_at: null,
    ...overrides,
  };
}

function installations(first: number, count: number) {
  return Array.from({ length: count }, (_, i) => installation(first + i));
}

describe('findInstallation', () => {
  it('reads the installation as the app', async () => {
    stubApp({
      '/app/installations/7': () =>
        Response.json(installation(7, { suspended_at: '2026-11-29T10:00:00Z' })),
    });

    await expect(client.findInstallation('7')).resolves.toEqual({
      githubId: '7',
      accountId: '42',
      accountLogin: 'octo-org',
      accountType: 'organization',
      suspendedAt: new Date('2026-11-29T10:00:00Z'),
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.authorization).toMatch(/^bearer [^.]+\.[^.]+\.[^.]+$/i);
    expect(calls[0]?.hasDeadline).toBe(true);
  });

  it('returns null when it is gone and GitHub still knows the app', async () => {
    stubApp({
      '/app/installations/7': () => status(404),
      '/app': () => Response.json({ id: 1 }),
    });

    await expect(client.findInstallation('7')).resolves.toBeNull();
  });

  it.each([401, 403, 404, 500])(
    'does not take 404 for a deletion when the app itself gets %i',
    async (code) => {
      stubApp({ '/app/installations/7': () => status(404), '/app': () => status(code) });

      await expect(client.findInstallation('7')).rejects.toMatchObject({ reason: 'failed' });
    },
  );

  it.each([401, 403, 500])('fails, so that it is retried, after %i', async (code) => {
    stubApp({ '/app/installations/7': () => status(code) });

    await expect(client.findInstallation('7')).rejects.toMatchObject({ reason: 'failed' });
  });

  it('reports the rate limit', async () => {
    stubApp({ '/app/installations/7': () => status(403, { 'retry-after': '60' }) });

    await expect(client.findInstallation('7')).rejects.toMatchObject({ reason: 'rate_limited' });
  });

  it.each([
    ['an enterprise', { id: 1, slug: 'corp' }],
    ['a missing account', null],
  ])('does not support %s, but does not call it deleted', async (_case, account) => {
    stubApp({ '/app/installations/7': () => Response.json(installation(7, { account })) });

    await expect(client.findInstallation('7')).rejects.toMatchObject({ reason: 'unavailable' });
  });
});

describe('listInstallationIds', () => {
  it('reads all pages', async () => {
    stubApp({
      '/app/installations': (number) =>
        Response.json(number === 1 ? installations(1, 100) : installations(101, 20)),
    });

    const ids = await client.listInstallationIds();

    expect(ids).toHaveLength(120);
    expect(ids.at(-1)).toBe('120');
    expect(calls).toHaveLength(2);
  });

  it.each([401, 403, 404, 500])('fails after %i', async (code) => {
    stubApp({ '/app/installations': () => status(code) });

    await expect(client.listInstallationIds()).rejects.toMatchObject({ reason: 'failed' });
  });
});
