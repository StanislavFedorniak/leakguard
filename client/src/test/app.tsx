import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { createQueryClient } from '@/app/query-client';
import { routes } from '@/app/router';

export type Answers = Record<
  string,
  { status: number; body?: unknown; headers?: Record<string, string> }
>;

/**
 * Answers of the API by "METHOD path", without the query; anything else is a 503.
 * The object is read on every request, so a test may change it meanwhile.
 */
export function mockApi(answers: Answers) {
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const path = typeof input === 'string' ? input.replace('/api/v1', '').split('?')[0] : '';
    const answer = answers[`${init?.method ?? 'GET'} ${path}`] ?? { status: 503, body: {} };
    const body = answer.body === undefined ? null : JSON.stringify(answer.body);
    return new Response(body, { status: answer.status, headers: answer.headers });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Number of requests to "METHOD path", without the query. */
export function countRequests(fetchMock: ReturnType<typeof mockApi>, request: string): number {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const path = typeof input === 'string' ? input.replace('/api/v1', '').split('?')[0] : '';
    return `${init?.method ?? 'GET'} ${path}` === request;
  }).length;
}

/** Renders the whole application at the path. */
export function openApp(path: string) {
  const client = createQueryClient(0);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, client };
}
