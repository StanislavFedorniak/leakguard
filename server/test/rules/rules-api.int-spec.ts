import { randomBytes, randomUUID } from 'node:crypto';
import {
  type CustomRuleItem,
  type IgnorePathItem,
  MAX_CUSTOM_RULES,
  MAX_IGNORE_PATHS,
  type RuleSettings,
  type SaveCustomRule,
} from '@leakguard/shared';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { QueueName } from '../../src/queue/queue.constants.js';
import { APP_URL, createTestApp, type TestApp } from '../auth/test-app.js';
import { createEmptyTestDataSource } from '../database/helpers.js';
import {
  admin,
  API,
  type Client,
  installations,
  organization,
  reader,
  repo,
  repositories,
  signInTo,
} from '../helpers/access.js';

let test: TestApp;
let db: DataSource;
let queue: Queue;
let installationId: string;
let publicId: string;
let hiddenId: string;
let foreignId: string;
let owner: Client;
let member: Client;
let stranger: Client;

beforeAll(async () => {
  const dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
  await dataSource.destroy();
  test = await createTestApp();
  db = test.app.get(DataSource);
  queue = test.app.get<Queue>(getQueueToken(QueueName.ScanInitial), { strict: false });
});

afterAll(async () => {
  await queue?.obliterate({ force: true });
  await test?.app.close();
});

beforeEach(async () => {
  await queue.obliterate({ force: true });
  await db.query('TRUNCATE app_user, installation CASCADE');
  const installation = organization();
  const open = repo('open');
  const hidden = repo('hidden');
  owner = await signInTo(test, '1', [{ installation, repositories: [admin(open), admin(hidden)] }]);
  member = await signInTo(test, '2', [{ installation, repositories: [reader(open)] }]);
  stranger = await signInTo(test, '3', [
    { installation: organization(), repositories: [admin(repo('foreign'))] },
  ]);
  // Roles of organizations are raised by the worker.
  await db.query(
    `UPDATE installation_member SET role = 'owner'
     WHERE user_id IN (SELECT id FROM app_user WHERE github_id IN (1, 3))`,
  );
  installationId = (await installations(owner)).items[0]?.id ?? '';
  const byName = new Map(
    (await repositories(owner)).items.map(({ fullName, id }) => [fullName, id]),
  );
  publicId = byName.get(open.fullName) ?? '';
  hiddenId = byName.get(hidden.fullName) ?? '';
  foreignId = (await repositories(stranger)).items[0]?.id ?? '';
});

/** Generated at run time, so the repository contains no token. */
const fakeToken = () => `ghp_FAKE${randomBytes(16).toString('hex')}`;

const path = (suffix: string, id = installationId) => `${API}/installations/${id}/${suffix}`;

function send(
  { agent }: Client,
  method: 'post' | 'put' | 'delete',
  suffix: string,
  body?: object,
  id = installationId,
) {
  const request = agent[method](path(suffix, id)).set('Origin', APP_URL);
  return body ? request.send(body) : request;
}

async function settings({ agent }: Client): Promise<RuleSettings> {
  const response = await agent.get(path('rules')).expect(200);
  return response.body;
}

const customRule = (overrides: Partial<SaveCustomRule> = {}): SaveCustomRule => ({
  name: 'Acme token',
  pattern: 'acme_([A-Za-z0-9]{24})',
  caseInsensitive: false,
  confidence: 0.6,
  keywords: ['acme_'],
  credentialClass: 'limited',
  enabled: true,
  ...overrides,
});

async function create(overrides: Partial<SaveCustomRule> = {}): Promise<CustomRuleItem> {
  const response = await send(owner, 'post', 'custom-rules', customRule(overrides)).expect(201);
  return response.body;
}

async function ignore(body: object): Promise<IgnorePathItem> {
  const response = await send(owner, 'post', 'ignore-paths', body).expect(201);
  return response.body;
}

const count = async (table: 'custom_rule' | 'ignore_path' | 'rule_override'): Promise<number> =>
  (await db.query(`SELECT 1 FROM ${table}`)).length;

