import type { CustomRuleItem, IgnorePathItem, RuleSettings } from '@leakguard/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answers, countRequests, mockApi, openApp } from '@/test/app';

const acme: CustomRuleItem = {
  id: 'c1',
  name: 'Acme token',
  pattern: 'acme_([A-Za-z0-9]{24})',
  caseInsensitive: false,
  confidence: 0.6,
  keywords: ['acme_'],
  credentialClass: 'limited',
  enabled: true,
};
const docs: IgnorePathItem = {
  id: 'p1',
  pattern: 'docs/*',
  repositoryId: null,
  repositoryFullName: null,
};
const own: IgnorePathItem = {
  id: 'p2',
  pattern: 'data/',
  repositoryId: 'r1',
  repositoryFullName: 'octo-org/demo',
};
const settings: RuleSettings = {
  role: 'owner',
  builtinRules: [
    { id: 'github-token', category: 'vcs-token', enabled: true },
    { id: 'jwt', category: 'jwt', enabled: false },
    { id: 'committed-env-file', category: null, enabled: true },
  ],
  customRules: [acme],
  ignorePaths: [docs, own],
  outdated: { total: 0, scanning: 0 },
};
const RULES = '/installations/i1/rules';

function answers(change: Partial<RuleSettings> = {}): Answers {
  return {
    'GET /auth/me': { status: 200, body: { id: '1', login: 'octocat', avatarUrl: null } },
    'GET /installations': {
      status: 200,
      body: {
        items: [
          {
            id: 'i1',
            accountLogin: 'octo-org',
            accountType: 'organization',
            role: 'owner',
            suspended: false,
            syncing: false,
          },
        ],
        installUrl: 'https://github.com/apps/x/installations/new',
      },
    },
    'GET /repositories': {
      status: 200,
      body: {
        items: [
          {
            id: 'r1',
            installationId: 'i1',
            fullName: 'octo-org/demo',
            defaultBranch: 'main',
            isPrivate: true,
          },
        ],
        total: 1,
        page: 1,
        limit: 100,
      },
    },
    [`GET ${RULES}`]: { status: 200, body: { ...settings, ...change } },
  };
}

function bodyOf(fetchMock: ReturnType<typeof mockApi>, method: string): unknown {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === method);
  const body = call?.[1]?.body;
  return typeof body === 'string' ? JSON.parse(body) : undefined;
}

/** `userEvent.type` gives braces and brackets a meaning of their own. */
async function fill(label: string, text: string, container = screen.getByRole('form')) {
  const field = within(container).getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.click(field);
  await userEvent.paste(text);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('rules page', () => {
  it('shows the rules of an account', async () => {
    mockApi(answers());
    openApp(RULES);

    expect(await screen.findByRole('heading', { name: 'Rules of octo-org' })).toBeInTheDocument();
    const secrets = within(screen.getByRole('group', { name: 'Secrets' }));
    expect(secrets.getByRole('checkbox', { name: 'GitHub token' })).toBeChecked();
    expect(secrets.getByRole('checkbox', { name: 'JWT' })).not.toBeChecked();
    const files = within(screen.getByRole('group', { name: 'Configuration files' }));
    expect(files.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('table', { name: 'Custom rules' })).toHaveTextContent('Acme token');
    const ignored = within(screen.getByRole('table', { name: 'Ignored paths' }));
    expect(ignored.getByRole('link', { name: 'octo-org/demo' })).toHaveAttribute(
      'href',
      '/repositories/r1',
    );
  });

  it('is read-only for members', async () => {
    mockApi(answers({ role: 'member', outdated: { total: 1, scanning: 0 } }));
    openApp(RULES);

    expect(await screen.findByText('Only owners can change the rules.')).toBeInTheDocument();
    for (const checkbox of screen.getAllByRole('checkbox')) {
      expect(checkbox).toBeDisabled();
    }
    expect(within(screen.getByRole('article')).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('does not exist for strangers', async () => {
    mockApi({ ...answers(), [`GET ${RULES}`]: { status: 404, body: {} } });
    openApp(RULES);

    expect(await screen.findByText('Not found')).toBeInTheDocument();
  });

  it('is linked from the accounts', async () => {
    mockApi(answers());
    openApp('/repositories');

    expect(await screen.findByRole('link', { name: 'Rules of octo-org' })).toHaveAttribute(
      'href',
      RULES,
    );
  });
});

describe('built-in rules', () => {
  it('are switched, and shown as the server has stored them', async () => {
    const api = answers();
    const fetchMock = mockApi(api);
    openApp(RULES);
    const jwt = await screen.findByRole('checkbox', { name: 'JWT' });

    const [first, , last] = settings.builtinRules;
    Object.assign(
      api,
      answers({ builtinRules: [first!, { id: 'jwt', category: 'jwt', enabled: true }, last!] }),
      { [`PUT ${RULES}/builtin/jwt`]: { status: 204 } },
    );
    await userEvent.click(jwt);

    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'JWT' })).toBeChecked());
    expect(bodyOf(fetchMock, 'PUT')).toEqual({ enabled: true });
  });

  it('become read-only when the role is lost', async () => {
    const api = answers();
    mockApi(api);
    openApp(RULES);
    const jwt = await screen.findByRole('checkbox', { name: 'JWT' });

    Object.assign(api, answers({ role: 'member' }), {
      [`PUT ${RULES}/builtin/jwt`]: { status: 403, body: {} },
    });
    await userEvent.click(jwt);

    expect(await screen.findByRole('alert')).toHaveTextContent('Only owners can change the rules.');
    expect(screen.getByRole('checkbox', { name: 'JWT' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'JWT' })).not.toBeChecked();
  });
});

