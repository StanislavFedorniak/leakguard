import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GitHubRepository } from '../../src/modules/github/github-types.js';
import { InstallationReconciler } from '../../src/modules/installations/installation-reconciler.service.js';
import { MaintenanceService } from '../../src/modules/maintenance/maintenance.service.js';
import { ScanBusyError, ScanLifecycle } from '../../src/modules/scans/scan-lifecycle.service.js';
import { ScanQueue } from '../../src/modules/scans/scan.queue.js';
import { QueueName } from '../../src/queue/queue.constants.js';
import { REQUEST_REDIS } from '../../src/redis/redis.module.js';
import { createTestApp, type TestApp, WEBHOOK_SECRET } from '../auth/test-app.js';
import { createEmptyTestDataSource } from '../database/helpers.js';
import { API, newId, organization, reader, repo, signInTo } from '../helpers/access.js';
import { fakeSha, type FakeRepository } from '../helpers/fake-content-source.js';
import { createTestWorker, type TestWorker } from '../helpers/worker-app.js';

const WAIT = { timeout: 15_000, interval: 20 };

let test: TestApp;
let worker: TestWorker;
let db: DataSource;
let redis: Redis;
let queues: Queue[];
let installation = organization();
let repository: GitHubRepository;
let content: FakeRepository;

beforeAll(async () => {
  const dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
  await dataSource.destroy();
  test = await createTestApp();
  db = test.app.get(DataSource);
  redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
  const stale = await redis.keys('bull:*');
  if (stale.length > 0) {
    await redis.del(...stale);
  }
  queues = [
    QueueName.WebhookDelivery,
    QueueName.InstallationSync,
    QueueName.ScanInitial,
    QueueName.ScanIncremental,
  ].map((name) => test.app.get<Queue>(getQueueToken(name), { strict: false }));
  worker = await createTestWorker(test);
  await worker.module.init();
});

afterAll(async () => {
  await worker?.module.close();
  await test?.app.close();
});

