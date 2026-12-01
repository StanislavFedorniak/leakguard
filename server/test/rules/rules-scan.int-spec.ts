import { randomBytes } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GitHubRepository } from '../../src/modules/github/github-types.js';
import { InstallationReconciler } from '../../src/modules/installations/installation-reconciler.service.js';
import { ScanQueue } from '../../src/modules/scans/scan.queue.js';
import { ScanRunner } from '../../src/modules/scans/scan-runner.service.js';
import { QueueName } from '../../src/queue/queue.constants.js';
import { REQUEST_REDIS } from '../../src/redis/redis.module.js';
import { APP_URL, createTestApp, type TestApp } from '../auth/test-app.js';
import { createEmptyTestDataSource } from '../database/helpers.js';
import {
  admin,
  API,
  type Client,
  installations,
  organization,
  repo,
  signInTo,
} from '../helpers/access.js';
import { fakeSha, type FakeRepository } from '../helpers/fake-content-source.js';
import { createTestWorker, type TestWorker } from '../helpers/worker-app.js';

const WAIT = { timeout: 15_000, interval: 20 };
const ACME = {
  name: 'Acme token',
  pattern: 'acme_([A-Za-z0-9]{24})',
  caseInsensitive: false,
  confidence: 0.7,
  keywords: [],
  credentialClass: 'limited',
  enabled: true,
};

let test: TestApp;
let worker: TestWorker;
let db: DataSource;
let queues: Queue[];
let installation = organization();
let repository: GitHubRepository;
let twin: GitHubRepository;
let content: FakeRepository;
let twinContent: FakeRepository;
let owner: Client;
let installationId: string;
let defaultSteps: number;

beforeAll(async () => {
  const dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
  await dataSource.destroy();
  test = await createTestApp();
  db = test.app.get(DataSource);
  const redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
  const stale = await redis.keys('bull:*');
  if (stale.length > 0) {
    await redis.del(...stale);
  }
  queues = [QueueName.InstallationSync, QueueName.ScanInitial, QueueName.ScanIncremental].map(
    (name) => test.app.get<Queue>(getQueueToken(name), { strict: false }),
  );
  worker = await createTestWorker(test);
  await worker.module.init();
  defaultSteps = runner().maxSteps;
});

afterAll(async () => {
  await worker?.module.close();
  await test?.app.close();
});

beforeEach(async () => {
  await settled();
  await db.query('TRUNCATE app_user, installation CASCADE');
  worker.github.reset();
  worker.source.reset();
  installation = organization();
  repository = repo('demo');
  twin = repo('twin');
  worker.github.install(installation, [repository, twin]);
  content = worker.source.repository(repository.githubId);
  twinContent = worker.source.repository(twin.githubId);
});

afterEach(() => {
  runner().maxSteps = defaultSteps;
});

const runner = () => worker.module.get(ScanRunner, { strict: false });

async function settled(): Promise<void> {
  await vi.waitFor(async () => {
    for (const queue of queues) {
      const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
      expect(Object.values(counts).every((jobs) => jobs === 0)).toBe(true);
    }
  }, WAIT);
}

/** Generated at run time, so the repository contains no token. */
const random = (length: number) =>
  randomBytes(length * 2)
    .toString('base64')
    .replaceAll(/[^A-Za-z0-9]/g, 'x')
    .slice(0, length);
const acme = () => `const a = 'acme_${random(24)}';`;
const github = () => `const t = 'ghp_FAKE${random(32)}';`;

/** Installs the app, waits for the full scans and signs in as the owner. */
async function install(files: Record<string, string>): Promise<void> {
  content.setFiles(files);
  twinContent.setFiles(files);
  owner = await signInTo(test, '1', [
    { installation, repositories: [admin(repository), admin(twin)] },
  ]);
  await worker.module
    .get(InstallationReconciler, { strict: false })
    .reconcile(installation.githubId);
  await settled();
  installationId = (await installations(owner)).items[0]?.id ?? '';
}

async function change(
  method: 'post' | 'put' | 'delete',
  suffix: string,
  body: object = {},
): Promise<{ id: string; scheduled: number }> {
  const response = await owner.agent[method](`${API}/installations/${installationId}/${suffix}`)
    .set('Origin', APP_URL)
    .send(body);
  expect(response.status).toBeLessThan(300);
  return response.body;
}

