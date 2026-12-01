import { randomBytes, randomUUID } from 'node:crypto';
import {
  findingRisk,
  type FindingDetails,
  type FindingOccurrenceItem,
  type FindingStatusChangeItem,
  type FindingSummary,
  type Page,
  type RepositoryDetails,
  SEVERITIES,
} from '@leakguard/shared';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Finding } from '../../src/modules/findings/finding.entity.js';
import type { GitHubRepository } from '../../src/modules/github/github-types.js';
import { APP_URL, createTestApp, type TestApp } from '../auth/test-app.js';
import { createEmptyTestDataSource, Fixtures } from '../database/helpers.js';
import {
  admin,
  API,
  type Client,
  organization,
  reader,
  repo,
  repositories,
  signInTo,
} from '../helpers/access.js';

let test: TestApp;
let db: DataSource;
let fixtures: Fixtures;

const installation = organization();
let repository: GitHubRepository;
let repositoryId: string;
/** Admin and reader of the repository, and somebody without access to it. */
let alice: Client;
let bob: Client;
let mallory: Client;

beforeAll(async () => {
  const dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
  await dataSource.destroy();
  test = await createTestApp();
  db = test.app.get(DataSource);
  fixtures = new Fixtures(db.manager);
});

afterAll(async () => {
  await test?.app.close();
});

beforeEach(async () => {
  await db.query('TRUNCATE app_user, installation CASCADE');
  repository = repo('demo', { isPrivate: false });
  alice = await signInTo(test, '1', [{ installation, repositories: [admin(repository)] }]);
  bob = await signInTo(test, '2', [{ installation, repositories: [reader(repository)] }]);
  mallory = await signInTo(test, '3', [
    { installation: organization(), repositories: [admin(repo('other'))] },
  ]);
  repositoryId = (await repositories(alice)).items[0]?.id ?? '';
});

async function get<T>({ agent }: Client, path: string, query: object = {}): Promise<T> {
  const response = await agent.get(`${API}${path}`).query(query).expect(200);
  const body: T = response.body;
  return body;
}

const list = (client: Client, query: object = {}): Promise<Page<FindingSummary>> =>
  get(client, '/findings', query);

async function ids(client: Client, query: object = {}): Promise<string[]> {
  return (await list(client, query)).items.map(({ id }) => id);
}

function change({ agent }: Client, id: string, body: object) {
  return agent.post(`${API}/findings/${id}/status-changes`).set('Origin', APP_URL).send(body);
}

const changes = (id: string): Promise<Page<FindingStatusChangeItem>> =>
  get(alice, `/findings/${id}/status-changes`);

/** A finding on the branch. */
async function findingOnBranch(overrides: Partial<Finding> = {}): Promise<Finding> {
  const finding = await fixtures.finding(repositoryId, overrides);
  await fixtures.occurrence(finding.id, { severity: finding.severity });
  return finding;
}

const paths = (findingId: string, scanId: string) => [
  `/repositories/${repositoryId}`,
  `/repositories/${repositoryId}/scans`,
  `/scans/${scanId}`,
  `/findings/${findingId}`,
  `/findings/${findingId}/occurrences`,
  `/findings/${findingId}/status-changes`,
];

async function expectHidden(client: Client, findingId: string, scanId: string): Promise<void> {
  for (const path of paths(findingId, scanId)) {
    await client.agent.get(`${API}${path}`).expect(404);
  }
  expect((await list(client)).total).toBe(0);
  expect((await list(client, { repositoryId })).total).toBe(0);
  await change(client, findingId, { from: 'open', to: 'resolved' }).expect(404);
  await client.agent
    .post(`${API}/repositories/${repositoryId}/scans`)
    .set('Origin', APP_URL)
    .expect(404);
  expect(await db.query('SELECT status FROM finding')).toEqual([{ status: 'open' }]);
  expect(await db.query(`SELECT 1 FROM scan WHERE type = 'manual'`)).toEqual([]);
}