describe('access', () => {
  const missing = randomUUID();
  const changes = [
    ['put', 'rules/builtin/jwt', { enabled: false }],
    ['post', 'custom-rules', customRule()],
    ['put', `custom-rules/${missing}`, customRule()],
    ['delete', `custom-rules/${missing}`, undefined],
    ['post', 'ignore-paths', { pattern: 'docs/' }],
    ['delete', `ignore-paths/${missing}`, undefined],
    ['post', 'rescans', undefined],
  ] as const;

  it.each(changes)('%s %s is for owners', async (method, suffix, body) => {
    await send(member, method, suffix, body).expect(403);
    await send(stranger, method, suffix, body).expect(404);
    await send(owner, method, suffix, body, randomUUID()).expect(404);
    await send(owner, method, suffix, body, 'not-a-uuid').expect(404);
    expect(await Promise.all([count('custom_rule'), count('ignore_path')])).toEqual([0, 0]);
    expect(await count('rule_override')).toBe(0);
  });

  it('lets members read', async () => {
    expect(await settings(owner)).toMatchObject({ role: 'owner' });
    expect(await settings(member)).toMatchObject({ role: 'member' });
    await stranger.agent.get(path('rules')).expect(404);
  });

  it.each(['suspended_at', 'deleted_at'])('hides an installation with %s', async (column) => {
    await db.query(`UPDATE installation SET ${column} = now() WHERE id = $1`, [installationId]);

    await owner.agent.get(path('rules')).expect(404);
    await send(owner, 'post', 'custom-rules', customRule()).expect(404);
  });

  it('does not touch rules of another installation', async () => {
    const rule = await create();
    const ignored = await ignore({ pattern: 'docs/' });
    const foreign = (await installations(stranger)).items[0]?.id ?? '';

    await send(stranger, 'put', `custom-rules/${rule.id}`, customRule(), foreign).expect(404);
    await send(stranger, 'delete', `custom-rules/${rule.id}`, undefined, foreign).expect(404);
    await send(stranger, 'delete', `ignore-paths/${ignored.id}`, undefined, foreign).expect(404);

    expect(await settings(owner)).toMatchObject({ customRules: [rule], ignorePaths: [ignored] });
  });
});

const isEnabled = async (id: string) =>
  (await settings(member)).builtinRules.find((rule) => rule.id === id)?.enabled;

describe('built-in rules', () => {
  it.each(['jwt', 'committed-env-file'])('%s is switched off and on', async (id) => {
    expect(await isEnabled(id)).toBe(true);
    await send(owner, 'put', `rules/builtin/${id}`, { enabled: false }).expect(204);
    await send(owner, 'put', `rules/builtin/${id}`, { enabled: false }).expect(204);
    expect(await isEnabled(id)).toBe(false);
    await send(owner, 'put', `rules/builtin/${id}`, { enabled: true }).expect(204);
    expect(await isEnabled(id)).toBe(true);
    // Only deviations are stored.
    expect(await count('rule_override')).toBe(0);
  });

  it('refuses unknown rules and values', async () => {
    await send(owner, 'put', 'rules/builtin/unknown', { enabled: false }).expect(404);
    await send(owner, 'put', 'rules/builtin/jwt', { enabled: 'no' }).expect(400);
  });
});