async function scan(type: string, githubId = repository.githubId): Promise<void> {
  const [row]: { id: string }[] = await db.query(
    `INSERT INTO scan (repository_id, type)
     SELECT id, $2::scan_type FROM repository WHERE github_id = $1 RETURNING id`,
    [githubId, type],
  );
  await worker.module
    .get(ScanQueue, { strict: false })
    .addOrThrow([{ id: row?.id ?? '', type: type === 'incremental' ? 'incremental' : 'manual' }]);
  await settled();
}

const lastScan = async () => {
  const [row] = await db.query(
    `SELECT s.* FROM scan s JOIN repository r ON r.id = s.repository_id
     WHERE r.github_id = $1 ORDER BY s.created_at DESC LIMIT 1`,
    [repository.githubId],
  );
  return row;
};

/** `status source path:line` of the secrets of a repository. */
async function places(githubId = repository.githubId): Promise<string[]> {
  const rows: { place: string }[] = await db.query(
    `SELECT concat(f.status, ' ', o.source, ' ', o.path, ':', o.start_line) AS place
     FROM finding f JOIN repository r ON r.id = f.repository_id
     JOIN finding_occurrence o ON o.finding_id = f.id
     WHERE f.kind = 'secret' AND r.github_id = $1`,
    [githubId],
  );
  return rows.map(({ place }) => place).toSorted();
}

const state = (githubId: string): Promise<unknown[]> =>
  db.query(
    `SELECT f.kind, f.fingerprint, f.status, f.severity, f.score, f.rule_id, f.category,
       o.source, o.path, o.start_line, o.start_column,
       CASE WHEN o.source = 'history' THEN o.commit_sha END AS sha
     FROM repository r JOIN finding f ON f.repository_id = r.id
     LEFT JOIN finding_occurrence o ON o.finding_id = f.id
     WHERE r.github_id = $1
     ORDER BY f.fingerprint, o.source, o.path, o.start_line, sha`,
    [githubId],
  );

describe('a push after a change of the rules', () => {
  it('reads everything once', async () => {
    const files = { 'a.ts': acme(), 'b.ts': 'x' };
    await install(files);
    content.addFileCommit('old', 'old.ts', acme());
    await scan('incremental');
    expect(await places()).toEqual([]);

    const rule = await change('post', 'custom-rules', ACME);
    content.push('edit', { ...files, 'b.ts': 'y' });
    const before = content.readCommits.length;
    await scan('incremental');

    expect(await places()).toEqual(['open head a.ts:1', 'open history old.ts:1']);
    // All commits, also those scanned with the old rules.
    expect(content.readCommits.length - before).toBe(content.commits.length);
    const [finding] = await db.query(`SELECT rule_id, category FROM finding WHERE kind = 'secret'`);
    expect(finding).toMatchObject({ rule_id: rule.id, category: 'custom' });

    content.push('edit again', { ...files, 'b.ts': 'z' });
    const blobs = content.readBlobShas.length;
    const commits = content.readCommits.length;
    await scan('incremental');
    expect(content.readBlobShas.slice(blobs)).toEqual([fakeSha('z')]);
    expect(content.readCommits.slice(commits)).toEqual([fakeSha('commit edit again')]);
  });

  it('gives the same result as a full scan', async () => {
    let files: Record<string, string> = {
      'a.ts': acme(),
      'b.ts': github(),
      'docs/c.ts': acme(),
      '.env': 'A=1',
    };
    await install(files);
    const rule = await change('post', 'custom-rules', ACME);
    const changes: (() => Promise<unknown>)[] = [
      () => change('post', 'ignore-paths', { pattern: 'docs/' }),
      () => change('put', 'rules/builtin/github-token', { enabled: false }),
      () => change('put', `custom-rules/${rule.id}`, { ...ACME, confidence: 0.9 }),
      () => change('put', 'rules/builtin/github-token', { enabled: true }),
      () => change('put', `custom-rules/${rule.id}`, { ...ACME, pattern: 'const a = .([a-z_]+)' }),
      () => change('put', `custom-rules/${rule.id}`, { ...ACME, enabled: false }),
      () => change('delete', `custom-rules/${rule.id}`),
    ];
    for (const [step, apply] of changes.entries()) {
      await apply();
      files = { ...files, [`new${step}.ts`]: `${acme()}\n${github()}` };
      content.push(`step ${step}`, files);
      twinContent.push(`step ${step}`, files);
      await scan('incremental');
      await scan('manual', twin.githubId);

      expect(await state(repository.githubId), `step ${step}`).toEqual(await state(twin.githubId));
    }
    expect((await state(repository.githubId)).length).toBeGreaterThan(8);
  }, 30_000);

  it('does not read everything when only a name has changed', async () => {
    const files = { 'a.ts': 'x', 'b.ts': 'y' };
    await install(files);
    const rule = await change('post', 'custom-rules', ACME);
    await scan('manual');
    await change('put', `custom-rules/${rule.id}`, { ...ACME, name: 'Other' });
    content.push('edit', { ...files, 'b.ts': 'z' });
    const blobs = content.readBlobShas.length;

    await scan('incremental');

    expect(content.readBlobShas.slice(blobs)).toEqual([fakeSha('z')]);
  });
});

