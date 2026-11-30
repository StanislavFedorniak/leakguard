import { randomBytes } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubAppError } from '../../src/modules/github/github-app-client.js';
import type { GitHubRepository } from '../../src/modules/github/github-types.js';
import { InstallationReconciler } from '../../src/modules/installations/installation-reconciler.service.js';
import { MaintenanceService } from '../../src/modules/maintenance/maintenance.service.js';
import { createHmacFingerprinter } from '../../src/modules/scans/hmac-fingerprinter.js';
import { ScanProcessor } from '../../src/modules/scans/scan.processor.js';
import { ScanQueue } from '../../src/modules/scans/scan.queue.js';
import { ScanResultStore } from '../../src/modules/scans/scan-result-store.js';
import { ScanRunner } from '../../src/modules/scans/scan-runner.service.js';
import { ScanService } from '../../src/modules/scans/scan.service.js';
import { QueueName } from '../../src/queue/queue.constants.js';
import { REQUEST_REDIS } from '../../src/redis/redis.module.js';
import { createTestApp, type TestApp } from '../auth/test-app.js';
import { createEmptyTestDataSource } from '../database/helpers.js';
import { newId, organization, reader, repo, signInTo } from '../helpers/access.js';
import { type FakeRepository } from '../helpers/fake-content-source.js';
import { createTestWorker, FINGERPRINT_PEPPER, type TestWorker } from '../helpers/worker-app.js';

const WAIT = { timeout: 10_000, interval: 20 };

let test: TestApp;
let worker: TestWorker;
let db: DataSource;
let redis: Redis;
let scanQueue: Queue;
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
  scanQueue = test.app.get<Queue>(getQueueToken(QueueName.ScanInitial), { strict: false });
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

async function settled(): Promise<void> {
  await vi.waitFor(async () => {
    const counts = await scanQueue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
    expect(Object.values(counts).every((jobs) => jobs === 0)).toBe(true);
  }, WAIT);
}

async function reconcile(): Promise<void> {
  await fromWorker(InstallationReconciler).reconcile(installation.githubId);
}

/** Installs the app, or repeats the synchronization, and waits for the scans. */
async function install(): Promise<void> {
  await reconcile();
  await settled();
}

async function repositoryId(): Promise<string> {
  const [row]: { id: string }[] = await db.query(`SELECT id FROM repository WHERE github_id = $1`, [
    repository.githubId,
  ]);
  return row?.id ?? '';
}

async function createScan(status = 'queued'): Promise<string> {
  const [row]: { id: string }[] = await db.query(
    `INSERT INTO scan (repository_id, type, status, started_at, created_at)
     VALUES ($1, 'manual', $2::scan_status, CASE WHEN $2 = 'running' THEN now() END,
       now() - interval '5 minutes')
     RETURNING id`,
    [await repositoryId(), status],
  );
  return row?.id ?? '';
}

async function rescan(): Promise<void> {
  await fromWorker(ScanQueue).addOrThrow([{ id: await createScan(), type: 'manual' }]);
  await settled();
}

interface ScanRow {
  id: string;
  status: string;
  error_code: string | null;
  files_total: number;
  files_scanned: number;
  files_skipped: number;
  commits_scanned: number;
  new_findings: number;
  head_sha: string | null;
}

const scans = (): Promise<ScanRow[]> => db.query('SELECT * FROM scan ORDER BY created_at DESC');

async function lastScan(): Promise<ScanRow | undefined> {
  const rows: ScanRow[] = await db.query('SELECT * FROM scan ORDER BY started_at DESC NULLS LAST');
  return rows[0];
}

interface FindingRow {
  id: string;
  kind: string;
  fingerprint: string;
  rule_id: string;
  severity: string;
  status: string;
  masked_preview: string | null;
  suggestions: string[];
}

const findings = (kind = 'secret'): Promise<FindingRow[]> =>
  db.query('SELECT * FROM finding WHERE kind = $1 ORDER BY fingerprint', [kind]);

/** `source path:line` of every occurrence of secrets. */
async function places(kind = 'secret'): Promise<string[]> {
  const rows: { place: string }[] = await db.query(
    `SELECT concat(o.source, ' ', o.path, ':', o.start_line) AS place
     FROM finding_occurrence o JOIN finding f ON f.id = o.finding_id
     WHERE f.kind = $1`,
    [kind],
  );
  return rows.map(({ place }) => place).toSorted();
}

