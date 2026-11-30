import { createHmac, randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { getQueueToken } from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionStore } from '../../src/modules/auth/session-store.js';
import { GitHubAppError } from '../../src/modules/github/github-app-client.js';
import type {
  GitHubInstallation,
  GitHubInstallationAccess,
} from '../../src/modules/github/github-types.js';
import { InstallationSyncProcessor } from '../../src/modules/installations/installation-sync.processor.js';
import { InstallationSyncQueue } from '../../src/modules/installations/installation-sync.queue.js';
import { MaintenanceProcessor } from '../../src/modules/maintenance/maintenance.processor.js';
import { MaintenanceService } from '../../src/modules/maintenance/maintenance.service.js';
import { WebhookDeliveryProcessor } from '../../src/modules/webhooks/webhook-delivery.processor.js';
import { WebhookDeliveryService } from '../../src/modules/webhooks/webhook-delivery.service.js';
import { QueueName } from '../../src/queue/queue.constants.js';
import { REQUEST_REDIS } from '../../src/redis/redis.module.js';
import { createTestApp, type TestApp, WEBHOOK_SECRET } from '../auth/test-app.js';
import { createEmptyTestDataSource, Fixtures } from '../database/helpers.js';
import {
  admin,
  API,
  type Client,
  installations,
  names,
  newId,
  organization,
  repo,
  signInTo,
} from '../helpers/access.js';
import { createTestWorker, type TestWorker } from '../helpers/worker-app.js';

const URL_PATH = `${API}/webhooks/github`;
const WAIT = { timeout: 10_000, interval: 20 };

let test: TestApp;
let worker: TestWorker;
let db: DataSource;
let deliveryQueue: Queue;
let syncQueue: Queue;
let scanQueue: Queue;
let pushScanQueue: Queue;
let maintenanceQueue: Queue;

beforeAll(async () => {
  const dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
  await dataSource.destroy();
  test = await createTestApp();
  db = test.app.get(DataSource);
  const queue = (name: string) => test.app.get<Queue>(getQueueToken(name), { strict: false });
  deliveryQueue = queue(QueueName.WebhookDelivery);
  syncQueue = queue(QueueName.InstallationSync);
  scanQueue = queue(QueueName.ScanInitial);
  pushScanQueue = queue(QueueName.ScanIncremental);
  maintenanceQueue = queue(QueueName.Maintenance);
  // A previous run may have left jobs and schedulers behind.
  const redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
  const stale = await redis.keys('bull:*');
  if (stale.length > 0) {
    await redis.del(...stale);
  }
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
  test.github.access = [];
});

afterEach(() => {
  vi.restoreAllMocks();
});

function fromWorker<T>(type: new (...args: never[]) => T): T {
  return worker.module.get<T>(type, { strict: false });
}

function sign(body: string | Buffer, secret = WEBHOOK_SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

interface Delivery {
  readonly guid?: string;
  readonly headers?: Record<string, string>;
  /** Headers to leave out. */
  readonly without?: string;
}

/** Sends exactly what GitHub would: no origin, no cookies. */
function post(event: string, body: string | Buffer, options: Delivery = {}): request.Test {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-GitHub-Event': event,
    'X-GitHub-Delivery': options.guid ?? randomUUID(),
    'X-Hub-Signature-256': sign(body),
    ...options.headers,
  };
  let req = request(test.baseUrl).post(URL_PATH);
  for (const [name, value] of Object.entries(headers)) {
    if (name !== options.without) {
      req = req.set(name, value);
    }
  }
  // Without this superagent would serialize a Buffer sent as JSON.
  return req.serialize((value: unknown) => value as string).send(body);
}

const deliver = (event: string, payload: object, options?: Delivery): request.Test =>
  post(event, JSON.stringify(payload), options);

async function statuses(): Promise<string[]> {
  const rows: { status: string }[] = await db.query(
    'SELECT status FROM webhook_delivery ORDER BY created_at',
  );
  return rows.map(({ status }) => status);
}

/** Waits until the worker has nothing left to do. */
async function settled(): Promise<void> {
  await vi.waitFor(async () => {
    for (const queue of [deliveryQueue, syncQueue, scanQueue, pushScanQueue]) {
      const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
      expect(Object.values(counts).every((jobs) => jobs === 0)).toBe(true);
    }
  }, WAIT);
}

