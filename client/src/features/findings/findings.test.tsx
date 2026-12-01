import {
  type FindingDetails,
  type FindingOccurrenceItem,
  type FindingStatusChangeItem,
  type FindingSummary,
  type Page,
  riskFactors,
} from '@leakguard/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answers, countRequests, mockApi, openApp } from '@/test/app';

const REPOSITORY_ID = '0b8f7a52-3d1e-4c55-9a53-1f6f2f0c9a11';
const ID = '5a8f7a52-3d1e-4c55-9a53-1f6f2f0c9a22';

const occurrence: FindingOccurrenceItem = {
  id: 'o1',
  source: 'head',
  commitSha: '0123456789abcdef',
  path: 'src/config.ts',
  startLine: 12,
  startColumn: 1,
  endLine: 12,
  endColumn: 40,
  ruleId: 'github-token',
  score: 0.87,
  severity: 'critical',
};
const summary: FindingSummary = {
  id: ID,
  repositoryId: REPOSITORY_ID,
  repositoryFullName: 'octo-org/demo',
  kind: 'secret',
  ruleId: 'github-token',
  customRuleName: null,
  category: 'vcs-token',
  severity: 'critical',
  status: 'open',
  maskedPreview: 'ghp_****abcd',
  onBranch: true,
  risk: 0.9,
  location: occurrence,
  occurrenceCount: 1,
  firstSeenAt: '2026-11-30T10:00:00.000Z',
  lastSeenAt: '2026-11-30T12:00:00.000Z',
};
const details: FindingDetails = {
  ...summary,
  score: 0.8712,
  suggestions: [],
  riskFactors: riskFactors({ severity: 'critical', isPrivate: false, onBranch: true }),
};
const statusChange: FindingStatusChangeItem = {
  id: 'c1',
  from: 'open',
  to: 'resolved',
  changedBy: { login: 'octocat', avatarUrl: null },
  comment: 'Key rotated',
  createdAt: '2026-11-30T13:00:00.000Z',
};

function page<T>(items: T[], total = items.length): Page<T> {
  return { items, total, page: 1, limit: 20 };
}

function answers(
  change: Partial<FindingDetails> = {},
  history: FindingStatusChangeItem[] = [],
): Answers {
  const finding = { ...details, ...change };
  return {
    'GET /auth/me': { status: 200, body: { id: '1', login: 'octocat', avatarUrl: null } },
    'GET /findings': { status: 200, body: page([{ ...summary, ...change }]) },
    [`GET /findings/${ID}`]: { status: 200, body: finding },
    [`GET /findings/${ID}/occurrences`]: { status: 200, body: page([occurrence]) },
    [`GET /findings/${ID}/status-changes`]: { status: 200, body: page(history) },
  };
}