async function openEditor(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole('button', { name: 'Add a rule' }));
  return screen.findByRole('form', { name: 'New rule' });
}

describe('custom rules', () => {
  const POST = 'POST /installations/i1/custom-rules';

  it('are created', async () => {
    const fetchMock = mockApi({ ...answers(), [POST]: { status: 201, body: acme } });
    openApp(RULES);
    const form = await openEditor();

    await fill('Name', '  Beta  ', form);
    await fill('Pattern', 'beta_[a-z]{20}', form);
    await fill('Keywords', 'BETA_, , beta_,key', form);
    await userEvent.selectOptions(
      within(form).getByLabelText('What it opens'),
      'A whole service or account',
    );
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Ignore case' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(screen.queryByRole('form', { name: 'New rule' })).not.toBeInTheDocument(),
    );
    expect(bodyOf(fetchMock, 'POST')).toEqual({
      name: 'Beta',
      pattern: 'beta_[a-z]{20}',
      caseInsensitive: true,
      confidence: 0.6,
      keywords: ['beta_', 'key'],
      credentialClass: 'broad',
      enabled: true,
    });
  });

  it('are not sent while something is wrong', async () => {
    const fetchMock = mockApi(answers());
    openApp(RULES);
    const form = await openEditor();

    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(within(form).getByLabelText('Name')).toHaveAccessibleDescription('Enter a name.');
    expect(within(form).getByLabelText('Pattern')).toBeInvalid();
    await fill('Pattern', '(?=a)b', form);

    expect(within(form).getByLabelText('Pattern')).toHaveAccessibleDescription(
      /Lookaround, backreferences, named groups and repetition of what may be empty/,
    );
    expect(countRequests(fetchMock, POST)).toBe(0);
  });

  it.each([
    [409, 'The name is taken, or there are 20 rules already.'],
    [422, 'This text contains a secret. Remove it: rules are stored as they are.'],
    [500, 'Could not save the change. Try again later.'],
  ])('explain a refusal (%i) and keep what was typed', async (status, message) => {
    mockApi({ ...answers(), [POST]: { status, body: {} } });
    openApp(RULES);
    const form = await openEditor();
    await fill('Name', 'Beta', form);
    await fill('Pattern', 'beta_[a-z]{20}', form);

    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(within(form).getByLabelText('Pattern')).toHaveValue('beta_[a-z]{20}');
  });

  it('are changed', async () => {
    const fetchMock = mockApi({
      ...answers(),
      'PUT /installations/i1/custom-rules/c1': { status: 200, body: acme },
    });
    openApp(RULES);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Acme token' }));
    const form = screen.getByRole('form', { name: 'Edit Acme token' });

    await userEvent.click(within(form).getByRole('checkbox', { name: 'Rule is on' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const { id: _id, ...fields } = acme;
      expect(bodyOf(fetchMock, 'PUT')).toEqual({ ...fields, enabled: false });
    });
  });

  it('are deleted only after a confirmation', async () => {
    const api = answers();
    const fetchMock = mockApi(api);
    const DELETE = 'DELETE /installations/i1/custom-rules/c1';
    openApp(RULES);

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Acme token' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete Acme token' }));
    expect(countRequests(fetchMock, DELETE)).toBe(0);
    Object.assign(api, answers({ customRules: [] }), { [DELETE]: { status: 204 } });
    await userEvent.click(screen.getByRole('button', { name: 'Really delete Acme token' }));

    expect(await screen.findByText('No custom rules')).toBeInTheDocument();
    expect(countRequests(fetchMock, DELETE)).toBe(1);
  });

  it('can be added after the edited one is gone', async () => {
    const api = answers();
    mockApi(api);
    openApp(RULES);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Acme token' }));

    Object.assign(api, answers({ customRules: [] }), {
      'PUT /installations/i1/custom-rules/c1': { status: 404, body: {} },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'Add a rule' })).toBeEnabled();
  });

  it('are limited', async () => {
    const customRules = Array.from({ length: 20 }, (_, i) => ({ ...acme, id: `c${i}` }));
    mockApi(answers({ customRules }));
    openApp(RULES);

    expect(await screen.findByRole('button', { name: 'Add a rule' })).toBeDisabled();
  });

  it('are tried on a sample that is not sent', async () => {
    const fetchMock = mockApi(answers());
    openApp(RULES);
    const form = await openEditor();
    await fill('Pattern', 'acme_([A-Za-z0-9]{24})', form);
    const before = fetchMock.mock.calls.length;

    await fill('Sample text', 'x\nkey = acme_Q7wE9rT2yU4iO6pA8sD0fG1h', form);

    expect(await within(form).findByText(/^Line 2: score .*, will be reported\.$/)).toBeVisible();
    expect(form.querySelector('mark')).toHaveTextContent('Q7wE9rT2yU4iO6pA8sD0fG1h');
    await fill('Path of the file', 'node_modules/a.js', form);
    expect(await within(form).findByText('Files at this path are never scanned.')).toBeVisible();
    expect(fetchMock.mock.calls).toHaveLength(before);
  });
});