describe('access', () => {
  it('requires a session', async () => {
    for (const path of [...paths(randomUUID(), randomUUID()), '/findings']) {
      await request(test.baseUrl).get(`${API}${path}`).expect(401);
    }
    for (const path of [
      `/findings/${randomUUID()}/status-changes`,
      `/repositories/${repositoryId}/scans`,
    ]) {
      await request(test.baseUrl).post(`${API}${path}`).set('Origin', APP_URL).expect(401);
    }
  });

  it('is open to everybody who can read the repository on GitHub', async () => {
    const { id } = await findingOnBranch();
    const scan = await fixtures.scan(repositoryId);
    for (const client of [alice, bob]) {
      for (const path of paths(id, scan.id)) {
        await client.agent.get(`${API}${path}`).expect(200);
      }
      expect(await ids(client)).toEqual([id]);
    }
  });

  it('hides everything from somebody else', async () => {
    const { id } = await findingOnBranch();
    const scan = await fixtures.scan(repositoryId);
    await expectHidden(mallory, id, scan.id);
  });

  it.each([
    ['removed', 'UPDATE repository SET removed_at = now()'],
    ['suspended', 'UPDATE installation SET suspended_at = now()'],
    ['uninstalled', 'UPDATE installation SET deleted_at = now()'],
  ])('hides everything of a repository that is %s', async (_, statement) => {
    const { id } = await findingOnBranch();
    const scan = await fixtures.scan(repositoryId);
    await db.query(statement);
    await expectHidden(alice, id, scan.id);
  });

  it('refuses malformed ids', async () => {
    await alice.agent.get(`${API}/findings/1`).expect(400);
    await alice.agent.get(`${API}/scans/1`).expect(400);
    await alice.agent.get(`${API}/repositories/1`).expect(400);
  });

  it('refuses a change from another site', async () => {
    const { id } = await findingOnBranch();
    await alice.agent
      .post(`${API}/findings/${id}/status-changes`)
      .set('Origin', 'https://evil.test')
      .send({ from: 'open', to: 'resolved' })
      .expect(403);
  });
});

const seenAt = (day: number) => ({
  firstSeenAt: new Date(Date.UTC(2026, 0, day)),
  lastSeenAt: new Date(Date.UTC(2026, 1, 1)),
});

describe('list', () => {
  it('shows a finding without its fingerprint', async () => {
    const finding = await findingOnBranch();
    await fixtures.occurrence(finding.id, { source: 'history', path: 'old.env' });
    const response = await alice.agent.get(`${API}/findings`).expect(200);

    expect(response.text).not.toContain(finding.fingerprint);
    expect(response.body).toEqual({
      total: 1,
      page: 1,
      limit: 20,
      items: [
        {
          id: finding.id,
          repositoryId,
          repositoryFullName: 'octo-org/demo',
          kind: 'secret',
          ruleId: 'github-token',
          customRuleName: null,
          category: 'vcs-token',
          severity: 'critical',
          status: 'open',
          maskedPreview: 'ghp_****FAKE',
          onBranch: true,
          risk: 0.9,
          location: {
            source: 'head',
            commitSha: 'a'.repeat(40),
            path: '.env',
            startLine: 1,
            endLine: 1,
          },
          occurrenceCount: 2,
          firstSeenAt: finding.firstSeenAt.toISOString(),
          lastSeenAt: finding.lastSeenAt.toISOString(),
        },
      ],
    });
  });

  it('shows a finding that has no place left', async () => {
    await fixtures.finding(repositoryId, { status: 'resolved' });
    const [item] = (await list(alice)).items;
    expect(item).toMatchObject({ location: null, occurrenceCount: 0, onBranch: false });
  });

  it.each([true, false])('computes the risk like the model, private: %s', async (isPrivate) => {
    await db.query('UPDATE repository SET is_private = $1', [isPrivate]);
    for (const severity of SEVERITIES) {
      await findingOnBranch({ severity });
      const { id } = await fixtures.finding(repositoryId, { severity });
      await fixtures.occurrence(id, { source: 'history', severity });
    }

    const { items } = await list(alice);
    expect(items).toHaveLength(8);
    for (const { severity, onBranch, risk } of items) {
      expect(risk).toBeCloseTo(findingRisk({ severity, onBranch, isPrivate }), 12);
    }
    const risks = items.map(({ risk }) => risk);
    expect(risks).toEqual(risks.toSorted((a, b) => b - a));
  });

  it('orders by the first time seen', async () => {
    const old = await findingOnBranch({ ...seenAt(1), severity: 'critical' });
    const recent = await findingOnBranch({ ...seenAt(9), severity: 'low' });
    expect(await ids(alice, { sort: 'newest' })).toEqual([recent.id, old.id]);
    expect(await ids(alice)).toEqual([old.id, recent.id]);
  });

  it('pages through equal findings without repeating any', async () => {
    const now = new Date();
    for (let i = 0; i < 7; i++) {
      await findingOnBranch({ firstSeenAt: now, lastSeenAt: now });
    }
    for (const sort of ['risk', 'newest']) {
      const pages = await Promise.all(
        [1, 2, 3, 4].map((page) => list(alice, { sort, page, limit: 3 })),
      );
      expect(pages.map(({ items }) => items.length)).toEqual([3, 3, 1, 0]);
      expect(pages.every(({ total }) => total === 7)).toBe(true);
      expect(new Set(pages.flatMap(({ items }) => items.map(({ id }) => id))).size).toBe(7);
    }
  });

  it('filters', async () => {
    const open = await findingOnBranch({ severity: 'high' });
    const closed = await fixtures.finding(repositoryId, { status: 'ignored', severity: 'low' });
    const file = await findingOnBranch({
      kind: 'committed_file',
      severity: 'medium',
      category: null,
      score: null,
      maskedPreview: null,
    });

    expect(await ids(alice, { status: 'ignored' })).toEqual([closed.id]);
    expect(await ids(alice, { status: ['open', 'ignored'] })).toHaveLength(3);
    expect(await ids(alice, { severity: ['high', 'low'] })).toEqual([open.id, closed.id]);
    expect(await ids(alice, { kind: 'committed_file' })).toEqual([file.id]);
    expect(await ids(alice, { onBranch: 'false' })).toEqual([closed.id]);
    expect(await ids(alice, { onBranch: 'true', status: 'open' })).toEqual([open.id, file.id]);
    expect(await ids(alice, { repositoryId: randomUUID() })).toEqual([]);
    await alice.agent.get(`${API}/findings?status=unknown`).expect(400);
  });
});

