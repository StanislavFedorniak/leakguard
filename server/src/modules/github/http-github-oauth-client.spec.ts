import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnvironmentVariables } from '../../config/env.validation.js';
import { pkceChallenge } from '../auth/login-attempt-store.js';
import { HttpGitHubOAuthClient } from './http-github-oauth-client.js';

const values: Record<string, string> = {
  APP_URL: 'https://app.test',
  GITHUB_APP_CLIENT_ID: 'fake-id',
  GITHUB_APP_CLIENT_SECRET: 'fake-secret',
};
const config = { get: (key: string) => values[key] } as unknown as ConfigService<
  ApiEnvironmentVariables,
  true
>;
const client = new HttpGitHubOAuthClient(config);

function stubFetch(response: () => Response | Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(async () => response());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pkceChallenge', () => {
  it('matches the test vector of RFC 7636, appendix B', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });
});

describe('authorizeUrl', () => {
  it('carries state, PKCE and the callback, but not the client secret', () => {
    const url = new URL(client.authorizeUrl({ state: 's', codeChallenge: 'c' }));

    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'fake-id',
      redirect_uri: 'https://app.test/api/v1/auth/github/callback',
      state: 's',
      code_challenge: 'c',
      code_challenge_method: 'S256',
    });
  });
});

describe('exchangeCode', () => {
  it('sends the PKCE verifier and returns the token', async () => {
    const fetchMock = stubFetch(() => Response.json({ access_token: 'ghu_FAKE' }));

    await expect(client.exchangeCode({ code: 'x', codeVerifier: 'v' })).resolves.toBe('ghu_FAKE');

    const body = fetchMock.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(body.get('code_verifier')).toBe('v');
    expect(body.get('code')).toBe('x');
  });

  it.each([
    ['a GitHub error', () => Response.json({ error: 'bad_verification_code' })],
    ['a non-JSON answer', () => new Response('<html>', { status: 502 })],
    ['a network failure', () => Promise.reject(new Error('connect fake-secret'))],
  ])('hides the details of %s', async (_case, response) => {
    stubFetch(response);

    await expect(client.exchangeCode({ code: 'x', codeVerifier: 'v' })).rejects.toThrow(
      /^GitHub OAuth failed: exchange$/,
    );
  });
});

describe('fetchUser', () => {
  it('maps the profile and keeps the id as a string', async () => {
    stubFetch(() =>
      Response.json({ id: 42, login: 'octocat', avatar_url: 'https://avatars.test/42' }),
    );

    await expect(client.fetchUser('ghu_FAKE')).resolves.toEqual({
      githubId: '42',
      login: 'octocat',
      avatarUrl: 'https://avatars.test/42',
    });
  });

  it('hides the token when GitHub refuses it', async () => {
    stubFetch(() => Response.json({ message: 'Bad credentials' }, { status: 401 }));

    await expect(client.fetchUser('ghu_FAKE')).rejects.toThrow(/^GitHub OAuth failed: profile$/);
  });
});