const setStatus = (status: string) =>
  db.query(`UPDATE finding SET status = $1 WHERE kind = 'secret'`, [status]);

const changes = (): Promise<{ from_status: string; to_status: string; changed_by_id: null }[]> =>
  db.query('SELECT from_status, to_status, changed_by_id FROM finding_status_change');

async function notifications(): Promise<string[]> {
  const rows: { type: string }[] = await db.query('SELECT type FROM notification ORDER BY type');
  return rows.map(({ type }) => type);
}

async function signInReader(): Promise<void> {
  await signInTo(test, newId(), [{ installation, repositories: [reader(repository)] }]);
}

/** The limit of the test environment is 20 files. */
const filler = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`src/f${i}.ts`, `file ${i}`]));

async function reconcileWithoutScan(): Promise<void> {
  vi.spyOn(ScanQueue.prototype, 'addOrThrow').mockRejectedValueOnce(new Error('later'));
  await reconcile();
  await db.query('DELETE FROM scan');
}

describe('scheduling', () => {
  it('scans a repository once after the installation', async () => {
    content.setFiles({ 'a.txt': 'hello' });

    await install();
    await install();

    expect(await scans()).toMatchObject([{ status: 'completed', files_scanned: 1 }]);
  });

  it('scans a repository that was added later', async () => {
    await install();
    worker.github.install(installation, [repository, repo('second')]);
    await install();

    expect(await scans()).toHaveLength(2);
  });

  it('repeats a failed scan, but not at once', async () => {
    worker.source.repositories.set(repository.githubId, new GitHubAppError('unavailable'));
    await install();
    await install();
    expect(await scans()).toMatchObject([
      { status: 'failed', error_code: 'repository_unavailable' },
    ]);

    await db.query(
      `UPDATE scan SET started_at = now() - interval '1 day', finished_at = now() - interval '13 hours'`,
    );
    await install();

    expect(await scans()).toHaveLength(2);
  });

  it('stores the scan even if the queue is not available, and queues it later', async () => {
    vi.spyOn(ScanQueue.prototype, 'addOrThrow').mockRejectedValueOnce(new Error('Redis is down'));
    await reconcile();
    expect(await scans()).toMatchObject([{ status: 'queued' }]);

    await fromWorker(MaintenanceService).requeueStuckScans();
    expect(await scans()).toMatchObject([{ status: 'queued' }]);

    await db.query(`UPDATE scan SET created_at = now() - interval '2 minutes'`);
    await fromWorker(MaintenanceService).requeueStuckScans();
    await settled();

    expect(await scans()).toMatchObject([{ status: 'completed' }]);
  });

  it('takes over a scan whose worker has died', async () => {
    content.setFiles({ 'a.txt': 'hello' });
    await install();
    await createScan('running');

    await fromWorker(MaintenanceService).requeueStuckScans();
    await settled();

    expect((await scans()).map(({ status }) => status)).toEqual(['completed', 'completed']);
  });
});