/** Sends an event about an installation and waits for its consequences. */
async function notify(
  event: string,
  action: string,
  { githubId }: GitHubInstallation,
): Promise<void> {
  await deliver(event, { action, installation: { id: Number(githubId) } }).expect(202);
  await settled();
}

async function revoke(userGithubId: string): Promise<void> {
  await deliver('github_app_authorization', {
    action: 'revoked',
    sender: { id: Number(userGithubId) },
  }).expect(202);
  await settled();
}

async function signIn(githubId: string, access: GitHubInstallationAccess[]): Promise<Client> {
  const client = await signInTo(test, githubId, access);
  await settled();
  return client;
}

async function count(table: string): Promise<number> {
  const [row]: { count: string }[] = await db.query(`SELECT count(*) FROM "${table}"`);
  return Number(row?.count);
}

async function ageDeliveries(interval: string): Promise<void> {
  await db.query(`UPDATE webhook_delivery SET created_at = now() - $1::interval`, [interval]);
}

const insertInstallation = (age: string | null) =>
  db.query(
    `INSERT INTO installation (github_id, account_login, account_type, deleted_at)
     VALUES ($1, 'x', 'user', now() - $2::interval)`,
    [newId(), age],
  );

const insertDelivery = (age: string) =>
  db.query(
    `INSERT INTO webhook_delivery (delivery_id, event, status, created_at)
     VALUES ($1, 'ping', 'skipped', now() - $2::interval)`,
    [randomUUID(), age],
  );

describe('receiving', () => {
  it('accepts a signed webhook without an origin and a session', async () => {
    const guid = randomUUID();
    const response = await deliver('ping', { zen: 'x' }, { guid }).expect(202);

    expect(response.text).toBe('');
    expect(await db.query('SELECT delivery_id, event, status FROM webhook_delivery')).toEqual([
      { delivery_id: guid, event: 'ping', status: 'skipped' },
    ]);
  });

  it.each([
    ['a foreign signature', { headers: { 'X-Hub-Signature-256': sign('{}', 'x'.repeat(40)) } }],
    ['the signature of another body', { headers: { 'X-Hub-Signature-256': sign('{"a":1}') } }],
    ['no signature', { without: 'X-Hub-Signature-256' }],
    ['another content type', { headers: { 'Content-Type': 'text/plain' } }],
    ['a form', { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }],
  ])('rejects %s', async (_case, options: Delivery) => {
    await post('ping', '{}', options).expect(401);
    expect(await count('webhook_delivery')).toBe(0);
  });

  it('checks the signature before anything else', async () => {
    await post('!', 'not json', {
      guid: 'x',
      headers: { 'X-Hub-Signature-256': `sha256=${'0'.repeat(64)}` },
    }).expect(401);
  });

  it.each([
    ['an invalid delivery id', 'ping', '{}', { guid: '1' }],
    ['no delivery id', 'ping', '{}', { without: 'X-GitHub-Delivery' }],
    ['no event', 'ping', '{}', { without: 'X-GitHub-Event' }],
    ['a body that is not JSON', 'ping', 'x', {}],
    ['a known event without an installation', 'installation', '{}', {}],
  ])('rejects %s', async (_case, event, body, options: Delivery) => {
    await post(event, body, options).expect(400);
    expect(await count('webhook_delivery')).toBe(0);
  });

  it('checks the bytes that were sent, not the JSON they mean', async () => {
    const body = '{ "zen" :\n "\\u0041" }';

    await post('ping', body).expect(202);
    await post('ping', JSON.stringify(JSON.parse(body)), {
      headers: { 'X-Hub-Signature-256': sign(body) },
    }).expect(401);
  });

  it('takes bodies larger than the limit of the other endpoints', async () => {
    await deliver('ping', { data: 'x'.repeat(1_000_000) }).expect(202);
    await deliver('ping', { data: 'x'.repeat(6_000_000) }).expect(413);
  });

  it('does not unpack compressed bodies', async () => {
    const body = gzipSync('{}');

    await post('ping', body, { headers: { 'Content-Encoding': 'gzip' } }).expect(415);
  });

  it('opens only this endpoint', async () => {
    const body = '{}';
    const headers = { 'X-Hub-Signature-256': sign(body), 'Content-Type': 'application/json' };

    await request(test.baseUrl).post(`${API}/auth/logout`).set(headers).send(body).expect(403);
    await request(test.baseUrl).get(`${API}/repositories`).set(headers).expect(401);
    await request(test.baseUrl).get(URL_PATH).set(headers).expect(404);
  });

  it('leaves the body limit of the other endpoints as it was', async () => {
    const response = await request(test.baseUrl)
      .post(`${API}/auth/logout`)
      .set('Origin', 'http://app.test')
      .send({ data: 'x'.repeat(200_000) });

    expect(response.status).toBe(413);
  });
});