beforeEach(async () => {
  await settled();
  await db.query('TRUNCATE app_user, installation, webhook_delivery CASCADE');
  worker.github.reset();
  worker.source.reset();
  installation = organization();
  repository = repo('demo');
  worker.github.install(installation, [repository]);
  content = worker.source.repository(repository.githubId);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function fromWorker<T>(type: new (...args: never[]) => T): T {
  return worker.module.get<T>(type, { strict: false });
}

/** Generated at run time, so the repository contains no token. */
function fakeToken(): string {
  const tail = randomBytes(40)
    .toString('base64')
    .replaceAll(/[^A-Za-z0-9]/g, 'x')
    .slice(0, 32);
  return `ghp_FAKE${tail}`;
}

const leak = () => `t = '${fakeToken()}'`;

async function settled(): Promise<void> {
  await vi.waitFor(async () => {
    for (const queue of queues) {
      const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
      expect(Object.values(counts).every((jobs) => jobs === 0)).toBe(true);
    }
  }, WAIT);
}

async function reconcile(): Promise<void> {
  await fromWorker(InstallationReconciler).reconcile(installation.githubId);
}

/** Installs the app and waits for the full scan. */
async function install(): Promise<void> {
  await reconcile();
  await settled();
}

interface PushOptions {
  readonly branch?: string;
  readonly guid?: string;
  readonly marker?: string;
}

/** The webhook GitHub sends after a push. */
async function notify(
  { githubId }: GitHubRepository = repository,
  { branch = 'main', guid = randomUUID(), marker = 'x' }: PushOptions = {},
): Promise<void> {
  const body = JSON.stringify({
    ref: `refs/heads/${branch}`,
    installation: { id: Number(installation.githubId) },
    repository: { id: Number(githubId), default_branch: 'main' },
    commits: [{ message: marker }],
  });
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
  await request(test.baseUrl)
    .post(`${API}/webhooks/github`)
    .set('Content-Type', 'application/json')
    .set('X-GitHub-Event', 'push')
    .set('X-GitHub-Delivery', guid)
    .set('X-Hub-Signature-256', `sha256=${signature}`)
    .send(body)
    .expect(202);
}

/** A push with its webhook, processed. Returns the blobs that were read for it. */
async function push(name: string, files: Record<string, string>): Promise<string[]> {
  content.push(name, files);
  const before = content.readBlobShas.length;
  await notify();
  await settled();
  return content.readBlobShas.slice(before);
}

interface ScanRow {
  id: string;
  type: string;
  status: string;
  error_code: string | null;
  files_total: number;
  files_scanned: number;
  commits_scanned: number;
  new_findings: number;
  head_sha: string | null;
}

const scans = (): Promise<ScanRow[]> => db.query('SELECT * FROM scan ORDER BY created_at DESC');

const deliveries = async (): Promise<string[]> => {
  const rows: { status: string }[] = await db.query(
    'SELECT status FROM webhook_delivery ORDER BY created_at',
  );
  return rows.map(({ status }) => status);
};

/** `source path:line` of every occurrence of secrets. */
async function places(): Promise<string[]> {
  const rows: { place: string }[] = await db.query(
    `SELECT concat(o.source, ' ', o.path, ':', o.start_line) AS place
     FROM finding_occurrence o JOIN finding f ON f.id = o.finding_id
     WHERE f.kind = 'secret'`,
  );
  return rows.map(({ place }) => place).toSorted();
}

const onBranch = async () => (await places()).filter((place) => place.startsWith('head'));

async function notifications(): Promise<string[]> {
  const rows: { type: string }[] = await db.query('SELECT type FROM notification ORDER BY type');
  return rows.map(({ type }) => type);
}

/** Without the sha of `head` occurrences, which tells when they were seen. */
const state = (githubId: string): Promise<unknown[]> =>
  db.query(
    `SELECT f.kind, f.fingerprint, f.status, f.severity, f.score, f.rule_id, f.suggestions,
       o.source, o.path, o.start_line, o.start_column, o.severity AS "placeSeverity",
       CASE WHEN o.source = 'history' THEN o.commit_sha END AS sha
     FROM repository r JOIN finding f ON f.repository_id = r.id
     LEFT JOIN finding_occurrence o ON o.finding_id = f.id
     WHERE r.github_id = $1
     ORDER BY f.fingerprint, o.source, o.path, o.start_line, o.start_column, sha`,
    [githubId],
  );

async function insertScan(type: string, githubId = repository.githubId): Promise<string> {
  const [row]: { id: string }[] = await db.query(
    `INSERT INTO scan (repository_id, type, created_at)
     SELECT id, $2::scan_type, now() - interval '5 minutes' FROM repository WHERE github_id = $1
     RETURNING id`,
    [githubId, type],
  );
  return row?.id ?? '';
}

/** Makes a missed push possible: the last scan is in the past. */
const ageScans = () =>
  db.query(
    `UPDATE scan SET started_at = started_at - interval '2 days',
       finished_at = finished_at - interval '2 days'`,
  );

const pushedAt = (date: Date) =>
  worker.github.install(installation, [{ ...repository, pushedAt: date }]);

/** So long ago that the sweep takes the scan for lost. */
const ageQueuedScan = () =>
  db.query(`UPDATE scan SET created_at = now() - interval '2 minutes' WHERE status = 'queued'`);

const leaks = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}.ts`, leak()]));

describe('a push', () => {
  it('reads only what has changed', async () => {
    const files = { 'a.ts': leak(), 'b.ts': 'one', 'c.ts': 'two' };
    content.setFiles(files);
    await install();

    const read = await push('edit', { ...files, 'b.ts': leak(), 'd.ts': leak() });

    expect(await scans()).toMatchObject([
      {
        type: 'incremental',
        status: 'completed',
        files_total: 2,
        files_scanned: 2,
        commits_scanned: 1,
        new_findings: 2,
        head_sha: fakeSha('commit edit'),
      },
      { type: 'initial' },
    ]);
    expect(read).toHaveLength(2);
    expect(read).not.toContain(fakeSha(files['a.ts']));
    expect(await places()).toEqual([
      'head a.ts:1',
      'head b.ts:1',
      'head d.ts:1',
      'history b.ts:1',
      'history d.ts:1',
    ]);
  });

  it('gives the same result as full scans', async () => {
    const twin = repo('twin');
    worker.github.install(installation, [repository, twin]);
    const twinContent = worker.source.repository(twin.githubId);
    const tokens = Array.from({ length: 4 }, fakeToken);
    const paths = ['a.ts', 'src/b.ts', 'test/c.test.ts', '.env', 'config/d.yml', 'deep/e.json'];
    // A fixed sequence (mulberry32), so a failure can be repeated.
    let seed = 24;
    const random = (limit: number): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % limit;
    };
    let files: Record<string, string> = { 'a.ts': `t = '${tokens[0]}'` };
    content.setFiles(files);
    twinContent.setFiles(files);
    await install();

    for (let step = 0; step < 25; step++) {
      const path = paths[random(paths.length)] ?? 'a.ts';
      const { [path]: old, ...others } = files;
      const line = `token = '${tokens[random(tokens.length)]}'`;
      const actions: Record<string, string>[] = [
        { ...others, [path]: line },
        { ...files, [path]: `${'\n'.repeat(random(3))}${old ?? ''}\n${line}` },
        others,
        { ...others, [`moved/${path}`]: old ?? line },
        { ...files, '.gitignore': random(2) === 0 ? '.env\n*.pem' : '' },
      ];
      files = actions[random(actions.length)] ?? files;
      content.push(`step ${step}`, files);
      twinContent.push(`step ${step}`, files);

      await notify();
      await fromWorker(ScanQueue).addOrThrow([
        { id: await insertScan('manual', twin.githubId), type: 'manual' },
      ]);
      await settled();

      expect(await state(repository.githubId), `step ${step}`).toEqual(await state(twin.githubId));
    }
    const pushed = (await scans()).filter(({ type }) => type === 'incremental');
    expect(pushed).toHaveLength(25);
    expect(pushed.every(({ status }) => status === 'completed')).toBe(true);
    expect((await state(repository.githubId)).length).toBeGreaterThan(5);
  }, 60_000);

  it('follows renamed and deleted files', async () => {
    const token = leak();
    content.setFiles({ 'a.ts': token, 'b.ts': leak() });
    await install();

    await push('move', { 'test/a.test.ts': token });

    expect(await onBranch()).toEqual(['head test/a.test.ts:1']);
  });

  it('finds what only a merge commit has brought', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    content.setFiles({ 'a.ts': leak() });
    content.addCommit('merge', [], { isMerge: true });

    await notify();
    await settled();

    expect(await places()).toEqual(['head a.ts:1']);
  });

  it('follows a force push to an older state', async () => {
    const old = { 'a.ts': leak() };
    content.setFiles(old);
    await install();
    await push('bad', { 'a.ts': 'clean', 'b.ts': leak() });
    content.commits.shift();

    await push('again', old);

    // The history of the forced away commit stays: it is still reachable on GitHub.
    expect(await places()).toEqual(['head a.ts:1', 'history a.ts:1', 'history b.ts:1']);
  });

  it.each([
    ['the base is gone', (sha: string) => content.trees.delete(sha)],
    [
      'the tree of the base is not complete',
      (sha: string) => content.trees.set(sha, { files: [], complete: false }),
    ],
  ])('reads everything when %s', async (_case, spoil) => {
    const files = { 'a.ts': 'one', 'b.ts': 'two' };
    content.setFiles(files);
    await install();
    spoil(fakeSha('commit base'));

    await push('edit', { ...files, 'c.ts': 'three' });

    expect((await scans())[0]).toMatchObject({ status: 'completed', files_total: 3 });
  });

  it('does not take files for deleted when the new tree is not complete', async () => {
    content.setFiles({ 'a.ts': leak(), 'b.ts': leak() });
    await install();
    content.treeComplete = false;

    await push('edit', { 'c.ts': 'three' });

    expect(await onBranch()).toEqual(['head a.ts:1', 'head b.ts:1']);
  });

  it('reads no file when nothing has changed', async () => {
    content.setFiles({ 'a.ts': leak() });
    await install();

    await notify();
    await settled();

    expect((await scans())[0]).toMatchObject({ status: 'completed', files_total: 0 });
    expect(content.readBlobShas).toHaveLength(1);
    expect(await places()).toEqual(['head a.ts:1']);
  });

  it('scans the first commits of an empty repository, and its emptying', async () => {
    await install();
    await push('first', { 'a.ts': leak() });
    expect(await onBranch()).toEqual(['head a.ts:1']);

    await push('empty', {});
    expect(await onBranch()).toEqual([]);
  });

  it('checks configuration files', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();

    await push('env', { 'a.ts': 'x', '.env': 'A=1' });

    const rows: { kind: string }[] = await db.query('SELECT DISTINCT kind FROM finding');
    expect(rows.map(({ kind }) => kind)).toContain('committed_file');
  });
});

describe('the life cycle', () => {
  it.each([
    ['resolved', 'open', ['finding_reopened']],
    ['false_positive', 'false_positive', []],
    ['ignored', 'ignored', []],
  ])('of a %s secret that comes back', async (before, after, expected) => {
    const file = { 'a.ts': leak() };
    content.setFiles(file);
    await install();
    await signInTo(test, newId(), [{ installation, repositories: [reader(repository)] }]);
    await db.query(`UPDATE finding SET status = $1 WHERE kind = 'secret'`, [before]);

    await push('remove', { 'a.ts': 'clean' });
    await push('return', file);

    expect(await db.query(`SELECT status FROM finding WHERE kind = 'secret'`)).toEqual([
      { status: after },
    ]);
    expect(await notifications()).toEqual(expected);
  });
});

describe('notifications', () => {
  it.each([
    [2, ['new_finding', 'new_finding']],
    [11, ['scan_completed']],
  ])('about %i new findings', async (count, expected) => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    await signInTo(test, newId(), [{ installation, repositories: [reader(repository)] }]);

    await push('leaks', leaks(count));

    expect(await notifications()).toEqual(expected);
  });
});

describe('scheduling', () => {
  it('waits for more pushes and scans them at once', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    const add = vi.spyOn(ScanQueue.prototype, 'add').mockResolvedValue();
    for (let i = 0; i < 5; i++) {
      content.push(`push ${i}`, { 'a.ts': `${i}`, [`b${i}.ts`]: leak() });
      await notify();
    }
    await vi.waitFor(async () => {
      expect(await deliveries()).toEqual(Array(5).fill('processed'));
    }, WAIT);
    expect(await scans()).toMatchObject([{ status: 'queued' }, { type: 'initial' }]);
    expect(add).toHaveBeenCalledWith([expect.objectContaining({ type: 'incremental' })], {
      delayMs: 50,
    });
    add.mockRestore();

    await ageQueuedScan();
    await fromWorker(MaintenanceService).requeueStuckScans();
    await settled();

    const pushed = (await scans()).filter(({ type }) => type === 'incremental');
    expect(pushed).toMatchObject([{ status: 'completed', commits_scanned: 5 }]);
    expect(await onBranch()).toEqual(['head b4.ts:1']);
  });

  it('scans a push that comes during a full scan after it, and keeps the newer state', async () => {
    content.setFiles({ 'a.ts': leak() });
    // The full scan knows the old head and tree by the time of the push.
    const signals = new EventEmitter();
    const reading = once(signals, 'reading');
    const pushed = once(signals, 'pushed');
    const readBlobs = content.readBlobs.bind(content);
    vi.spyOn(content, 'readBlobs').mockImplementationOnce(async function* (refs) {
      signals.emit('reading');
      await pushed;
      yield* readBlobs(refs);
    });
    await reconcile();
    await reading;

    content.push('fix', { 'a.ts': 'clean', 'b.ts': leak() });
    await notify();
    await vi.waitFor(async () => {
      expect((await scans())[0]).toMatchObject({ type: 'incremental', status: 'queued' });
      expect(await queues[3]?.getDelayedCount()).toBe(1);
    }, WAIT);
    signals.emit('pushed');
    await settled();

    expect((await scans()).map(({ status }) => status)).toEqual(['completed', 'completed']);
    expect(await onBranch()).toEqual(['head b.ts:1']);
  });

  it('runs one scan of a repository at a time', async () => {
    await install();
    const lifecycle = fromWorker(ScanLifecycle);
    const ids = [await insertScan('incremental'), await insertScan('incremental')];

    const results = await Promise.allSettled(ids.map((id) => lifecycle.start(id)));

    const failed = results.filter((result) => result.status === 'rejected');
    expect(failed.map(({ reason }) => reason)).toEqual([expect.any(ScanBusyError)]);
    const running = (await scans()).filter(({ status }) => status === 'running');
    expect(running).toHaveLength(1);
    // A scan that is running already may be taken over.
    await expect(lifecycle.start(running[0]?.id ?? '')).resolves.toMatchObject({
      type: 'incremental',
    });
  });

  it('compares with the scan it has waited for', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    const first = await insertScan('incremental');
    const second = await insertScan('incremental');
    const lifecycle = fromWorker(ScanLifecycle);
    await lifecycle.start(first);

    // The first one is saved while the second one is being started.
    const runner = db.createQueryRunner();
    await runner.startTransaction();
    await runner.query(
      `UPDATE scan SET status = 'completed', finished_at = now(), head_sha = 'newer' WHERE id = $1`,
      [first],
    );
    const starting = lifecycle.start(second);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await runner.commitTransaction();
    await runner.release();

    await expect(starting).resolves.toMatchObject({ baseSha: 'newer' });
  });

  it('repeats nothing for a delivery that is repeated', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    const guid = randomUUID();

    await notify(repository, { guid });
    await settled();
    await notify(repository, { guid });
    await settled();

    expect(await scans()).toHaveLength(2);
  });

  it('ignores other branches', async () => {
    await install();

    await notify(repository, { branch: 'feature' });
    await settled();

    expect(await scans()).toHaveLength(1);
    expect(await deliveries()).toEqual(['skipped']);
  });

  it.each([
    ['removed', 'UPDATE repository SET removed_at = now()'],
    ['of a suspended installation', 'UPDATE installation SET suspended_at = now()'],
    ['of a deleted installation', 'UPDATE installation SET deleted_at = now()'],
  ])('does nothing for a repository that is %s', async (_case, statement) => {
    await install();
    await db.query(statement);

    await notify();
    await settled();

    expect(await scans()).toHaveLength(1);
    expect(await deliveries()).toEqual(['processed']);
  });

  it('does nothing for an unknown repository', async () => {
    await notify(repo('unknown'));
    await settled();

    expect(await scans()).toEqual([]);
    expect(await deliveries()).toEqual(['processed']);
  });

  it('stores the scan even if the queue is not available, and queues it later', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    vi.spyOn(ScanQueue.prototype, 'addOrThrow').mockRejectedValueOnce(new Error('Redis is down'));
    await notify();
    await settled();
    expect((await scans())[0]).toMatchObject({ type: 'incremental', status: 'queued' });
    expect(await deliveries()).toEqual(['processed']);

    await ageQueuedScan();
    await fromWorker(MaintenanceService).requeueStuckScans();
    await settled();

    expect((await scans()).every(({ status }) => status === 'completed')).toBe(true);
  });
});

describe('pushes without a webhook', () => {
  it('are found by the synchronization, once', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    await ageScans();
    content.push('missed', { 'a.ts': leak() });
    pushedAt(new Date(Date.now() - 3_600_000));

    await install();
    expect(await scans()).toMatchObject([{ type: 'incremental' }, { type: 'initial' }]);
    expect(await onBranch()).toEqual(['head a.ts:1']);

    await install();
    expect(await scans()).toHaveLength(2);
  });

  it('are not looked for when there were none', async () => {
    content.setFiles({ 'a.ts': 'x' });
    pushedAt(new Date(Date.now() - 86_400_000));
    await install();
    await install();

    expect(await scans()).toHaveLength(1);
  });

  it('are not scanned again soon after a failure', async () => {
    await install();
    await ageScans();
    pushedAt(new Date());
    await db.query(
      `INSERT INTO scan (repository_id, type, status, finished_at)
       SELECT id, 'incremental', 'failed', now() FROM repository`,
    );
    await install();
    expect(await scans()).toHaveLength(2);

    await ageScans();
    await install();
    expect(await scans()).toHaveLength(3);
  });
});

describe('privacy', () => {
  it('never stores, queues or logs the secret or the payload', async () => {
    const token = fakeToken();
    const marker = `FAKE-MARKER-${randomUUID()}`;
    content.setFiles({ 'a.ts': 'x' });
    await install();
    content.push('leak', { 'a.ts': `t = '${token}'` });
    await notify(repository, { marker });
    await settled();
    expect(await places()).toHaveLength(2);

    const keys = await redis.keys('*');
    const hashes = await Promise.all(
      keys.map(async (key) => ((await redis.type(key)) === 'hash' ? redis.hgetall(key) : null)),
    );
    const tables: { table_name: string }[] = await db.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const rows = await Promise.all(
      tables.map(({ table_name }) => db.query(`SELECT * FROM "${table_name}"`)),
    );
    const everything = JSON.stringify([keys, hashes, rows]) + test.logs();

    // The search would find something.
    const [last] = await scans();
    expect(JSON.stringify(hashes)).toContain(last?.id);
    expect(everything).not.toContain(token);
    expect(everything).not.toContain(marker);
  });
});