describe('a full scan', () => {
  it('stores secrets of the branch and of the history as one finding', async () => {
    const token = fakeToken();
    content.setFiles({ '.gitignore': '.env', 'src/a.ts': `\nconst t = '${token}';` });
    const added = content.addFileCommit('leak', 'src/old.ts', `const t = '${token}';`);

    await install();

    const [finding, ...others] = await findings();
    expect(others).toEqual([]);
    expect(finding).toMatchObject({
      fingerprint: createHmacFingerprinter(FINGERPRINT_PEPPER)(token),
      rule_id: 'github-token',
      status: 'open',
      masked_preview: `ghp_****${token.slice(-4)}`,
    });
    expect(await places()).toEqual(['head src/a.ts:2', 'history src/old.ts:1']);
    const commits: { source: string; commit_sha: string }[] = await db.query(
      'SELECT source, commit_sha FROM finding_occurrence ORDER BY source',
    );
    expect(commits).toEqual([
      { source: 'head', commit_sha: added },
      { source: 'history', commit_sha: added },
    ]);
    expect(await lastScan()).toMatchObject({
      status: 'completed',
      head_sha: added,
      files_total: 2,
      files_scanned: 2,
      files_skipped: 0,
      commits_scanned: 2,
      new_findings: 1,
    });
  });

  it('completes for an empty repository', async () => {
    await install();

    expect(await scans()).toMatchObject([{ status: 'completed', head_sha: null, files_total: 0 }]);
    expect(await findings('gitignore')).toEqual([]);
  });

  it('reports committed secret files and gaps of .gitignore', async () => {
    content.setFiles({ '.env': 'A=1', 'deploy.pem': 'x' });

    await install();

    expect(await places('committed_file')).toEqual(['head .env:1', 'head deploy.pem:1']);
    const gaps = await findings('gitignore');
    expect(gaps.flatMap(({ suggestions }) => suggestions).toSorted()).toEqual([
      '.env',
      '/deploy.pem',
    ]);
  });

  it('is idempotent', async () => {
    const token = fakeToken();
    content.setFiles({ '.env': `T=${token}`, 'b.ts': `x('${token}')` });
    content.addFileCommit('leak', '.env', `T=${token}`);
    await install();
    const before = [await findings(), await places(), await places('committed_file')];

    await rescan();

    expect([await findings(), await places(), await places('committed_file')]).toMatchObject(
      before.map((rows) => rows.map((row) => (typeof row === 'string' ? row : { id: row.id }))),
    );
    expect((await lastScan())?.new_findings).toBe(0);
    // The commits were read by the first scan.
    expect(new Set(content.readCommits).size).toBe(content.readCommits.length);
    expect(await changes()).toEqual([]);
  });

  it('keeps secrets with the same value apart from other repositories', async () => {
    const token = fakeToken();
    const second = repo('second');
    worker.github.install(installation, [repository, second]);
    content.setFiles({ a: `t='${token}'` });
    worker.source.repository(second.githubId).setFiles({ a: `t='${token}'` });

    await install();

    expect(await findings()).toHaveLength(2);
  });

  it('never stores, queues or logs the secret', async () => {
    const tokens = [fakeToken(), fakeToken()];
    content.setFiles({ '.env': `TOKEN=${tokens[0]}` });
    content.addFileCommit('leak', 'b.ts', `const t = '${tokens[1]}'`);
    await install();
    expect(await findings()).toHaveLength(2);

    const tables: { name: string }[] = await db.query(
      `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const stored: string[] = [];
    for (const { name } of tables) {
      const rows: object[] = await db.query(`SELECT * FROM "${name}"`);
      stored.push(JSON.stringify(rows));
    }
    for (const key of await redis.keys('bull:scan-initial:*')) {
      if ((await redis.type(key)) === 'hash') {
        stored.push(JSON.stringify(await redis.hgetall(key)));
      }
    }
    stored.push(test.logs());
    for (const token of tokens) {
      expect(stored.join('\n')).not.toContain(token.slice(8));
    }
  });
});

describe('the history', () => {
  it('reads only added lines', async () => {
    content.setFiles({ a: 'x' });
    const token = fakeToken();
    content.addCommit('edit', [
      {
        path: 'a.ts',
        blobSha: content.addBlob('whole file'),
        additions: 1,
        patch: `@@ -5,2 +5,2 @@\n const t = '${token}';\n-x\n+y`,
      },
    ]);

    await install();

    expect(await findings()).toEqual([]);
  });

  it.each([
    ['missing', null],
    ['cut', '@@ -0,0 +1,2 @@\n+first'],
  ])('reads the whole file when the diff is %s', async (_case, patch) => {
    content.setFiles({ a: 'x' });
    const blobSha = content.addBlob(`first\nconst t = '${fakeToken()}';`);
    content.addCommit('big', [{ path: 'big.ts', blobSha, additions: 2, patch }]);

    await install();

    expect(await places()).toEqual(['history big.ts:2']);
  });

  it('skips merges, renames, binary and ignored files', async () => {
    content.setFiles({ a: 'x' });
    const text = `const t = '${fakeToken()}';`;
    const file = { blobSha: content.addBlob(text), additions: 1, patch: `@@ -0,0 +1 @@\n+${text}` };
    const merge = content.addCommit('merge', [{ ...file, path: 'm.ts' }], { isMerge: true });
    content.addCommit('others', [
      { ...file, path: 'moved.ts', additions: 0, patch: null },
      { ...file, path: 'image.png' },
      { ...file, path: 'node_modules/a.js' },
      { ...file, path: `${'d/'.repeat(600)}a.ts` },
    ]);

    await install();

    expect(await findings()).toEqual([]);
    expect(content.readCommits).not.toContain(merge);
    expect(await lastScan()).toMatchObject({ status: 'completed', commits_scanned: 3 });
  });

  it('reads a commit again when GitHub could not produce its diff', async () => {
    content.setFiles({ a: 'x' });
    const sha = content.addCommit('huge', null);

    await install();
    await rescan();

    expect(content.readCommits.filter((item) => item === sha)).toHaveLength(2);
  });
});

describe('the life cycle', () => {
  it('reopens a resolved secret that left the branch and came back', async () => {
    const files = { 'a.ts': `t = '${fakeToken()}'` };
    content.setFiles(files);
    await install();
    await signInReader();
    await setStatus('resolved');

    content.setFiles({ 'a.ts': 'clean' });
    await rescan();
    expect(await places()).toEqual([]);
    expect(await findings()).toMatchObject([{ status: 'resolved' }]);

    content.setFiles(files);
    await rescan();

    expect(await findings()).toMatchObject([{ status: 'open' }]);
    expect(await changes()).toEqual([
      { from_status: 'resolved', to_status: 'open', changed_by_id: null },
    ]);
    expect(await notifications()).toEqual(['finding_reopened']);
  });

  it('does not reopen a resolved secret that stays or moves', async () => {
    const line = `t = '${fakeToken()}'`;
    content.setFiles({ 'a.ts': line });
    await install();
    await setStatus('resolved');

    content.setFiles({ 'b.ts': `\n\n${line}` });
    await rescan();

    expect(await places()).toEqual(['head b.ts:3']);
    expect(await findings()).toMatchObject([{ status: 'resolved' }]);
  });

  it.each(['false_positive', 'ignored'])('never reopens a finding that is %s', async (status) => {
    const files = { 'a.ts': `t = '${fakeToken()}'` };
    content.setFiles(files);
    await install();
    await setStatus(status);
    content.setFiles({ 'a.ts': 'clean' });
    await rescan();
    content.setFiles(files);
    await rescan();

    expect(await findings()).toMatchObject([{ status }]);
    expect(await places()).toEqual(['head a.ts:1']);
  });

  it('leaves a secret open when it is only in the history', async () => {
    const token = fakeToken();
    content.setFiles({ 'a.ts': `t = '${token}'` });
    content.addFileCommit('leak', 'a.ts', `t = '${token}'`);
    await install();

    content.setFiles({ 'a.ts': 'clean' });
    await rescan();

    expect(await places()).toEqual(['history a.ts:1']);
    expect(await findings()).toMatchObject([{ status: 'open' }]);
  });

  it('resolves a .gitignore gap that was fixed, and reopens it', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    expect(await findings('gitignore')).toMatchObject([{ status: 'open' }]);

    content.setFiles({ 'a.ts': 'x', '.gitignore': '.env' });
    await rescan();
    expect(await findings('gitignore')).toMatchObject([{ status: 'resolved' }]);

    content.setFiles({ 'a.ts': 'x' });
    await rescan();
    expect(await findings('gitignore')).toMatchObject([{ status: 'open' }]);
    expect(await changes()).toHaveLength(2);
  });

  it('lowers the severity with the strongest occurrence', async () => {
    const token = fakeToken();
    content.setFiles({ '.env': `T=${token}`, 'test/a.ts': `t = '${token}'` });
    await install();
    const [before] = await findings();

    content.setFiles({ 'test/a.ts': `t = '${token}'` });
    await rescan();

    const [after] = await findings();
    expect(before?.severity).toBe('critical');
    expect(after).toMatchObject({ id: before?.id, severity: 'low' });
  });
});

describe('limits and settings', () => {
  it('takes sensitive files first', async () => {
    content.setFiles({ ...filler(30), 'z/.env': `T=${fakeToken()}` });

    await install();

    expect(await places()).toEqual(['head z/.env:1']);
    expect(await lastScan()).toMatchObject({
      files_total: 31,
      files_scanned: 20,
      files_skipped: 11,
    });
  });

  it('does not forget what it did not look at', async () => {
    const leak = { 'src/z.ts': `t = '${fakeToken()}'` };
    content.setFiles(leak);
    await install();

    content.setFiles({ ...filler(30), ...leak });
    await rescan();
    expect(await places()).toEqual(['head src/z.ts:1']);

    content.treeComplete = false;
    content.setFiles({ 'a.ts': 'x' });
    await rescan();
    expect(await places()).toEqual(['head src/z.ts:1']);

    content.treeComplete = true;
    await rescan();
    expect(await places()).toEqual([]);
  });

  it('applies rules and ignored paths of the installation', async () => {
    content.setFiles({
      'a.ts': `t = '${fakeToken()}'`,
      'skip/b.ts': `t = '${fakeToken()}'`,
      'c.txt': 'code ACME-FAKE-8f3kQ9zL2mXw7Rb1',
      '.env': 'A=1',
    });
    await reconcileWithoutScan();
    const [row]: { id: string }[] = await db.query('SELECT id FROM installation');
    await db.query(`INSERT INTO ignore_path (installation_id, pattern) VALUES ($1, 'skip/')`, [
      row?.id,
    ]);
    await db.query(
      `INSERT INTO rule_override (installation_id, rule_id, enabled)
       VALUES ($1, 'committed-env-file', false)`,
      [row?.id],
    );
    const custom: { id: string }[] = await db.query(
      `INSERT INTO custom_rule (installation_id, name, pattern, confidence)
       VALUES ($1, 'acme', 'ACME-[A-Za-z0-9-]+', 1), ($1, 'broken', '(a+)+', 1) RETURNING id`,
      [row?.id],
    );

    await rescan();

    expect(await places()).toEqual(['head a.ts:1', 'head c.txt:1']);
    expect((await findings()).map(({ rule_id }) => rule_id)).toContain(custom[0]?.id);
    expect(await findings('committed_file')).toEqual([]);
  });

  it('keeps the findings of a rule that was switched off', async () => {
    content.setFiles({ 'a.ts': `t = '${fakeToken()}'` });
    await install();
    const [found] = await findings();
    await db.query(
      `INSERT INTO rule_override (installation_id, rule_id, enabled)
       SELECT id, $1, false FROM installation`,
      [found?.rule_id],
    );

    await rescan();

    expect(await places()).toContain('head a.ts:1');
  });
});

describe('notifications', () => {
  it('sends one per user with access when something new was found', async () => {
    content.setFiles({ 'a.ts': `t = '${fakeToken()}'`, 'b.ts': `t = '${fakeToken()}'` });
    vi.spyOn(ScanQueue.prototype, 'addOrThrow').mockRejectedValueOnce(new Error('later'));
    await reconcile();
    await signInReader();
    await signInReader();
    await signInTo(test, newId(), []);
    await db.query(`UPDATE scan SET created_at = now() - interval '2 minutes'`);

    await fromWorker(MaintenanceService).requeueStuckScans();
    await settled();
    expect(await notifications()).toEqual(['scan_completed', 'scan_completed']);

    await rescan();
    expect(await notifications()).toHaveLength(2);
  });

  it('reports a failed scan', async () => {
    await install();
    await signInReader();
    worker.source.repositories.set(repository.githubId, new GitHubAppError('unavailable'));

    await rescan();

    expect(await notifications()).toEqual(['scan_failed']);
  });
});

describe('failures', () => {
  it('waits for the rate limit without using up attempts', async () => {
    content.setFiles({ 'a.ts': 'x' });
    const retryAt = new Date(Date.now() + 1500);
    worker.source.repositories.set(
      repository.githubId,
      new GitHubAppError('rate_limited', retryAt),
    );
    await reconcile();
    await vi.waitFor(async () => {
      expect(await scanQueue.getDelayedCount()).toBe(1);
      expect(await scans()).toMatchObject([{ status: 'queued' }]);
    }, WAIT);
    // The sweep does not add it once more.
    await fromWorker(ScanQueue).addOrThrow(
      (await scans()).map(({ id }) => ({ id, type: 'initial' })),
    );
    expect(await scanQueue.getWaitingCount()).toBe(0);

    worker.source.repositories.set(repository.githubId, content);
    await settled();

    expect(await scans()).toMatchObject([{ status: 'completed' }]);
    expect(Date.now()).toBeGreaterThanOrEqual(retryAt.getTime());
  });

  it('fails after the last attempt, with a code and without details', async () => {
    await install();
    const scanId = await createScan('running');
    const details = fakeToken();
    vi.spyOn(ScanRunner.prototype, 'run').mockRejectedValue(new Error(details));
    const processor = fromWorker(ScanProcessor);
    const job = (attemptsMade: number) =>
      ({ data: { scanId }, attemptsMade, opts: { attempts: 5 } }) as unknown as Job;

    const first = await processor.process(job(3)).catch((error: unknown) => error);
    expect(await lastScan()).toMatchObject({ status: 'running' });
    await expect(processor.process(job(4))).rejects.toThrow('Scan failed: Error');

    expect(await lastScan()).toMatchObject({ status: 'failed', error_code: 'internal_error' });
    expect(String(first) + (first as Error).stack + test.logs()).not.toContain(details);
  });

  it('fails a scan that kills its worker', async () => {
    await install();
    const scanId = await createScan('running');
    const processor = fromWorker(ScanProcessor);

    await processor.onFailed({ data: { scanId } } as unknown as Job);
    expect(await lastScan()).toMatchObject({ status: 'running' });
    await processor.onFailed({ data: { scanId }, finishedOn: 1 } as unknown as Job);
    expect(await lastScan()).toMatchObject({ status: 'failed' });
  });

  it('stores nothing when the repository is removed during the scan', async () => {
    content.setFiles({ 'a.ts': `t = '${fakeToken()}'` });
    content.onRead = async () => {
      await db.query('UPDATE repository SET removed_at = now()');
    };

    await install();

    expect(await findings()).toEqual([]);
    expect(await scans()).toMatchObject([
      { status: 'failed', error_code: 'repository_unavailable' },
    ]);
  });

  it.each([
    ['the repository is removed', 'UPDATE repository SET removed_at = now()'],
    ['the installation is suspended', 'UPDATE installation SET suspended_at = now()'],
    ['the installation is deleted', 'UPDATE installation SET deleted_at = now()'],
  ])('does not read GitHub when %s', async (_case, statement) => {
    await install();
    await db.query(statement);
    const open = vi.spyOn(worker.source, 'open');

    await rescan();

    expect(open).not.toHaveBeenCalled();
    expect(await lastScan()).toMatchObject({ error_code: 'repository_unavailable' });
  });

  it('rolls everything back when saving fails', async () => {
    content.setFiles({ 'a.ts': 'x' });
    await install();
    content.setFiles({ 'a.ts': `t = '${fakeToken()}'` });
    const sha = content.addCommit('next', []);
    const scanId = await createScan();
    const service = fromWorker(ScanService);
    vi.spyOn(
      ScanResultStore.prototype as unknown as { notify: () => Promise<void> },
      'notify',
    ).mockRejectedValueOnce(new Error('late'));

    await expect(service.process(scanId)).rejects.toThrow('late');
    expect(await findings()).toEqual([]);
    expect(await db.query('SELECT 1 FROM scanned_commit WHERE sha = $1', [sha])).toEqual([]);
    expect(await lastScan()).toMatchObject({ status: 'running' });

    await service.process(scanId);
    expect(await findings()).toHaveLength(1);
    expect(await lastScan()).toMatchObject({ status: 'completed', new_findings: 1 });
  });

  it('saves a scan once when two workers run it', async () => {
    content.setFiles({ 'a.ts': `t = '${fakeToken()}'` });
    await install();
    await db.query(`DELETE FROM finding WHERE kind = 'secret'`);
    const scanId = await createScan();
    const service = fromWorker(ScanService);

    await Promise.all([service.process(scanId), service.process(scanId)]);
    await service.process(scanId);

    expect(await findings()).toHaveLength(1);
    expect(await lastScan()).toMatchObject({ status: 'completed', new_findings: 1 });
  });

  it('stores previews PostgreSQL would reject', async () => {
    content.setFiles({ 'a.txt': 'x' });
    await install();
    await db.query(
      `INSERT INTO custom_rule (installation_id, name, pattern, confidence)
       SELECT id, 'odd', 'ODD-\\S+', 1 FROM installation`,
    );
    const tail = `${randomBytes(12).toString('hex')}\0🔑a`;
    content.setFiles({ 'a.txt': `${'line\n'.repeat(2000)}ODD-${tail}😀zz` });

    await rescan();

    expect(await lastScan()).toMatchObject({ status: 'completed' });
  });
});
