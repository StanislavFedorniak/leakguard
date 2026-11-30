import type { InstallationList, InstallationSummary, RepositorySummary } from '@leakguard/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answers, mockApi, openApp } from '@/test/app';

const installation: InstallationSummary = {
  id: 'i1',
  accountLogin: 'octo-org',
  accountType: 'organization',
  role: 'owner',
  suspended: false,
  syncing: false,
};
const repository: RepositorySummary = {
  id: 'r1',
  installationId: 'i1',
  fullName: 'octo-org/demo',
  defaultBranch: 'develop',
  isPrivate: true,
};
const installUrl = 'https://github.com/apps/fake-app/installations/new';

function answers(
  items: InstallationList['items'],
  repositories: RepositorySummary[] = [],
  total = repositories.length,
): Answers {
  return {
    'GET /auth/me': { status: 200, body: { id: '1', login: 'octocat', avatarUrl: null } },
    'GET /installations': { status: 200, body: { items, installUrl } },
    'GET /repositories': {
      status: 200,
      body: { items: repositories, total, page: 1, limit: 20 },
    },
  };
}

function requestedRepositories(fetchMock: ReturnType<typeof mockApi>): URLSearchParams[] {
  return fetchMock.mock.calls
    .map(([input]) => (typeof input === 'string' ? input : ''))
    .filter((url) => url.includes('/repositories?'))
    .map((url) => new URL(url, 'http://app.test').searchParams);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('repositories page', () => {
  it('offers to install the app when it is not installed anywhere', async () => {
    const fetchMock = mockApi(answers([]));
    openApp('/repositories');

    expect(await screen.findByRole('link', { name: 'Install on GitHub' })).toHaveAttribute(
      'href',
      installUrl,
    );
    expect(requestedRepositories(fetchMock)).toEqual([]);
  });

  it('shows installations with roles, and repositories', async () => {
    mockApi(answers([installation], [repository]));
    openApp('/repositories');

    const accounts = within(await screen.findByRole('list', { name: 'Accounts' }));
    expect(accounts.getByText('octo-org')).toBeInTheDocument();
    expect(accounts.getByText('Owner')).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: 'octo-org/demo' });
    expect(link).toHaveAttribute('href', '/repositories/r1');
    const external = screen.getByRole('link', { name: 'octo-org/demo on GitHub' });
    expect(external).toHaveAttribute('href', 'https://github.com/octo-org/demo');
    expect(external).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('develop')).toBeInTheDocument();
    expect(screen.getByText('Private')).toBeInTheDocument();
  });

  it('refreshes the access through the sign-in', async () => {
    mockApi(answers([installation], [repository]));
    openApp('/repositories');

    expect(await screen.findByRole('link', { name: 'Refresh access' })).toHaveAttribute(
      'href',
      '/api/v1/auth/github',
    );
  });

  it('marks suspended installations and those that are still synchronized', async () => {
    mockApi(
      answers([
        { ...installation, suspended: true },
        { ...installation, id: 'i2', syncing: true },
      ]),
    );
    openApp('/repositories');

    expect(await screen.findByText('Suspended')).toBeInTheDocument();
    expect(screen.getByText('Checking role…')).toBeInTheDocument();
  });

  it('searches, and keeps the filters in the URL', async () => {
    const fetchMock = mockApi(answers([installation], [repository]));
    const { router } = openApp('/repositories?page=2');

    await userEvent.type(await screen.findByRole('searchbox'), ' demo {Enter}');
    await userEvent.selectOptions(screen.getByLabelText('Account'), 'octo-org');

    expect(router.state.location.search).toBe('?installation=i1&search=demo');
    const last = requestedRepositories(fetchMock).at(-1);
    expect(Object.fromEntries(last ?? [])).toEqual({
      page: '1',
      limit: '20',
      installationId: 'i1',
      search: 'demo',
    });
  });

  it('tells "nothing found" from "no repositories"', async () => {
    mockApi(answers([installation]));
    openApp('/repositories?search=x');
    expect(await screen.findByText('Nothing found')).toBeInTheDocument();
  });

  it('says when there are no repositories at all', async () => {
    mockApi(answers([installation]));
    openApp('/repositories');
    expect(await screen.findByText('No repositories')).toBeInTheDocument();
  });

  it('moves between pages', async () => {
    const fetchMock = mockApi(answers([installation], [repository], 45));
    const { router } = openApp('/repositories?page=2');

    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(router.state.location.search).toBe('?page=3');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(requestedRepositories(fetchMock).at(-1)?.get('page')).toBe('3');
  });

  it.each([
    [21, '?page=2'],
    [5, ''],
  ])('leads back from a page that does not exist any more (total %i)', async (total, search) => {
    mockApi(answers([installation], [], total));
    const { router } = openApp('/repositories?page=9');

    await userEvent.click(await screen.findByRole('button', { name: 'Previous' }));

    expect(router.state.location.search).toBe(search);
  });

  it('reports a failure of either request', async () => {
    const all = answers([installation], [repository]);
    mockApi({ ...all, 'GET /repositories': { status: 500, body: {} } });
    openApp('/repositories');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the repositories');
  });
});
