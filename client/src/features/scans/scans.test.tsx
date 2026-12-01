import type { RepositoryDetails, ScanSummary } from '@leakguard/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answers, countRequests, mockApi, openApp } from '@/test/app';

const scan: ScanSummary = {
  id: 's1',
  repositoryId: 'r1',
  type: 'initial',
  status: 'completed',
  headSha: '0123456789abcdef',
  filesTotal: 140,
  filesScanned: 130,
  filesSkipped: 10,
  filesTruncated: 0,
  commitsScanned: 75,
  newFindings: 3,
  errorCode: null,
  createdAt: '2026-11-30T10:00:00.000Z',
  startedAt: '2026-11-30T10:00:01.000Z',
  finishedAt: '2026-11-30T10:00:13.000Z',
};
const repository: RepositoryDetails = {
  id: 'r1',
  installationId: 'i1',
  fullName: 'octo-org/demo',
  defaultBranch: 'main',
  isPrivate: false,
  role: 'owner',
  risk: 0.64,
  openFindings: { low: 4, medium: 3, high: 2, critical: 1 },
  lastScan: scan,
};

function answers(scans: ScanSummary[] = [scan], details: Partial<RepositoryDetails> = {}): Answers {
  return {
    'GET /auth/me': { status: 200, body: { id: '1', login: 'octocat', avatarUrl: null } },
    'GET /repositories/r1': { status: 200, body: { ...repository, ...details } },
    'GET /repositories/r1/scans': {
      status: 200,
      body: { items: scans, total: scans.length, page: 1, limit: 10 },
    },
    'GET /scans/s1': { status: 200, body: scan },
  };
}