describe('details', () => {
  it('explain the risk', async () => {
    const finding = await fixtures.finding(repositoryId, { severity: 'high' });
    await fixtures.occurrence(finding.id, { source: 'history' });
    const details = await get<FindingDetails>(bob, `/findings/${finding.id}`);

    expect(details).toMatchObject({
      score: 0.9,
      suggestions: [],
      riskFactors: { impact: 0.6, visibility: 1, exposure: 0.8 },
    });
    expect(details.risk).toBeCloseTo(0.48);
    expect(JSON.stringify(details)).not.toContain(finding.fingerprint);
  });

  it('list the occurrences, those on the branch first', async () => {
    const { id } = await fixtures.finding(repositoryId);
    await fixtures.occurrence(id, { source: 'history', path: 'a.env' });
    await fixtures.occurrence(id, { path: 'z.env', severity: 'low' });
    await fixtures.occurrence(id, { path: 'b.env', severity: 'high' });

    const path = `/findings/${id}/occurrences`;
    const page = await get<Page<FindingOccurrenceItem>>(alice, path, { limit: 2 });
    expect(page.total).toBe(3);
    expect(page.items.map((item) => item.path)).toEqual(['b.env', 'z.env']);
    const rest = await get<Page<FindingOccurrenceItem>>(alice, path, { limit: 2, page: 2 });
    expect(rest.items.map((item) => item.path)).toEqual(['a.env']);
  });

  it('of a repository summarize its open findings', async () => {
    await findingOnBranch({ severity: 'critical' });
    await findingOnBranch({ severity: 'low' });
    await findingOnBranch({ severity: 'low' });
    const history = await fixtures.finding(repositoryId, { severity: 'high' });
    await fixtures.occurrence(history.id, { source: 'history' });
    await findingOnBranch({ severity: 'critical', status: 'false_positive' });

    const details = await get<RepositoryDetails>(bob, `/repositories/${repositoryId}`);
    expect(details).toMatchObject({
      fullName: 'octo-org/demo',
      role: 'member',
      openFindings: { low: 2, medium: 0, high: 1, critical: 1 },
      lastScan: null,
    });
    expect(details.risk).toBeCloseTo(1 - 0.1 * 0.9 * 0.9 * (1 - 0.48));
  });
});