const form = () => screen.findByRole('form', { name: 'New ignored path' });

describe('ignored paths', () => {
  it('are added for one repository', async () => {
    const fetchMock = mockApi({
      ...answers(),
      'POST /installations/i1/ignore-paths': { status: 201, body: own },
    });
    openApp(RULES);
    await within(await form()).findByRole('option', { name: 'octo-org/demo' });

    await fill('Pattern', 'build-*/', await form());
    await userEvent.selectOptions(
      within(await form()).getByLabelText('Applies to'),
      'octo-org/demo',
    );
    await userEvent.click(within(await form()).getByRole('button', { name: 'Ignore the path' }));

    await waitFor(async () =>
      expect(within(await form()).getByLabelText('Pattern')).toHaveValue(''),
    );
    expect(bodyOf(fetchMock, 'POST')).toEqual({ pattern: 'build-*/', repositoryId: 'r1' });
  });

  it('are previewed together with those of the scope', async () => {
    mockApi(answers());
    openApp(RULES);
    await within(await form()).findByRole('option', { name: 'octo-org/demo' });
    await fill('Sample paths', 'docs/a.md\ndocs/keys.md\ndata/x\nsrc/a.ts', await form());
    await fill('Pattern', '!docs/keys.md', await form());

    const outcomes = async () =>
      within(await form())
        .getAllByRole('listitem')
        .map(({ textContent }) => textContent);
    expect(await outcomes()).toEqual([
      'docs/a.mdSkipped already',
      'docs/keys.mdWill be scanned again',
      'data/xScanned',
      'src/a.tsScanned',
    ]);
    await userEvent.selectOptions(
      within(await form()).getByLabelText('Applies to'),
      'octo-org/demo',
    );
    expect((await outcomes())[2]).toBe('data/xSkipped already');
  });

  it('are deleted after a confirmation', async () => {
    const api = answers();
    const fetchMock = mockApi(api);
    openApp(RULES);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete docs/*' }));
    Object.assign(api, answers({ ignorePaths: [own] }), {
      'DELETE /installations/i1/ignore-paths/p1': { status: 204 },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Really delete docs/*' }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Delete docs/*' })).not.toBeInTheDocument(),
    );
    expect(countRequests(fetchMock, 'DELETE /installations/i1/ignore-paths/p1')).toBe(1);
  });
});

describe('outdated results', () => {
  it('are scanned again by owners', async () => {
    const api = answers({ outdated: { total: 3, scanning: 1 } });
    const fetchMock = mockApi(api);
    openApp(RULES);
    expect(
      await screen.findByText(/scanned with other rules: 3\. Being scanned now: 1/),
    ).toBeVisible();

    Object.assign(api, answers({ outdated: { total: 3, scanning: 3 } }), {
      'POST /installations/i1/rescans': { status: 202, body: { scheduled: 2 } },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Scan again' }));

    await waitFor(() => expect(screen.getByText(/Being scanned now: 3/)).toBeVisible());
    expect(screen.getByRole('button', { name: 'Scan again' })).toBeDisabled();
    expect(countRequests(fetchMock, 'POST /installations/i1/rescans')).toBe(1);
  });

  it('are not mentioned when there are none', async () => {
    mockApi(answers());
    openApp(RULES);

    expect(
      await screen.findByText('The results of all scans match the present rules.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Scan again' })).not.toBeInTheDocument();
  });
});