const outdated = async () =>
  (await owner.agent.get(`${API}/installations/${installationId}/rules`)).body.outdated;

describe('a rescan', () => {
  it('brings the repositories up to date', async () => {
    await install({ 'a.ts': acme() });
    expect(await outdated()).toEqual({ total: 0, scanning: 0 });
    const rule = await change('post', 'custom-rules', ACME);
    expect(await outdated()).toEqual({ total: 2, scanning: 0 });

    expect((await change('post', 'rescans')).scheduled).toBe(2);
    await settled();

    expect(await outdated()).toEqual({ total: 0, scanning: 0 });
    expect(await places(twin.githubId)).toEqual(['open head a.ts:1']);
    // An ignored path of one repository makes only that one outdated.
    const [{ id: repositoryId }] = await db.query(
      `SELECT id FROM repository WHERE github_id = $1`,
      [twin.githubId],
    );
    await change('post', 'ignore-paths', { pattern: 'a.ts', repositoryId });
    expect(await outdated()).toEqual({ total: 1, scanning: 0 });
    // Back to the rules of the last scan.
    await change('put', `custom-rules/${rule.id}`, { ...ACME, confidence: 0.9 });
    expect(await outdated()).toEqual({ total: 2, scanning: 0 });
    await change('put', `custom-rules/${rule.id}`, ACME);
    expect(await outdated()).toEqual({ total: 1, scanning: 0 });
  });

  it('keeps findings of a rule that was switched off', async () => {
    await install({ 'a.ts': github() });
    await change('put', 'rules/builtin/github-token', { enabled: false });
    await change('put', 'rules/builtin/generic-secret-assignment', { enabled: false });

    await change('post', 'rescans');
    await settled();

    expect(await places()).toEqual(['open head a.ts:1']);
  });
});

describe('the budget of a scan', () => {
  const slow = { ...ACME, name: 'Slow', pattern: '(?:a|a)*b' };

  it('stops custom rules, keeps what they found before and reports it', async () => {
    const files = { 'a.ts': acme(), 'b.ts': `${'a'.repeat(1500)}\n${github()}` };
    await install(files);
    await change('post', 'custom-rules', ACME);
    await scan('manual');
    expect(await places()).toEqual(['open head a.ts:1', 'open head b.ts:2']);
    expect(await lastScan()).toMatchObject({ files_truncated: 0 });

    await change('post', 'custom-rules', slow);
    runner().maxSteps = 10;
    await scan('manual');

    expect(await lastScan()).toMatchObject({ status: 'completed', files_truncated: 2 });
    expect(await places()).toEqual(['open head a.ts:1', 'open head b.ts:2']);
    // Built-in rules saw everything, so a removed secret of theirs is gone.
    content.push('fix', { 'a.ts': `${files['a.ts']} `, 'b.ts': 'a' });
    await scan('manual');
    expect(await places()).toEqual(['open head a.ts:1']);
    runner().maxSteps = defaultSteps;
    content.push('fix 2', { 'a.ts': 'x', 'b.ts': 'a' });
    await scan('manual');
    expect(await places()).toEqual([]);
  });

  it('is given to secret files first', async () => {
    const files: Record<string, string> = { '.env': `A=acme_${random(24)}` };
    for (let i = 0; i < 5; i++) {
      files[`a${i}.ts`] = acme();
    }
    await install(files);
    await change('post', 'custom-rules', ACME);
    runner().maxSteps = 120;
    await scan('manual');

    expect(await places()).toContain('open head .env:1');
    expect((await lastScan()).files_truncated).toBeGreaterThan(0);
  });
});