/** Query of the latest request to the list. */
function lastQuery(fetchMock: ReturnType<typeof mockApi>): URLSearchParams {
  const urls = fetchMock.mock.calls.flatMap(([input]) =>
    typeof input === 'string' && input.startsWith('/api/v1/findings?') ? [input] : [],
  );
  return new URLSearchParams(urls.at(-1)?.split('?')[1]);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('list of findings', () => {
  it('shows open findings by risk', async () => {
    const fetchMock = mockApi(answers());
    openApp('/findings');

    const table = within(await screen.findByRole('table', { name: 'Findings' }));
    expect(table.getByRole('link', { name: 'GitHub token' })).toHaveAttribute(
      'href',
      `/findings/${ID}`,
    );
    expect(table.getByText('ghp_****abcd')).toBeInTheDocument();
    expect(table.getByText('90')).toBeInTheDocument();
    expect(table.getByText('src/config.ts:12')).toBeInTheDocument();
    expect(lastQuery(fetchMock).toString()).toBe('page=1&limit=20&sort=risk&status=open');
  });

  it('sends the filters of the URL', async () => {
    const fetchMock = mockApi(answers());
    openApp(
      `/findings?repository=${REPOSITORY_ID}&status=all&severity=critical&severity=low&kind=secret&place=history&sort=newest&page=2`,
    );

    await screen.findByRole('table');
    const query = lastQuery(fetchMock);
    expect(query.has('status')).toBe(false);
    expect(query.getAll('severity')).toEqual(['low', 'critical']);
    expect(Object.fromEntries(query)).toMatchObject({
      page: '2',
      repositoryId: REPOSITORY_ID,
      kind: 'secret',
      onBranch: 'false',
      sort: 'newest',
    });
  });

  it('keeps the filters in the URL, so that "back" undoes them', async () => {
    const fetchMock = mockApi(answers());
    const { router } = openApp('/findings?page=3');
    await screen.findByRole('table');

    await userEvent.click(screen.getByRole('checkbox', { name: 'High' }));
    expect(router.state.location.search).toBe('?severity=high');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Ignored');
    expect(router.state.location.search).toBe('?status=ignored&severity=high');
    await waitFor(() => expect(lastQuery(fetchMock).get('status')).toBe('ignored'));

    await router.navigate(-1);
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Status' })).toHaveDisplayValue('Open'),
    );
    expect(screen.getByRole('checkbox', { name: 'High' })).toBeChecked();
  });

  it('names the chosen repository and drops it', async () => {
    mockApi({
      ...answers(),
      [`GET /repositories/${REPOSITORY_ID}`]: {
        status: 200,
        body: { id: REPOSITORY_ID, fullName: 'octo-org/demo', lastScan: null },
      },
    });
    const { router } = openApp(`/findings?repository=${REPOSITORY_ID}`);

    expect(await screen.findByRole('link', { name: 'octo-org/demo' })).toHaveAttribute(
      'href',
      `/repositories/${REPOSITORY_ID}`,
    );
    await userEvent.click(screen.getByRole('button', { name: 'All repositories' }));
    expect(router.state.location.search).toBe('');
  });

  it.each([
    ['/findings', 'No open findings'],
    ['/findings?status=all', 'Nothing found'],
  ])('tells why %s is empty', async (path, title) => {
    mockApi({ ...answers(), 'GET /findings': { status: 200, body: page([]) } });
    openApp(path);

    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
  });

  it('reports a failure', async () => {
    mockApi({ ...answers(), 'GET /findings': { status: 500, body: {} } });
    openApp('/findings');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the findings.');
  });

  it.each([
    ['custom', 'Custom rule'],
    ['generic', 'a:b.c'],
  ])('names a rule of the category "%s" without a translation', async (category, name) => {
    mockApi(answers({ ruleId: 'a:b.c', category }));
    openApp('/findings');

    expect(await screen.findByRole('link', { name })).toBeInTheDocument();
  });

  it('names a custom rule', async () => {
    mockApi(answers({ ruleId: 'a', category: 'custom', customRuleName: 'Acme token' }));
    openApp('/findings');

    expect(await screen.findByRole('link', { name: 'Acme token' })).toBeInTheDocument();
  });
});

