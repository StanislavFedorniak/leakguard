import type { Page, RepositoryDetails, ScanSummary } from '@leakguard/shared';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueueName } from '../../src/queue/queue.constants.js';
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
let queue: Queue;
let repositoryId: string;
let owner: Client;
let member: Client;

beforeAll(async () => {
  const dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
  await dataSource.destroy();
  test = await createTestApp();
  db = test.app.get(DataSource);
  fixtures = new Fixtures(db.manager);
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
  const repository = repo('demo');
  owner = await signInTo(test, '1', [{ installation, repositories: [admin(repository)] }]);
  member = await signInTo(test, '2', [{ installation, repositories: [reader(repository)] }]);
  repositoryId = (await repositories(owner)).items[0]?.id ?? '';
  // Roles of organizations are raised by the worker.
  await db.query(
    `UPDATE installation_member SET role = 'owner'
     WHERE user_id = (SELECT id FROM app_user WHERE github_id = 1)`,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

function start({ agent }: Client, id = repositoryId) {
  return agent.post(`${API}/repositories/${id}/scans`).set('Origin', APP_URL);
}

const scanCount = async (): Promise<number> => (await db.query('SELECT 1 FROM scan')).length;

async function finishAll(minutesAgo: number): Promise<void> {
  await db.query(
    `UPDATE scan SET status = 'completed', started_at = now(), finished_at = now(),
       created_at = now() - make_interval(mins => $1)`,
    [minutesAgo],
  );
}

describe('manual scan', () => {
  it('is started by an owner', async () => {
    const response = await start(owner).expect(202);
    const scan: ScanSummary = response.body;

    expect(scan).toMatchObject({ repositoryId, type: 'manual', status: 'queued', errorCode: null });
    const jobs = await queue.getJobs(['waiting']);
    expect(jobs.map(({ data }) => data)).toEqual([{ scanId: scan.id }]);
    const rows = await db.query(
      `SELECT u.github_id FROM scan s JOIN app_user u ON u.id = s.requested_by_id`,
    );
    expect(rows).toEqual([{ github_id: '1' }]);
  });

  it('is refused to a member', async () => {
    await start(member).expect(403);
    expect(await scanCount()).toBe(0);
  });

  it('is refused to the owner of another installation', async () => {
    const stranger = await signInTo(test, '3', [
      { installation: organization(), repositories: [admin(repo('other'))] },
    ]);
    await db.query(`UPDATE installation_member SET role = 'owner'`);
    await start(stranger).expect(404);
    await start(stranger, 'not-an-id').expect(404);
    expect(await scanCount()).toBe(0);
  });

  it('is refused while a full scan is active', async () => {
    await fixtures.scan(repositoryId);
    await start(owner).expect(409);
    expect(await scanCount()).toBe(1);
  });

  it('is started once by simultaneous requests', async () => {
    const results = await Promise.all([start(owner), start(owner), start(owner)]);
    expect(results.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([202, 409, 409]);
    expect(await scanCount()).toBe(1);
  });

  it('does not wait for a push scan', async () => {
    await fixtures.scan(repositoryId, { type: 'incremental' });
    await start(owner).expect(202);
  });

  it('is possible again after a while', async () => {
    await start(owner).expect(202);
    await finishAll(2);
    const response = await start(owner).expect(429);
    const wait = Number(response.headers['retry-after']);
    expect(wait).toBeGreaterThan(150);
    expect(wait).toBeLessThanOrEqual(180);

    await finishAll(6);
    await start(owner).expect(202);
  });

  it('follows an initial scan at once', async () => {
    await fixtures.scan(repositoryId);
    await finishAll(0);
    await start(owner).expect(202);
  });

  it('waits in the database when the queue is not available', async () => {
    vi.spyOn(queue, 'addBulk').mockRejectedValue(new Error('no Redis'));
    const response = await start(owner).expect(202);
    expect(response.body).toMatchObject({ status: 'queued' });
    expect(await scanCount()).toBe(1);
  });
});

describe('scans', () => {
  it('are listed from the newest to everybody who sees the repository', async () => {
    const first = await fixtures.scan(repositoryId);
    await finishAll(60);
    const push = await fixtures.scan(repositoryId, { type: 'incremental' });

    const response = await member.agent.get(`${API}/repositories/${repositoryId}/scans`);
    const page: Page<ScanSummary> = response.body;
    expect(page.items.map(({ id }) => id)).toEqual([push.id, first.id]);
    expect(page.total).toBe(2);

    const details = await member.agent.get(`${API}/scans/${first.id}`).expect(200);
    expect(details.body).toEqual(page.items[1]);
  });

  it('appear in the details of the repository, push scans excepted', async () => {
    const full = await fixtures.scan(repositoryId);
    await finishAll(60);
    await fixtures.scan(repositoryId, { type: 'incremental' });

    const response = await owner.agent.get(`${API}/repositories/${repositoryId}`).expect(200);
    const details: RepositoryDetails = response.body;
    expect(details.role).toBe('owner');
    expect(details.lastScan?.id).toBe(full.id);
    expect(details.risk).toBe(0);
  });
});