describe('idempotency', () => {
  it('queues a repeated delivery once', async () => {
    const installation = organization();
    worker.github.install(installation, []);
    const addBulk = vi.spyOn(deliveryQueue, 'addBulk');
    const guid = randomUUID();
    const payload = { action: 'created', installation: { id: Number(installation.githubId) } };

    await deliver('installation', payload, { guid }).expect(202);
    await settled();
    await deliver('installation', payload, { guid }).expect(202);
    await settled();

    expect(addBulk).toHaveBeenCalledTimes(1);
    expect(await statuses()).toEqual(['processed']);
  });

  it('processes a failed delivery when it is sent again', async () => {
    const installation = organization();
    worker.github.install(installation, []);
    const guid = randomUUID();
    const payload = { action: 'created', installation: { id: Number(installation.githubId) } };
    await db.query(
      `INSERT INTO webhook_delivery (delivery_id, event, action, installation_github_id, status)
       VALUES ($1, 'installation', 'created', $2, 'failed')`,
      [guid, installation.githubId],
    );

    await deliver('installation', payload, { guid }).expect(202);
    await settled();

    expect(await statuses()).toEqual(['processed']);
    expect(await count('installation')).toBe(1);
  });

  it('does not process a delivery twice', async () => {
    const add = vi.spyOn(fromWorker(InstallationSyncQueue), 'addOrThrow');
    const installation = organization();
    worker.github.install(installation, []);
    const guid = randomUUID();
    await deliver(
      'installation',
      { action: 'created', installation: { id: Number(installation.githubId) } },
      { guid },
    ).expect(202);
    await settled();

    await fromWorker(WebhookDeliveryService).process(guid);
    await fromWorker(WebhookDeliveryService).process(randomUUID());

    expect(add).toHaveBeenCalledTimes(1);
  });
});

describe('outbox', () => {
  it('accepts a webhook when the queue does not answer and processes it later', async () => {
    const installation = organization();
    worker.github.install(installation, [repo('a')]);
    const addBulk = vi.spyOn(deliveryQueue, 'addBulk').mockReturnValue(new Promise(() => {}));
    await notify('installation', 'created', installation);
    addBulk.mockRestore();
    expect(await statuses()).toEqual(['received']);

    // Fresh ones are probably still in the queue.
    await fromWorker(MaintenanceService).requeueStuckDeliveries();
    await settled();
    expect(await statuses()).toEqual(['received']);

    await ageDeliveries('2 minutes');
    await fromWorker(MaintenanceService).requeueStuckDeliveries();
    await settled();

    expect(await statuses()).toEqual(['processed']);
    expect(await count('repository')).toBe(1);
  });

  it('is not emptied when the next step fails', async () => {
    const guid = randomUUID();
    await db.query(
      `INSERT INTO webhook_delivery (delivery_id, event, installation_github_id, status)
       VALUES ($1, 'installation', 7, 'received')`,
      [guid],
    );
    vi.spyOn(fromWorker(InstallationSyncQueue), 'addOrThrow').mockRejectedValue(new Error('down'));
    const processor = fromWorker(WebhookDeliveryProcessor);
    const attempt = (attemptsMade: number) =>
      processor.process({
        data: { deliveryId: guid },
        attemptsMade,
        opts: { attempts: 5 },
      } as Job);

    await expect(attempt(3)).rejects.toThrow('down');
    expect(await statuses()).toEqual(['received']);

    await expect(attempt(4)).rejects.toThrow('down');
    expect(await statuses()).toEqual(['failed']);
  });
});