describe('finding', () => {
  it('shows the factors of the risk, the plan, places and history', async () => {
    mockApi(answers({}, [statusChange, { ...statusChange, id: 'c2', changedBy: null }]));
    openApp(`/findings/${ID}`);

    expect(await screen.findByRole('heading', { name: 'GitHub token' })).toBeInTheDocument();
    const terms = screen.getAllByRole('term').map(({ textContent }) => textContent);
    expect(terms).toEqual(['Risk', 'Impact', 'Visibility', 'Exposure']);
    expect(screen.getByText(/Score of the detector: 0.87/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Revoke the token' })).toBeInTheDocument();
    expect(screen.getByText('Immediately')).toBeInTheDocument();

    expect(await screen.findByRole('link', { name: 'src/config.ts:12' })).toHaveAttribute(
      'href',
      'https://github.com/octo-org/demo/blob/0123456789abcdef/src/config.ts?plain=1#L12',
    );
    const history = within(await screen.findByRole('list', { name: 'History of decisions' }));
    expect(history.getByText(/octocat/)).toBeInTheDocument();
    expect(history.getByText(/The system or a deleted user/)).toBeInTheDocument();
    expect(history.getAllByText('Key rotated')).toHaveLength(2);
  });

  it('lists what to add to .gitignore, and links to no file', async () => {
    mockApi(
      answers({
        kind: 'gitignore',
        ruleId: 'gitignore-missing-env-file',
        category: null,
        score: null,
        maskedPreview: null,
        suggestions: ['.env', '.env.*'],
      }),
    );
    openApp(`/findings/${ID}`);

    expect(await screen.findByText(/^\.env\s+\.env\.\*$/)).toBeInTheDocument();
    expect(screen.queryByText(/Score of the detector/)).not.toBeInTheDocument();
    expect(await screen.findByText('src/config.ts')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /src\/config\.ts/ })).not.toBeInTheDocument();
  });

  it('changes pages of places and history independently', async () => {
    mockApi({
      ...answers(),
      [`GET /findings/${ID}/occurrences`]: { status: 200, body: page([occurrence], 60) },
      [`GET /findings/${ID}/status-changes`]: { status: 200, body: page([statusChange], 60) },
    });
    const { router } = openApp(`/findings/${ID}?history=2`);

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Next' })).toHaveLength(2));
    await userEvent.click(screen.getAllByRole('button', { name: 'Next' })[0] as HTMLElement);
    expect(router.state.location.search).toBe('?history=2&places=2');
  });

  it.each([400, 404])('looks missing when the API answers %i', async (status) => {
    mockApi({ ...answers(), [`GET /findings/${ID}`]: { status, body: {} } });
    openApp(`/findings/${ID}`);

    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});

describe('change of a status', () => {
  const POST = `POST /findings/${ID}/status-changes`;

  it.each([
    ['open', ['Mark as resolved', 'False positive', 'Ignore']],
    ['resolved', ['Reopen']],
    ['false_positive', ['Reopen']],
    ['ignored', ['Reopen']],
  ] as const)('offers the allowed changes of a finding that is %s', async (status, expected) => {
    mockApi(answers({ status }));
    openApp(`/findings/${ID}`);

    await screen.findByRole('heading', { name: 'Decision' });
    for (const name of ['Mark as resolved', 'False positive', 'Ignore', 'Reopen']) {
      expect(screen.queryAllByRole('button', { name })).toHaveLength(
        expected.some((item) => item === name) ? 1 : 0,
      );
    }
    // The plan is for what still needs a decision.
    expect(screen.queryAllByRole('heading', { name: 'What to do' })).toHaveLength(
      status === 'open' ? 1 : 0,
    );
  });

  it('sends what the user saw, and shows the new status with a new history', async () => {
    const api = answers();
    const fetchMock = mockApi(api);
    const { client } = openApp(`/findings/${ID}`);
    client.setQueryData(['repository', REPOSITORY_ID], {});
    const comment = await screen.findByRole('textbox', { name: 'Comment (optional)' });
    await userEvent.type(comment, '  Key rotated ');

    Object.assign(api, answers({ status: 'resolved' }, [statusChange]), {
      [POST]: { status: 201, body: statusChange },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Mark as resolved' }));

    expect(await screen.findByRole('button', { name: 'Reopen' })).toBeInTheDocument();
    expect(await screen.findByText('Key rotated')).toBeInTheDocument();
    await waitFor(() => expect(comment).toHaveValue(''));
    expect(client.getQueryState(['repository', REPOSITORY_ID])?.isInvalidated).toBe(true);

    const sent = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body;
    expect(sent).toBe(JSON.stringify({ from: 'open', to: 'resolved', comment: 'Key rotated' }));
    expect(countRequests(fetchMock, POST)).toBe(1);
  });

  it.each([
    [422, 'The comment contains a secret. Remove it.'],
    [400, 'Could not change the status. Try again later.'],
    [403, 'Could not change the status. Try again later.'],
    [500, 'Could not change the status. Try again later.'],
  ])('explains a refusal (%i) and keeps the comment', async (status, message) => {
    mockApi({ ...answers(), [POST]: { status, body: {} } });
    openApp(`/findings/${ID}`);
    const comment = await screen.findByRole('textbox', { name: 'Comment (optional)' });
    await userEvent.type(comment, 'text');

    await userEvent.click(screen.getByRole('button', { name: 'Ignore' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(comment).toHaveValue('text');
    expect(screen.getByRole('button', { name: 'Ignore' })).toBeEnabled();
  });

  it('shows the decision that came first (409)', async () => {
    const api = answers();
    mockApi(api);
    openApp(`/findings/${ID}`);
    const button = await screen.findByRole('button', { name: 'Ignore' });

    Object.assign(api, answers({ status: 'resolved' }), { [POST]: { status: 409, body: {} } });
    await userEvent.click(button);

    expect(await screen.findByRole('button', { name: 'Reopen' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The status has changed meanwhile.');
  });

  it('hides the finding when the access was removed (404)', async () => {
    const api = answers();
    mockApi(api);
    openApp(`/findings/${ID}`);
    const button = await screen.findByRole('button', { name: 'Ignore' });

    Object.assign(api, {
      [`GET /findings/${ID}`]: { status: 404, body: {} },
      [POST]: { status: 404, body: {} },
    });
    await userEvent.click(button);

    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
    expect(screen.queryByText('ghp_****abcd')).not.toBeInTheDocument();
  });

  it('ends the session (401)', async () => {
    mockApi({ ...answers(), [POST]: { status: 401, body: {} } });
    const { router } = openApp(`/findings/${ID}`);

    await userEvent.click(await screen.findByRole('button', { name: 'Ignore' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });
});

describe('navigation', () => {
  it('leads to the sections and marks the current one', async () => {
    mockApi(answers());
    openApp('/findings');

    expect(await screen.findByRole('link', { name: 'Findings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Repositories' })).toHaveAttribute(
      'href',
      '/repositories',
    );
  });

  it('is absent for a guest', async () => {
    mockApi({ 'GET /auth/me': { status: 401, body: {} } });
    openApp('/login');

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('link', { name: 'Findings' })).not.toBeInTheDocument();
  });
});
