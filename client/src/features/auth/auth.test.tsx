import type { CurrentUser } from '@leakguard/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';

const user: CurrentUser = { id: '1', login: 'octocat', avatarUrl: 'https://avatars.test/1' };

/** Answers of the API by "METHOD path"; anything else is a 503. */
function mockApi(answers: Record<string, { status: number; body?: unknown }>) {
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const path = typeof input === 'string' ? input.replace('/api/v1', '') : '';
    const answer = answers[`${init?.method ?? 'GET'} ${path}`] ?? { status: 503, body: {} };
    const body = answer.body === undefined ? null : JSON.stringify(answer.body);
    return new Response(body, { status: answer.status });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, client };
}

const guest = { 'GET /auth/me': { status: 401, body: {} } };
const signedIn = { 'GET /auth/me': { status: 200, body: user } };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('guest', () => {
  it('is sent from a protected page to the login page', async () => {
    mockApi(guest);
    const { router } = open('/repositories');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('signs in through a full page navigation to the server', async () => {
    mockApi(guest);
    open('/login');

    expect(await screen.findByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute(
      'href',
      '/api/v1/auth/github',
    );
  });

  it('sees why the sign-in failed', async () => {
    mockApi(guest);
    open('/login?error=access_denied');

    expect(await screen.findByRole('alert')).toHaveTextContent('You declined the sign-in');
  });

  it('does not see text injected through the URL', async () => {
    mockApi(guest);
    open('/login?error=Call+this+number');

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('signed-in user', () => {
  it('opens a protected page and sees the login', async () => {
    mockApi(signedIn);
    open('/repositories');

    expect(await screen.findByRole('heading', { name: 'Repositories' })).toBeInTheDocument();
    expect(screen.getByText('octocat')).toBeInTheDocument();
  });

  it('does not stay on the login page', async () => {
    mockApi(signedIn);
    const { router } = open('/login');

    await screen.findByRole('heading', { name: 'Repositories' });
    expect(router.state.location.pathname).toBe('/repositories');
  });

  it('signs out, and cached data of the account is removed', async () => {
    mockApi({ ...signedIn, 'POST /auth/logout': { status: 204 } });
    const { router, client } = open('/repositories');
    client.setQueryData(['findings'], ['private']);

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(client.getQueryData(['findings'])).toBeUndefined();
  });

  it('stays signed in when the sign-out fails', async () => {
    mockApi(signedIn);
    open('/repositories');

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not sign out');
    expect(screen.getByText('octocat')).toBeInTheDocument();
  });
});

describe('unavailable API', () => {
  it('is not mistaken for a guest', async () => {
    mockApi({});
    const { router } = open('/repositories');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check your session');
    expect(router.state.location.pathname).toBe('/repositories');
  });
});