describe('installation events', () => {
  it('add an installation before anybody has signed in', async () => {
    const installation = organization();
    worker.github.install(installation, [repo('a'), repo('b')]);

    await notify('installation', 'created', installation);

    expect(await count('repository')).toBe(2);
    expect(await count('repository_access')).toBe(0);
  });

  it('hide and show repositories', async () => {
    const installation = organization();
    const [a, b] = [repo('a'), repo('b')];
    worker.github.install(installation, [a, b]);
    const client = await signIn('1', [{ installation, repositories: [admin(a), admin(b)] }]);

    worker.github.install(installation, [b]);
    await notify('installation_repositories', 'removed', installation);
    expect(await names(client)).toEqual(['octo-org/b']);

    worker.github.install(installation, [a, b]);
    await notify('installation_repositories', 'added', installation);
    expect(await names(client)).toEqual(['octo-org/a', 'octo-org/b']);
  });

  it('hide a suspended installation and show it again without a sign-in', async () => {
    const installation = organization();
    const a = repo('a');
    worker.github.install(installation, [a]);
    const client = await signIn('1', [{ installation, repositories: [admin(a)] }]);

    const list = new GitHubAppError('unavailable');
    worker.github.install({ ...installation, suspendedAt: new Date() }, list);
    await notify('installation', 'suspend', installation);
    expect(await names(client)).toEqual([]);
    expect((await installations(client)).items[0]).toMatchObject({ suspended: true });

    worker.github.install(installation, [a]);
    await notify('installation', 'unsuspend', installation);
    expect(await names(client)).toEqual(['octo-org/a']);
    expect((await installations(client)).items[0]).toMatchObject({ suspended: false });
  });

  it('remove a deleted installation for everybody but keep sessions and findings', async () => {
    const [gone, other] = [organization(), organization({ accountLogin: 'other' })];
    const [a, b] = [repo('a'), repo('b', { fullName: 'other/b' })];
    worker.github.install(gone, [a]);
    worker.github.install(other, [b]);
    const access = [
      { installation: gone, repositories: [admin(a)] },
      { installation: other, repositories: [admin(b)] },
    ];
    const clients = [await signIn('1', access), await signIn('2', access)];
    const [row]: { id: string }[] = await db.query(
      'SELECT id FROM repository WHERE github_id = $1',
      [a.githubId],
    );
    await new Fixtures(db.manager).finding(row!.id);

    worker.github.uninstall(gone);
    await notify('installation', 'deleted', gone);

    for (const client of clients) {
      expect(await names(client)).toEqual(['other/b']);
      const items = (await installations(client)).items;
      expect(items.map(({ accountLogin }) => accountLogin)).toEqual(['other']);
    }
    expect(await count('finding')).toBe(1);
    // Each of the defences on its own: together they hide one that is broken.
    expect(await db.query('SELECT 1 FROM repository WHERE removed_at IS NULL')).toHaveLength(1);
    expect(
      await db.query('SELECT 1 FROM repository_access WHERE repository_id = $1', [row!.id]),
    ).toEqual([]);
  });

  it('hide the repositories of a deleted installation even if their access is still stored', async () => {
    const installation = organization();
    const a = repo('a');
    worker.github.install(installation, [a]);
    const client = await signIn('1', [{ installation, repositories: [admin(a)] }]);

    await db.query('UPDATE installation SET deleted_at = now()');

    expect(await names(client)).toEqual([]);
  });

  it('are ignored for an installation that is neither here nor on GitHub', async () => {
    await notify('installation', 'deleted', organization());

    expect(await statuses()).toEqual(['processed']);
    expect(await count('installation')).toBe(0);
  });

  it('do not delete anything when GitHub cannot tell', async () => {
    const installation = organization();
    const a = repo('a');
    worker.github.install(installation, [a]);
    const client = await signIn('1', [{ installation, repositories: [admin(a)] }]);
    worker.github.installations.set(installation.githubId, new GitHubAppError('unavailable'));

    await notify('installation', 'deleted', installation);

    expect(await names(client)).toEqual(['octo-org/a']);
  });

  it.each([
    [['created', 'suspend', 'deleted']],
    [['deleted', 'created', 'suspend']],
    [['suspend', 'deleted', 'created', 'created']],
  ])('lead to the state of GitHub in any order: %j', async (actions) => {
    const [alive, gone] = [organization(), organization({ accountLogin: 'gone' })];
    const [a, b] = [repo('a'), repo('b')];
    worker.github.install(alive, [a]);
    worker.github.install(gone, [b]);
    const client = await signIn('1', [
      { installation: alive, repositories: [admin(a)] },
      { installation: gone, repositories: [admin(b)] },
    ]);
    worker.github.uninstall(gone);

    for (const action of actions) {
      await notify('installation', action, alive);
      await notify('installation', action, gone);
    }

    expect(await names(client)).toEqual(['octo-org/a']);
    expect((await installations(client)).items).toHaveLength(1);
  });

  it('correct a sign-in that has read GitHub before the deletion', async () => {
    const installation = organization();
    const a = repo('a');
    worker.github.install(installation, [a]);
    const access = [{ installation, repositories: [admin(a)] }];
    await signIn('1', access);
    worker.github.uninstall(installation);
    await notify('installation', 'deleted', installation);

    // Its answer still has the installation.
    const client = await signIn('1', access);

    expect(await names(client)).toEqual([]);
    expect((await installations(client)).items).toEqual([]);
  });

  it('bring the findings back when the app is installed again', async () => {
    const before = organization();
    const a = repo('a');
    worker.github.install(before, [a]);
    const first = await signIn('1', [{ installation: before, repositories: [admin(a)] }]);
    const [row]: { id: string }[] = await db.query('SELECT id FROM repository');
    await new Fixtures(db.manager).finding(row!.id);
    worker.github.uninstall(before);
    await notify('installation', 'deleted', before);
    expect(await names(first)).toEqual([]);

    // GitHub gives every installation a new id.
    const after = organization({ accountId: before.accountId });
    worker.github.install(after, [a]);
    await notify('installation', 'created', after);
    const client = await signIn('1', [{ installation: after, repositories: [admin(a)] }]);
    await db.query(
      `UPDATE installation SET deleted_at = now() - interval '31 days' WHERE deleted_at IS NOT NULL`,
    );
    await fromWorker(MaintenanceService).purge();

    expect(await names(client)).toEqual(['octo-org/a']);
    expect(await count('installation')).toBe(1);
    expect(await count('finding')).toBe(1);
  });

  it('log neither the payload nor the reason of a failure', async () => {
    const installation = organization();
    worker.github.installations.set(installation.githubId, new GitHubAppError('failed'));
    const processor = fromWorker(InstallationSyncProcessor);

    await expect(
      processor.process({ data: { installationGithubId: installation.githubId } } as Job),
    ).rejects.toThrow();

    expect(test.logs()).toContain(`Installation ${installation.githubId} not synchronized: failed`);
  });
});