describe('custom rules', () => {
  it('are created, changed and deleted', async () => {
    const rule = await create({ name: '  Acme  ', keywords: ['ACME_'] });
    expect(rule).toEqual({ ...customRule({ name: 'Acme' }), id: rule.id });
    expect((await settings(member)).customRules).toEqual([rule]);

    const changed = customRule({ name: 'Other', enabled: false, confidence: 0.8, keywords: [] });
    const response = await send(owner, 'put', `custom-rules/${rule.id}`, changed).expect(200);
    expect(response.body).toEqual({ ...changed, id: rule.id });
    expect((await settings(member)).customRules).toEqual([response.body]);

    await send(owner, 'delete', `custom-rules/${rule.id}`).expect(204);
    await send(owner, 'delete', `custom-rules/${rule.id}`).expect(404);
    expect((await settings(member)).customRules).toEqual([]);
  });

  it.each([
    ['empty-pattern', '   '],
    ['pattern-too-long', 'a'.repeat(513)],
    ['invalid-syntax', '(a'],
    ['unsupported-syntax', '(?=a)b'],
    ['pattern-too-complex', '(((a{99}){99}){99}){99}'],
    ['matches-empty-string', 'a*'],
  ])('are refused: %s', async (code, pattern) => {
    const response = await send(owner, 'post', 'custom-rules', customRule({ pattern })).expect(422);
    expect(response.body.message).toBe(`Invalid pattern: ${code}`);
  });

  it.each<[string, object]>([
    ['a blank name', { name: '  ' }],
    ['a long name', { name: 'a'.repeat(101) }],
    ['a name with a line break', { name: 'a\nb' }],
    ['a NUL character in the name', { name: 'a\0b' }],
    ['a NUL character in the pattern', { pattern: 'a\0b' }],
    ['a confidence above 1', { confidence: 1.5 }],
    ['a confidence that is no number', { confidence: '0.5' }],
    ['a short keyword', { keywords: ['a'] }],
    ['a repeated keyword', { keywords: ['acme', 'ACME'] }],
    ['too many keywords', { keywords: Array.from({ length: 11 }, (_, i) => `word${i}`) }],
    ['keywords that are no strings', { keywords: [1] }],
    ['no keywords at all', { keywords: undefined }],
    ['an unknown class', { credentialClass: 'x' }],
    ['an unknown field', { installationId: randomUUID() }],
  ])('are refused with %s', async (_, overrides) => {
    await send(owner, 'post', 'custom-rules', { ...customRule(), ...overrides }).expect(400);
    expect(await count('custom_rule')).toBe(0);
  });

  it('have unique names', async () => {
    await create();
    const other = await create({ name: 'Other' });

    await send(owner, 'post', 'custom-rules', customRule()).expect(409);
    await send(owner, 'put', `custom-rules/${other.id}`, customRule()).expect(409);
    await send(owner, 'put', `custom-rules/${other.id}`, customRule({ name: 'Other' })).expect(200);
  });

  it('are limited, also for simultaneous requests', async () => {
    const responses = await Promise.all(
      Array.from({ length: MAX_CUSTOM_RULES + 5 }, (_, i) =>
        send(owner, 'post', 'custom-rules', customRule({ name: `Rule ${i}` })),
      ),
    );

    const statuses = responses.map(({ status }) => status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(MAX_CUSTOM_RULES);
    expect(statuses.filter((status) => status === 409)).toHaveLength(5);
    expect(await count('custom_rule')).toBe(MAX_CUSTOM_RULES);
  });
});

describe('ignored paths', () => {
  it('are added in order and deleted', async () => {
    const own = await ignore({ pattern: 'a/', repositoryId: publicId });
    expect(own).toMatchObject({ repositoryId: publicId, repositoryFullName: 'octo-org/open' });
    const docs = await ignore({ pattern: 'docs/*' });
    const negated = await ignore({ pattern: '!docs/keys.md' });

    expect((await settings(member)).ignorePaths).toEqual([docs, negated, own]);
    await send(owner, 'delete', `ignore-paths/${docs.id}`).expect(204);
    await send(owner, 'delete', `ignore-paths/${docs.id}`).expect(404);
    await send(owner, 'delete', `ignore-paths/${own.id}`).expect(204);
    expect((await settings(member)).ignorePaths).toEqual([negated]);
  });

  it('of a hidden repository are hidden', async () => {
    const ignored = await ignore({ pattern: 'secret-plans/', repositoryId: hiddenId });

    expect((await settings(owner)).ignorePaths).toEqual([ignored]);
    expect((await settings(member)).ignorePaths).toEqual([]);

    await db.query('DELETE FROM repository_access WHERE repository_id = $1', [hiddenId]);
    await send(owner, 'delete', `ignore-paths/${ignored.id}`).expect(404);
  });

  it('are refused for repositories out of reach', async () => {
    for (const repositoryId of [foreignId, randomUUID()]) {
      await send(owner, 'post', 'ignore-paths', { pattern: 'a', repositoryId }).expect(404);
    }
    await send(owner, 'post', 'ignore-paths', { pattern: 'a', repositoryId: 'x' }).expect(400);
    // An owner of two installations must not mix them.
    await db.query('UPDATE repository_access SET user_id = $1 WHERE repository_id = $2', [
      (await db.query('SELECT id FROM app_user WHERE github_id = 1'))[0].id,
      foreignId,
    ]);
    await send(owner, 'post', 'ignore-paths', { pattern: 'a', repositoryId: foreignId }).expect(
      404,
    );
    expect(await count('ignore_path')).toBe(0);
  });

  it.each([
    ['empty', '# comment'],
    ['too-long', 'a'.repeat(257)],
    ['too-complex', '*a'.repeat(20)],
  ])('are refused: %s', async (code, pattern) => {
    const response = await send(owner, 'post', 'ignore-paths', { pattern }).expect(422);
    expect(response.body.message).toBe(`Invalid pattern: ${code}`);
  });

  it('are unique within their scope', async () => {
    await ignore({ pattern: 'docs/' });
    await ignore({ pattern: 'docs/', repositoryId: publicId });

    await send(owner, 'post', 'ignore-paths', { pattern: 'docs/' }).expect(409);
    await send(owner, 'post', 'ignore-paths', {
      pattern: 'docs/',
      repositoryId: publicId,
    }).expect(409);
  });

  it('are limited', async () => {
    await db.query(
      `INSERT INTO ignore_path (installation_id, pattern)
       SELECT $1, 'p' || n FROM generate_series(1, $2::int) AS n`,
      [installationId, MAX_IGNORE_PATHS - 1],
    );
    const responses = await Promise.all(
      ['x', 'y', 'z'].map((pattern) => send(owner, 'post', 'ignore-paths', { pattern })),
    );

    expect(responses.filter(({ status }) => status === 201)).toHaveLength(1);
    expect(await count('ignore_path')).toBe(MAX_IGNORE_PATHS);
  });
});

describe('secrets', () => {
  it('are refused and leave no trace', async () => {
    const tokens = Array.from({ length: 5 }, fakeToken);
    const rule = await create();
    const [name, pattern, group, keyword, ignored] = tokens;
    const bodies = [
      customRule({ name: `key ${name}` }),
      customRule({ pattern: `${pattern}` }),
      customRule({ pattern: `(?:${group}|[a-z]{8})` }),
      customRule({ keywords: [`token = ${keyword}`] }),
    ];
    for (const body of bodies) {
      await send(owner, 'post', 'custom-rules', { ...body, name: `${body.name} 2` }).expect(422);
      await send(owner, 'put', `custom-rules/${rule.id}`, body).expect(422);
    }
    await send(owner, 'post', 'ignore-paths', { pattern: `keys/${ignored}` }).expect(422);

    const stored = JSON.stringify([
      await db.query('SELECT * FROM custom_rule'),
      await db.query('SELECT * FROM ignore_path'),
    ]);
    for (const token of tokens) {
      expect(stored.toLowerCase()).not.toContain(token.toLowerCase());
      expect(test.logs().toLowerCase()).not.toContain(token.toLowerCase());
    }
  });
});

const insert = (repositoryId: string, hash: string | null) =>
  db.query(
    `INSERT INTO scan (repository_id, type, status, rules_hash, started_at, finished_at)
     VALUES ($1, 'initial', 'completed', $2, now(), now())`,
    [repositoryId, hash],
  );
const rescan = async (): Promise<number> =>
  (await send(owner, 'post', 'rescans').expect(202)).body.scheduled;

const finishAll = (minutesAgo: number) =>
  db.query(
    `UPDATE scan SET status = 'completed', started_at = now(), finished_at = now(),
       created_at = now() - make_interval(mins => $1)`,
    [minutesAgo],
  );

describe('rescan', () => {
  it('scans what was scanned with other rules', async () => {
    await insert(publicId, 'a'.repeat(64));
    await insert(hiddenId, null);
    expect((await settings(owner)).outdated).toEqual({ total: 2, scanning: 0 });
    expect((await settings(member)).outdated).toEqual({ total: 1, scanning: 0 });

    expect(await rescan()).toBe(2);

    expect((await settings(owner)).outdated).toEqual({ total: 2, scanning: 2 });
    const queued: { id: string }[] = await db.query(
      `SELECT s.id FROM scan s JOIN app_user u ON u.id = s.requested_by_id
       WHERE s.type = 'manual' AND s.status = 'queued' AND u.github_id = 1`,
    );
    const jobs = await queue.getJobs(['waiting']);
    expect(jobs.map(({ data }) => String(data.scanId)).toSorted()).toEqual(
      queued.map(({ id }) => id).toSorted(),
    );
  });

  it('does not repeat itself', async () => {
    await insert(publicId, null);
    const counts = await Promise.all([rescan(), rescan(), rescan()]);
    expect(counts.filter((scheduled) => scheduled === 1)).toHaveLength(1);
    expect(counts.filter((scheduled) => scheduled === 0)).toHaveLength(2);

    // Finished with other rules again, but too recently.
    await finishAll(4);
    expect(await rescan()).toBe(0);
    await finishAll(6);
    expect(await rescan()).toBe(1);
  });

  it('waits for a queued scan of a push, which will use the present rules', async () => {
    await insert(publicId, null);
    await db.query(`INSERT INTO scan (repository_id, type) VALUES ($1, 'incremental')`, [publicId]);

    expect(await rescan()).toBe(0);
  });

  it('leaves out repositories that were never scanned', async () => {
    expect((await settings(owner)).outdated).toEqual({ total: 0, scanning: 0 });
    expect(await rescan()).toBe(0);
  });
});