function active(status: 'queued' | 'running' = 'running', type = scan.type): ScanSummary {
  return {
    ...scan,
    id: 's2',
    type,
    status,
    newFindings: 0,
    createdAt: new Date().toISOString(),
    finishedAt: null,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('repository page', () => {
  it('shows the risk, open findings from the most severe, and scans', async () => {
    mockApi(answers());
    openApp('/repositories/r1');

    expect(await screen.findByRole('heading', { name: 'octo-org/demo' })).toBeInTheDocument();
    expect(screen.getByText('64')).toBeInTheDocument();
    const terms = screen.getAllByRole('term').map(({ textContent }) => textContent);
    expect(terms).toEqual(['Risk index', 'Critical', 'High', 'Medium', 'Low']);

    const table = within(await screen.findByRole('table', { name: 'Scans' }));
    const cells = table.getAllByRole('cell');
    expect(within(cells[0] as HTMLElement).getByRole('link')).toHaveAttribute('href', '/scans/s1');
    expect(cells[2]).toHaveTextContent('Completed');
    expect(cells[3]).toHaveTextContent('12 sec');
  });

  it('offers a scan to owners only', async () => {
    mockApi(answers([scan], { role: 'member' }));
    openApp('/repositories/r1');

    await screen.findByRole('heading', { name: 'octo-org/demo' });
    expect(screen.queryByRole('button', { name: 'Scan now' })).not.toBeInTheDocument();
  });

  it('starts a scan and does not offer another one meanwhile', async () => {
    const api = answers();
    const fetchMock = mockApi(api);
    openApp('/repositories/r1');
    const button = await screen.findByRole('button', { name: 'Scan now' });

    const queued = active('queued', 'manual');
    Object.assign(api, answers([queued, scan], { lastScan: queued }), {
      'POST /repositories/r1/scans': { status: 202, body: queued },
    });
    await userEvent.click(button);

    expect(await screen.findByRole('button', { name: 'Scanning…' })).toBeDisabled();
    expect(await screen.findByText('Queued')).toBeInTheDocument();
    expect(countRequests(fetchMock, 'POST /repositories/r1/scans')).toBe(1);
  });

  it.each([
    [403, undefined, 'Only owners can start a scan.'],
    [404, undefined, 'The repository is no longer available to you.'],
    [409, undefined, 'A scan is already queued or running.'],
    [429, '240', 'The repository was scanned recently. Try again in 4 min.'],
    [429, undefined, 'The repository was scanned recently. Try again later.'],
    [500, undefined, 'Could not start the scan. Try again later.'],
  ])('explains a refusal (%i, Retry-After %s)', async (status, retryAfter, message) => {
    mockApi({
      ...answers(),
      'POST /repositories/r1/scans': {
        status,
        body: {},
        headers: retryAfter ? { 'Retry-After': retryAfter } : {},
      },
    });
    openApp('/repositories/r1');

    await userEvent.click(await screen.findByRole('button', { name: 'Scan now' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('shows the new role after a 403, and keeps the reason', async () => {
    const api = answers();
    mockApi(api);
    openApp('/repositories/r1');
    const button = await screen.findByRole('button', { name: 'Scan now' });

    Object.assign(api, answers([scan], { role: 'member' }), {
      'POST /repositories/r1/scans': { status: 403, body: {} },
    });
    await userEvent.click(button);

    await waitFor(() => expect(button).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('Only owners can start a scan.');
  });

  it('ends the session when the request is refused with 401', async () => {
    mockApi({ ...answers(), 'POST /repositories/r1/scans': { status: 401, body: {} } });
    const { router } = openApp('/repositories/r1');

    await userEvent.click(await screen.findByRole('button', { name: 'Scan now' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });

  it('refreshes the risk when a push scan ends, and stops asking', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // The latest full scan is done, so only the list of scans knows about the active one.
    const api = answers([active('running', 'incremental'), scan]);
    const fetchMock = mockApi(api);
    openApp('/repositories/r1');
    expect(await screen.findByText('Running')).toBeInTheDocument();
    expect(screen.getByText('64')).toBeInTheDocument();

    const done: ScanSummary = { ...scan, id: 's2', type: 'incremental' };
    Object.assign(api, answers([done, scan], { risk: 0.91 }));
    await act(() => vi.advanceTimersByTimeAsync(3_000));

    expect(await screen.findByText('91')).toBeInTheDocument();
    expect(screen.queryByText('Running')).not.toBeInTheDocument();
    const requests = fetchMock.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchMock.mock.calls.length).toBe(requests);
  });

  it('refreshes the risk as soon as either answer reports the end', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const running = active();
    // The repository would ask again only in 12 s.
    const lastScan = { ...running, createdAt: new Date(Date.now() - 60_000).toISOString() };
    const api = answers([running], { lastScan });
    const fetchMock = mockApi(api);
    openApp('/repositories/r1');
    expect(await screen.findByText('Running')).toBeInTheDocument();

    const done: ScanSummary = { ...scan, id: 's2' };
    Object.assign(api, answers([done], { risk: 0.91, lastScan: done }));
    await act(() => vi.advanceTimersByTimeAsync(3_000));

    expect(await screen.findByText('91')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scan now' })).toBeEnabled();
    // The first answer and one refresh: the end is not reported twice.
    expect(countRequests(fetchMock, 'GET /repositories/r1')).toBe(2);
  });

  it('refreshes the risk when one of two active scans ends', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const next = { ...active('queued', 'incremental'), id: 's3' };
    const api = answers([next, active('running', 'incremental')]);
    mockApi(api);
    openApp('/repositories/r1');
    expect(await screen.findByText('Running')).toBeInTheDocument();

    const done: ScanSummary = { ...scan, id: 's2' };
    Object.assign(api, answers([next, done], { risk: 0.91 }));
    await act(() => vi.advanceTimersByTimeAsync(3_000));

    expect(await screen.findByText('91')).toBeInTheDocument();
    expect(screen.getByText('Queued')).toBeInTheDocument();
  });

  it.each([400, 404])('says that a repository is not found (%i)', async (status) => {
    mockApi({ ...answers(), 'GET /repositories/r1': { status, body: {} } });
    openApp('/repositories/r1');
    expect(await screen.findByText('Not found')).toBeInTheDocument();
  });

  it('reports a failure of the list of scans alone', async () => {
    mockApi({ ...answers(), 'GET /repositories/r1/scans': { status: 500, body: {} } });
    openApp('/repositories/r1');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the scans');
    expect(screen.getByText('64')).toBeInTheDocument();
  });

  it('says when there are no scans', async () => {
    mockApi(answers([], { lastScan: null }));
    openApp('/repositories/r1');
    expect(await screen.findByText('No scans yet')).toBeInTheDocument();
  });

  it('keeps the page of the scans in the URL', async () => {
    mockApi({
      ...answers(),
      'GET /repositories/r1/scans': {
        status: 200,
        body: { items: [scan], total: 25, page: 2, limit: 10 },
      },
    });
    const { router } = openApp('/repositories/r1?page=2');

    await userEvent.click(await screen.findByRole('button', { name: 'Previous' }));

    expect(router.state.location.search).toBe('');
  });
});

describe('scan page', () => {
  it('shows the counters and links to the commit', async () => {
    mockApi(answers());
    openApp('/scans/s1');

    expect(await screen.findByText('130')).toBeInTheDocument();
    expect(screen.getByText('12 sec')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'octo-org/demo' })).toHaveAttribute(
      'href',
      '/repositories/r1',
    );
    expect(screen.getByRole('link', { name: 'Commit 0123456' })).toHaveAttribute(
      'href',
      'https://github.com/octo-org/demo/commit/0123456789abcdef',
    );
  });

  it.each([
    ['repository_unavailable', 'The repository is not available on GitHub'],
    ['a_code_from_the_future', 'internal error'],
  ])('explains the failure %s', async (errorCode, message) => {
    mockApi({
      ...answers(),
      'GET /scans/s1': { status: 200, body: { ...scan, status: 'failed', errorCode } },
    });
    openApp('/scans/s1');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText('130')).not.toBeInTheDocument();
  });

  it('waits for the end of a running scan', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = { ...answers(), 'GET /scans/s1': { status: 200, body: active() } };
    mockApi(api);
    openApp('/scans/s1');
    expect(await screen.findByText('Running')).toBeInTheDocument();

    Object.assign(api, answers());
    await act(() => vi.advanceTimersByTimeAsync(3_000));

    expect(await screen.findByText('Completed')).toBeInTheDocument();
    expect(screen.getByText('130')).toBeInTheDocument();
  });

  it('says that a scan is not found', async () => {
    mockApi({ ...answers(), 'GET /scans/s1': { status: 404, body: {} } });
    openApp('/scans/s1');
    expect(await screen.findByText('Not found')).toBeInTheDocument();
  });
});

describe('files checked in part', () => {
  it.each([0, 4])('are mentioned when there are any (%i)', async (filesTruncated) => {
    mockApi({ ...answers(), 'GET /scans/s1': { status: 200, body: { ...scan, filesTruncated } } });
    openApp('/scans/s1');

    await screen.findByText('Files scanned');
    expect(screen.queryAllByText('Files checked in part')).toHaveLength(filesTruncated > 0 ? 1 : 0);
  });
});