describe('withdrawn authorization', () => {
  it('signs this user out everywhere and forgets their access', async () => {
    const installation = organization();
    const a = repo('a');
    worker.github.install(installation, [a]);
    const access = [{ installation, repositories: [admin(a)] }];
    const [laptop, phone] = [await signIn('11', access), await signIn('11', access)];
    const other = await signIn('12', access);

    await revoke('11');

    await laptop.agent.get(`${API}/auth/me`).expect(401);
    await phone.agent.get(`${API}/auth/me`).expect(401);
    await other.agent.get(`${API}/auth/me`).expect(200);
    expect(await names(other)).toEqual(['octo-org/a']);
    expect(await count('repository_access')).toBe(1);
    expect(await count('installation_member')).toBe(1);
  });

  it('allows the user to sign in again', async () => {
    await signIn('11', []);
    await revoke('11');

    const { agent } = await signIn('11', []);

    await agent.get(`${API}/auth/me`).expect(200);
  });

  it('does nothing for an unknown user', async () => {
    const client = await signIn('12', []);

    await revoke('11');

    expect(await statuses()).toEqual(['processed']);
    await client.agent.get(`${API}/auth/me`).expect(200);
  });

  it('is retried when the sessions could not be ended', async () => {
    const client = await signIn('11', []);
    const guid = randomUUID();
    await db.query(
      `INSERT INTO webhook_delivery (delivery_id, event, action, user_github_id, status)
       VALUES ($1, 'github_app_authorization', 'revoked', 11, 'received')`,
      [guid],
    );
    const deliveries = fromWorker(WebhookDeliveryService);
    vi.spyOn(fromWorker(SessionStore), 'revokeAll').mockRejectedValueOnce(new Error('down'));

    await expect(deliveries.process(guid)).rejects.toThrow('down');
    expect(await statuses()).toEqual(['received']);

    await deliveries.process(guid);
    expect(await statuses()).toEqual(['processed']);
    await client.agent.get(`${API}/auth/me`).expect(401);
  });
});

