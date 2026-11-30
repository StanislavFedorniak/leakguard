import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpGitHubUserClient } from './http-github-user-client.js';

const TOKEN = 'ghu_FAKE';
const client = new HttpGitHubUserClient();

function installation(id: number, overrides: object = {}) {
  return {
    id,
    account: { id: id + 100, login: `org-${id}`, type: 'Organization' },
    suspended_at: null,
    ...overrides,
  };
}

function repository(id: number, overrides: object = {}) {
  return {
    id,
    full_name: `org/repo-${id}`,
    default_branch: 'main',
    private: true,
    permissions: { admin: false, push: true, pull: true },
    ...overrides,
  };
}

/** Serves `installations` and, for every installation, `repositories`, page by page. */
function stubGitHub(installations: object[], repositories: object[] = []) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const page = Number(url.searchParams.get('page'));
    const perPage = Number(url.searchParams.get('per_page'));
    const slice = (items: object[]) => items.slice((page - 1) * perPage, page * perPage);
    return url.pathname.endsWith('/repositories')
      ? Response.json({ total_count: repositories.length, repositories: slice(repositories) })
      : Response.json({ total_count: installations.length, installations: slice(installations) });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchAccess', () => {
  it('maps installations and repositories', async () => {
    const admin = repository(2, { private: false, permissions: { admin: true, pull: true } });
    stubGitHub([installation(1)], [repository(1), admin]);

    await expect(client.fetchAccess(TOKEN)).resolves.toEqual([
      {
        installation: {
          githubId: '1',
          accountId: '101',
          accountLogin: 'org-1',
          accountType: 'organization',
          suspendedAt: null,
        },
        repositories: [
          {
            githubId: '1',
            fullName: 'org/repo-1',
            defaultBranch: 'main',
            isPrivate: true,
            pushedAt: null,
            isAdmin: false,
          },
          {
            githubId: '2',
            fullName: 'org/repo-2',
            defaultBranch: 'main',
            isPrivate: false,
            pushedAt: null,
            isAdmin: true,
          },
        ],
      },
    ]);
  });

  it('does not assume admin rights when GitHub reports none', async () => {
    stubGitHub([installation(1)], [repository(1, { permissions: undefined })]);

    const [access] = await client.fetchAccess(TOKEN);

    expect(access?.repositories[0]?.isAdmin).toBe(false);
  });

  it('reads all pages', async () => {
    const repositories = Array.from({ length: 201 }, (_, i) => repository(i + 1));
    stubGitHub([installation(1)], repositories);

    const [access] = await client.fetchAccess(TOKEN);

    expect(access?.repositories).toHaveLength(201);
  });

  it('does not ask for repositories of a suspended installation', async () => {
    const fetchMock = stubGitHub(
      [installation(1, { suspended_at: '2026-01-02T03:04:05Z' })],
      [repository(1)],
    );

    const [access] = await client.fetchAccess(TOKEN);

    expect(access?.installation.suspendedAt).toEqual(new Date('2026-01-02T03:04:05Z'));
    expect(access?.repositories).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('skips enterprises and unknown kinds of accounts', async () => {
    stubGitHub([
      installation(1, { account: { id: 1, slug: 'big', name: 'Big' } }),
      installation(2, { account: null }),
      installation(3, { account: { id: 3, login: 'bot', type: 'Bot' } }),
    ]);

    await expect(client.fetchAccess(TOKEN)).resolves.toEqual([]);
  });

  it.each([
    ['a refusal', () => Response.json({ message: `bad ${TOKEN}` }, { status: 401 })],
    ['a network failure', () => Promise.reject(new Error(`connect ${TOKEN}`))],
  ])('hides the details of %s', async (_case, answer) => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => answer()),
    );

    const error: unknown = await client.fetchAccess(TOKEN).catch((reason: unknown) => reason);

    expect(error).toMatchObject({ name: 'GitHubAccessError' });
    expect(String(error)).not.toContain(TOKEN);
    expect(error).not.toHaveProperty('cause');
  });
});