describe('status change', () => {
  it('is open to members and recorded', async () => {
    const { id } = await findingOnBranch();
    const response = await change(bob, id, {
      from: 'open',
      to: 'false_positive',
      comment: '  A value from the documentation.  ',
    }).expect(201);

    expect(response.body).toMatchObject({
      from: 'open',
      to: 'false_positive',
      changedBy: { login: 'user-2', avatarUrl: null },
      comment: 'A value from the documentation.',
    });
    expect((await list(alice)).items[0]?.status).toBe('false_positive');

    await change(alice, id, { from: 'false_positive', to: 'open', comment: ' ' }).expect(201);
    const { items, total } = await changes(id);
    expect(total).toBe(2);
    expect(items.map(({ to, comment }) => [to, comment])).toEqual([
      ['open', null],
      ['false_positive', 'A value from the documentation.'],
    ]);
  });

  it('shows changes by the system without an author', async () => {
    const { id } = await findingOnBranch();
    await db.query(
      `INSERT INTO finding_status_change (finding_id, from_status, to_status)
       VALUES ($1, 'resolved', 'open')`,
      [id],
    );
    expect((await changes(id)).items[0]).toMatchObject({ changedBy: null, comment: null });
  });

  it('is refused when the status is another one by now', async () => {
    const { id } = await findingOnBranch({ status: 'resolved' });
    await change(alice, id, { from: 'open', to: 'ignored' }).expect(409);
    expect((await changes(id)).total).toBe(0);
  });

  it('is refused between two reasons', async () => {
    const { id } = await findingOnBranch({ status: 'resolved' });
    await change(alice, id, { from: 'resolved', to: 'ignored' }).expect(400);
    await change(alice, id, { from: 'resolved', to: 'resolved' }).expect(400);
  });

  it.each([
    {},
    { from: 'open' },
    { from: 'open', to: 'closed' },
    { from: 'open', to: 'resolved', comment: 'x'.repeat(1001) },
    { from: 'open', to: 'resolved', comment: 'a\0b' },
    { from: 'open', to: 'resolved', comment: 1 },
    { from: 'open', to: 'resolved', severity: 'low' },
  ])('refuses the body %j', async (body) => {
    const { id } = await findingOnBranch();
    await change(alice, id, body).expect(400);
  });

  it('is made once when two users decide simultaneously', async () => {
    for (let i = 0; i < 5; i++) {
      const { id } = await findingOnBranch();
      const results = await Promise.all([
        change(alice, id, { from: 'open', to: 'resolved' }),
        change(bob, id, { from: 'open', to: 'ignored' }),
      ]);
      expect(results.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 409]);
      const { items } = await changes(id);
      expect(items).toHaveLength(1);
      const { status } = await get<FindingDetails>(alice, `/findings/${id}`);
      expect(status).toBe(items[0]?.to);
    }
  });

  it('never stores a secret pasted into the comment', async () => {
    const { id } = await findingOnBranch();
    const secret = `ghp_FAKE${randomBytes(16).toString('hex')}`;
    const response = await change(alice, id, {
      from: 'open',
      to: 'resolved',
      comment: `Revoked ${secret}`,
    }).expect(422);

    expect(response.text).not.toContain(secret);
    expect(test.logs()).not.toContain(secret);
    expect((await changes(id)).total).toBe(0);
    expect((await list(alice)).items[0]?.status).toBe('open');
  });
});

async function customRule(installationId: string): Promise<string> {
  const [row]: { id: string }[] = await db.query(
    `INSERT INTO custom_rule (installation_id, name, pattern) VALUES ($1, 'Acme', 'acme_x')
     RETURNING id`,
    [installationId],
  );
  return row?.id ?? '';
}
const nameOf = async (ruleId: string): Promise<string | null | undefined> => {
  const { id } = await findingOnBranch({ ruleId, category: 'custom' });
  const details = await get<FindingDetails>(bob, `/findings/${id}`);
  const summary = (await list(bob)).items.find((item) => item.id === id);
  expect(summary?.customRuleName).toBe(details.customRuleName);
  return details.customRuleName;
};

describe('the name of a custom rule', () => {
  it('is shown while the rule exists', async () => {
    const [{ installation_id: own }] = await db.query(
      'SELECT installation_id FROM repository WHERE id = $1',
      [repositoryId],
    );
    expect(await nameOf(await customRule(own))).toBe('Acme');
    expect(await nameOf(randomUUID())).toBeNull();
    expect(
      (await get<FindingDetails>(bob, `/findings/${(await findingOnBranch()).id}`)).customRuleName,
    ).toBeNull();
  });

  it('of another installation is not', async () => {
    expect(await nameOf(await customRule((await fixtures.installation()).id))).toBeNull();
  });
});