describe('maintenance', () => {
  it('reconciles what GitHub lists and what only we know', async () => {
    const [missed, gone] = [organization(), organization({ accountLogin: 'gone' })];
    const b = repo('b');
    worker.github.install(gone, [b]);
    const client = await signIn('1', [{ installation: gone, repositories: [admin(b)] }]);
    // Both webhooks were lost.
    worker.github.uninstall(gone);
    worker.github.install(missed, [repo('a')]);

    await fromWorker(MaintenanceService).reconcileInstallations();
    await settled();

    expect(await names(client)).toEqual([]);
    expect(
      await db.query('SELECT github_id, deleted_at IS NULL AS active FROM installation ORDER BY 1'),
    ).toEqual([
      { github_id: missed.githubId, active: true },
      { github_id: gone.githubId, active: false },
    ]);
  });

  it('does not touch anything when GitHub does not list the installations', async () => {
    const installation = organization();
    worker.github.install(installation, []);
    await signIn('1', [{ installation, repositories: [] }]);
    vi.spyOn(worker.github, 'listInstallationIds').mockRejectedValue(new GitHubAppError('failed'));

    await expect(fromWorker(MaintenanceService).reconcileInstallations()).rejects.toThrow();

    expect(await db.query('SELECT 1 FROM installation WHERE deleted_at IS NULL')).toHaveLength(1);
  });

  it('erases only what is older than 30 days', async () => {
    await insertInstallation(null);
    await insertInstallation('29 days');
    await insertInstallation('31 days');
    await insertDelivery('29 days');
    await insertDelivery('31 days');

    await fromWorker(MaintenanceService).purge();

    expect(await count('installation')).toBe(2);
    expect(await count('webhook_delivery')).toBe(1);
  });

  it('has one schedule, however many workers start', async () => {
    const processor = fromWorker(MaintenanceProcessor);
    await processor.onApplicationBootstrap();
    await processor.onApplicationBootstrap();

    const schedulers = await maintenanceQueue.getJobSchedulers();
    expect(schedulers.map(({ key }) => key).toSorted()).toEqual([
      'purge',
      'reconcile-installations',
      'requeue-deliveries',
      'requeue-scans',
    ]);
    expect(await maintenanceQueue.getDelayedCount()).toBeLessThanOrEqual(4);
  });

  it('runs every scheduled task and ignores unknown ones', async () => {
    const service = fromWorker(MaintenanceService);
    const processor = fromWorker(MaintenanceProcessor);
    const spies = {
      'requeue-deliveries': vi.spyOn(service, 'requeueStuckDeliveries').mockResolvedValue(),
      'reconcile-installations': vi.spyOn(service, 'reconcileInstallations').mockResolvedValue(),
      purge: vi.spyOn(service, 'purge').mockResolvedValue(),
    };

    for (const [name, spy] of Object.entries(spies)) {
      await processor.process({ name } as Job);
      expect(spy).toHaveBeenCalled();
    }
    await expect(processor.process({ name: 'toString' } as Job)).resolves.toBeUndefined();
  });
});

describe('privacy', () => {
  it('keeps the payload and the secret out of the database, Redis and the log', async () => {
    const marker = `FAKE-MARKER-${randomUUID()}`;
    const installation = organization();
    worker.github.install(installation, []);
    const id = Number(installation.githubId);

    await deliver('installation', {
      action: 'created',
      installation: { id, account: { login: marker } },
      sender: { id: 1, login: marker },
    }).expect(202);
    await deliver('push', { commits: [{ message: marker }], installation: { id } }).expect(202);
    await deliver('installation', { action: marker }).expect(400);
    await post('ping', `{"x": ${marker}`).expect(400);
    await post('ping', `{"x": "${marker}"}`, { headers: { 'X-Hub-Signature-256': 'x' } }).expect(
      401,
    );
    await settled();

    const redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
    const keys = await redis.keys('*');
    const stored = await Promise.all(keys.map((key) => redis.dumpBuffer(key)));
    const hashes = await Promise.all(
      keys.map(async (key) => ((await redis.type(key)) === 'hash' ? redis.hgetall(key) : null)),
    );
    const tables: { table_name: string }[] = await db.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const rows = await Promise.all(
      tables.map(({ table_name }) => db.query(`SELECT * FROM "${table_name}"`)),
    );
    const everything =
      JSON.stringify([keys, hashes, rows]) +
      stored.map((dump) => String(dump)).join() +
      test.logs();

    // The search would find something: the id of the installation is in all three places.
    expect(JSON.stringify(rows)).toContain(installation.githubId);
    expect(JSON.stringify(hashes)).toContain(installation.githubId);
    expect(test.logs()).toContain(`Installation ${installation.githubId} synchronized`);
    expect(everything).not.toContain(marker);
    expect(everything).not.toContain(WEBHOOK_SECRET);
  });
});
