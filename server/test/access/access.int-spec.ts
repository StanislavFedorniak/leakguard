import { randomInt } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubAppError } from '../../src/modules/github/github-app-client.js';
import type {
  GitHubInstallation,
  GitHubInstallationAccess,
  GitHubRepository,
} from '../../src/modules/github/github-types.js';
import { InstallationReconciler } from '../../src/modules/installations/installation-reconciler.service.js';
import { InstallationSyncProcessor } from '../../src/modules/installations/installation-sync.processor.js';
import { QueueName } from '../../src/queue/queue.constants.js';
import { REQUEST_REDIS } from '../../src/redis/redis.module.js';
import { APP_URL, createTestApp, type TestApp } from '../auth/test-app.js';
import { createEmptyTestDataSource } from '../database/helpers.js';
import {
  admin,
  API,
  type Client,
  installations,
  names,
  organization,
  reader,
  repo,
  repositories,
  roles,
  signInTo,
} from '../helpers/access.js';
import { createTestWorker, type TestWorker } from '../helpers/worker-app.js';

let test: TestApp;
let worker: TestWorker;
let db: DataSource;
let queue: Queue;

beforeAll(async () => {
  const dataSource = await createEmptyTestDataSource();
  await dataSource.runMigrations();
  await dataSource.destroy();
  test = await createTestApp();
  db = test.app.get(DataSource);
  queue = test.app.get<Queue>(getQueueToken(QueueName.InstallationSync), { strict: false });
  await queue.obliterate({ force: true });

  // Not started: the tests decide when the worker runs.
  worker = await createTestWorker(test);
});

afterAll(async () => {
  await worker?.module.close();
  await test?.app.close();
});

beforeEach(async () => {
  await db.query('TRUNCATE app_user, installation CASCADE');
  worker.github.reset();
  test.github.accessFailing = false;
  test.github.access = [];
});

const signIn = (
  githubId: string,
  access: GitHubInstallationAccess[],
  agent?: ReturnType<typeof request.agent>,
) => signInTo(test, githubId, access, agent);

/** Runs the worker for an installation that GitHub lists as `list`. */
async function reconcile(
  installation: GitHubInstallation,
  list: GitHubRepository[] | GitHubAppError,
): Promise<void> {
  worker.github.install(installation, list);
  await worker.module
    .get(InstallationReconciler, { strict: false })
    .reconcile(installation.githubId);
}

describe('visible repositories', () => {
  it('require a session', async () => {
    await request(test.baseUrl).get(`${API}/repositories`).expect(401);
    await request(test.baseUrl).get(`${API}/installations`).expect(401);
  });

  it('are those GitHub reports for this user, not the whole organization', async () => {
    const installation = organization();
    const shared = repo('shared');
    const secret = repo('secret');
    const alice = await signIn('1', [
      { installation, repositories: [admin(shared), admin(secret)] },
    ]);
    const bob = await signIn('2', [{ installation, repositories: [reader(shared)] }]);
    await reconcile(installation, [shared, secret]);

    expect(await names(alice)).toEqual(['octo-org/secret', 'octo-org/shared']);
    expect(await names(bob)).toEqual(['octo-org/shared']);
    expect((await repositories(bob)).total).toBe(1);
    expect(await names(bob, { search: 'secret' })).toEqual([]);
    const [item] = (await installations(bob)).items;
    expect(await names(bob, { installationId: item?.id ?? '' })).toEqual(['octo-org/shared']);
  });

  it('do not include an installation of somebody else', async () => {
    const installation = organization();
    const alice = await signIn('1', [{ installation, repositories: [admin(repo('a'))] }]);
    const [item] = (await installations(alice)).items;
    const bob = await signIn('2', []);

    expect(await names(bob, { installationId: item?.id ?? '' })).toEqual([]);
    expect((await installations(bob)).items).toEqual([]);
  });

  it('ignore the installation_id of the setup URL', async () => {
    const installation = organization({ githubId: '999' });
    await signIn('1', [{ installation, repositories: [admin(repo('a'))] }]);
    // Every sign-in of these tests carries installation_id=999.
    const bob = await signIn('2', []);

    expect((await installations(bob)).items).toEqual([]);
  });

  it('disappear when GitHub withdraws the access', async () => {
    const installation = organization();
    const a = repo('a');
    const b = repo('b');
    await signIn('1', [{ installation, repositories: [admin(a), admin(b)] }]);
    const limited = await signIn('1', [{ installation, repositories: [admin(b)] }]);
    expect(await names(limited)).toEqual(['octo-org/b']);

    const outsider = await signIn('1', []);
    expect(await names(outsider)).toEqual([]);
    expect((await installations(outsider)).items).toEqual([]);
  });

  it('follow renames and transfers by the GitHub id', async () => {
    const first = organization({ accountLogin: 'first' });
    const second = organization({ accountLogin: 'second' });
    const a = repo('a');
    const before = await repositories(
      await signIn('1', [
        { installation: first, repositories: [admin(a)] },
        { installation: second, repositories: [] },
      ]),
    );
    const client = await signIn('1', [
      { installation: first, repositories: [] },
      { installation: second, repositories: [admin({ ...a, fullName: 'second/renamed' })] },
    ]);
    const after = await repositories(client);

    expect(after.items).toHaveLength(1);
    expect(after.items[0]).toMatchObject({ id: before.items[0]?.id, fullName: 'second/renamed' });
    const owner = (await installations(client)).items.find(
      ({ accountLogin }) => accountLogin === 'second',
    );
    expect(after.items[0]?.installationId).toBe(owner?.id);
  });

  it('do not include those of a suspended installation, until it is resumed', async () => {
    const installation = organization();
    const a = repo('a');
    const access = { installation, repositories: [admin(a)] };
    await signIn('1', [access]);

    const suspended = await signIn('1', [
      { installation: { ...installation, suspendedAt: new Date() }, repositories: [] },
    ]);
    expect(await names(suspended)).toEqual([]);
    expect((await installations(suspended)).items[0]).toMatchObject({
      suspended: true,
      syncing: false,
    });

    expect(await names(await signIn('1', [access]))).toEqual(['octo-org/a']);
  });

  it('do not include removed ones, until they return', async () => {
    const installation = organization();
    const a = repo('a');
    const b = repo('b');
    const client = await signIn('1', [{ installation, repositories: [admin(a), admin(b)] }]);

    await reconcile(installation, [b]);
    expect(await names(client)).toEqual(['octo-org/b']);

    await reconcile(installation, [a, b]);
    expect(await names(client)).toEqual(['octo-org/a', 'octo-org/b']);
  });
});

describe('list of repositories', () => {
  let client: Client;

  beforeEach(async () => {
    const list = ['a_b', 'axb', '100%', 'B'].map((name) => reader(repo(name)));
    client = await signIn('1', [{ installation: organization(), repositories: list }]);
  });

  it('is split into pages without repeated rows', async () => {
    const first = await repositories(client, { limit: '3' });
    const second = await repositories(client, { limit: '3', page: '2' });

    expect(first).toMatchObject({ total: 4, page: 1, limit: 3 });
    const ids = [...first.items, ...second.items].map(({ id }) => id);
    expect(new Set(ids).size).toBe(4);
  });

  it('is searched without wildcards and regardless of case', async () => {
    expect(await names(client, { search: 'a_b' })).toEqual(['octo-org/a_b']);
    expect(await names(client, { search: '%' })).toEqual(['octo-org/100%']);
    expect(await names(client, { search: '\\' })).toEqual([]);
    expect(await names(client, { search: "' OR 1=1 --" })).toEqual([]);
    expect(await names(client, { search: 'OCTO-ORG/b' })).toEqual(['octo-org/B']);
  });

  it.each([
    'limit=101',
    'limit=0',
    'page=0',
    'page=1.5',
    'page=1e30',
    'installationId=1',
    'search=%00',
    `search=${'x'.repeat(101)}`,
    'search=a&search=b',
    'userId=1',
  ])('rejects %s', async (query) => {
    await client.agent.get(`${API}/repositories?${query}`).expect(400);
  });
});

describe('roles', () => {
  it('make the account owner the owner of a personal installation', async () => {
    const installation = organization({ accountType: 'user', accountId: '1' });
    const a = repo('a');
    const owner = await signIn('1', [{ installation, repositories: [admin(a)] }]);
    const collaborator = await signIn('2', [{ installation, repositories: [admin(a)] }]);
    await reconcile(installation, [a]);

    expect(await roles(owner)).toEqual(['owner']);
    expect(await roles(collaborator)).toEqual(['member']);
  });

  it('compare accounts by id: a taken-over login gives nothing', async () => {
    const installation = organization({
      accountType: 'user',
      accountId: '1',
      accountLogin: 'user-2',
    });
    const impostor = await signIn('2', [{ installation, repositories: [admin(repo('a'))] }]);

    expect(await roles(impostor)).toEqual(['member']);
  });

  it('make the admin of every repository an owner, but only after the worker has run', async () => {
    const installation = organization();
    const a = repo('a');
    const client = await signIn('1', [{ installation, repositories: [admin(a)] }]);
    expect((await installations(client)).items[0]).toMatchObject({ role: 'member', syncing: true });

    await reconcile(installation, [a]);
    expect((await installations(client)).items[0]).toMatchObject({ role: 'owner', syncing: false });

    // The next sign-in must not take the role away.
    expect(await roles(await signIn('1', [{ installation, repositories: [admin(a)] }]))).toEqual([
      'owner',
    ]);
  });

  it('do not make the admin of visible repositories an owner when there are others', async () => {
    const installation = organization();
    const a = repo('a');
    const client = await signIn('1', [{ installation, repositories: [admin(a)] }]);
    await reconcile(installation, [a, repo('hidden')]);

    expect(await roles(client)).toEqual(['member']);
  });

  it('need admin rights, not just access', async () => {
    const installation = organization();
    const [a, b] = [repo('a'), repo('b')];
    const client = await signIn('1', [{ installation, repositories: [admin(a), reader(b)] }]);
    await reconcile(installation, [a, b]);

    expect(await roles(client)).toEqual(['member']);
  });

  it('do not make anybody an owner of an installation without repositories', async () => {
    const installation = organization();
    const client = await signIn('1', [{ installation, repositories: [] }]);
    await reconcile(installation, []);

    expect(await roles(client)).toEqual(['member']);
  });

  it('are lowered when a new repository appears', async () => {
    const installation = organization();
    const a = repo('a');
    const client = await signIn('1', [{ installation, repositories: [admin(a)] }]);
    await reconcile(installation, [a]);
    expect(await roles(client)).toEqual(['owner']);

    // Reported at the sign-in of another member, before the worker runs.
    await signIn('2', [{ installation, repositories: [admin(repo('new'))] }]);
    expect(await roles(client)).toEqual(['member']);
  });

  it('are lowered at the sign-in after the rights are withdrawn', async () => {
    const installation = organization();
    const a = repo('a');
    await signIn('1', [{ installation, repositories: [admin(a)] }]);
    await reconcile(installation, [a]);
    const client = await signIn('1', [{ installation, repositories: [reader(a)] }]);

    expect(await roles(client)).toEqual(['member']);
  });

  it.each(['incomplete', 'failed', 'rate_limited'] as const)(
    'and repositories stay as they are when the list is %s',
    async (reason) => {
      const installation = organization();
      const client = await signIn('1', [{ installation, repositories: [admin(repo('a'))] }]);

      await expect(reconcile(installation, new GitHubAppError(reason))).rejects.toThrow(reason);

      expect(await names(client)).toEqual(['octo-org/a']);
      expect((await installations(client)).items[0]).toMatchObject({
        role: 'member',
        syncing: true,
      });
    },
  );
});

describe('sign-in', () => {
  it('fails as a whole when GitHub does not report the access', async () => {
    const installation = organization();
    await signIn('1', [{ installation, repositories: [admin(repo('a'))] }]);
    test.github.accessFailing = true;
    const { agent, location } = await signIn('1', []);

    expect(location).toBe(`${APP_URL}/login?error=github_error`);
    await agent.get(`${API}/auth/me`).expect(401);
    // Nothing was replaced by a half-read answer.
    const [row]: { count: string }[] = await db.query('SELECT count(*) FROM repository_access');
    expect(row?.count).toBe('1');
  });

  it('leaves nothing behind when saving fails in the middle', async () => {
    const good = organization();
    const bad = repo('x'.repeat(300));
    const { location } = await signIn('1', [
      { installation: good, repositories: [admin(repo('a')), admin(bad)] },
    ]);

    expect(location).toBe(`${APP_URL}/login?error=unavailable`);
    expect(await db.query('SELECT 1 FROM installation')).toEqual([]);
    expect(await db.query('SELECT 1 FROM repository')).toEqual([]);
  });

  it('replaces the previous session of the browser', async () => {
    const { agent } = await signIn('1', []);
    const redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
    const [user]: { id: string }[] = await db.query('SELECT id FROM app_user');
    const sessionsOf = () => redis.zrange(`user-sessions:${user?.id}`, 0, '-1');
    const [first] = await sessionsOf();

    await signIn('1', [], agent);

    const now = await sessionsOf();
    expect(now).toHaveLength(1);
    expect(now).not.toContain(first);
    await agent.get(`${API}/auth/me`).expect(200);
  });

  it('works in parallel, also for users of the same installations', async () => {
    // Many rows in opposite orders: without a common locking order this deadlocks.
    const all = Array.from({ length: 300 }, (_, i) => ({
      installation: organization(),
      repositories: i < 2 ? [admin(repo('a'))] : [],
    }));
    const reversed = all.toReversed();
    const { UserAccessSyncService } =
      await import('../../src/modules/installations/user-access-sync.service.js');
    const { UsersService } = await import('../../src/modules/users/users.service.js');
    const sync = test.app.get(UserAccessSyncService, { strict: false });
    const users = test.app.get(UsersService, { strict: false });
    const [one, two] = await Promise.all(
      ['1', '2'].map((githubId) =>
        users.upsertFromGitHub({ githubId, login: githubId, avatarUrl: null }),
      ),
    );
    const fetchAccess = vi
      .spyOn(test.github, 'fetchAccess')
      .mockImplementation((token) => Promise.resolve(token === 'one' ? all : reversed));

    for (let round = 0; round < 5; round++) {
      await Promise.all([
        sync.syncUser(one!, 'one'),
        sync.syncUser(two!, 'two'),
        sync.syncUser(one!, 'one'),
        sync.syncUser(two!, 'two'),
      ]);
    }
    fetchAccess.mockRestore();

    const [row]: { count: string }[] = await db.query('SELECT count(*) FROM repository_access');
    expect(row?.count).toBe('4');
  });

  it('keeps one answer of GitHub, not a mix of two, when a user signs in twice at once', async () => {
    const answers = new Map(
      ['first', 'second'].map((token) => [
        token,
        [{ installation: organization(), repositories: [admin(repo(token))] }],
      ]),
    );
    const { UserAccessSyncService } =
      await import('../../src/modules/installations/user-access-sync.service.js');
    const { UsersService } = await import('../../src/modules/users/users.service.js');
    const sync = test.app.get(UserAccessSyncService, { strict: false });
    const user = await test.app
      .get(UsersService, { strict: false })
      .upsertFromGitHub({ githubId: '1', login: 'one', avatarUrl: null });
    const fetchAccess = vi
      .spyOn(test.github, 'fetchAccess')
      .mockImplementation((token) => Promise.resolve(answers.get(token) ?? []));

    const counts = new Set<string | undefined>();
    for (let round = 0; round < 20; round++) {
      await Promise.all([sync.syncUser(user, 'first'), sync.syncUser(user, 'second')]);
      const [row]: { count: string }[] = await db.query('SELECT count(*) FROM repository_access');
      counts.add(row?.count);
    }
    fetchAccess.mockRestore();

    expect([...counts]).toEqual(['1']);
  });

  it('succeeds when the queue does not answer', async () => {
    const addBulk = vi.spyOn(queue, 'addBulk').mockReturnValue(new Promise(() => {}));
    const client = await signIn('1', [
      { installation: organization(), repositories: [admin(repo('a'))] },
    ]);
    addBulk.mockRestore();

    expect(client.location).toBe(`${APP_URL}/repositories`);
    expect(await names(client)).toEqual(['octo-org/a']);
  });

  it('stores the GitHub token nowhere', async () => {
    const installation = organization();
    await signIn('1', [{ installation, repositories: [admin(repo('a'))] }]);

    const redis = test.app.get<Redis>(REQUEST_REDIS, { strict: false });
    const keys = await redis.keys('*');
    const stored = await Promise.all(
      keys.map(async (key) =>
        (await redis.type(key)) === 'hash' ? redis.hgetall(key) : redis.get(key).catch(() => null),
      ),
    );
    const tables: { table_name: string }[] = await db.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const rows = await Promise.all(
      tables.map(({ table_name }) => db.query(`SELECT * FROM "${table_name}"`)),
    );

    const everything = JSON.stringify([keys, stored, rows]) + test.logs();
    expect(everything).toContain(installation.accountLogin);
    expect(everything).not.toContain(test.github.token);
    expect(everything).not.toContain(process.env.GITHUB_APP_PRIVATE_KEY);
  });
});

function processJob(installationGithubId: string, moveToDelayed = vi.fn()) {
  const job = { data: { installationGithubId }, moveToDelayed };
  return worker.module
    .get(InstallationSyncProcessor, { strict: false })
    .process(job as never, 'lock-token');
}

async function storedInstallation(list: GitHubAppError): Promise<string> {
  const installation = organization();
  await signIn('1', [{ installation, repositories: [] }]);
  worker.github.install(installation, list);
  return installation.githubId;
}

describe('worker', () => {
  it('postpones the job when GitHub limits the rate', async () => {
    const retryAt = new Date(Date.now() + 60_000);
    const id = await storedInstallation(new GitHubAppError('rate_limited', retryAt));
    const moveToDelayed = vi.fn();

    await expect(processJob(id, moveToDelayed)).rejects.toThrow(
      expect.objectContaining({ name: 'DelayedError' }),
    );
    expect(moveToDelayed).toHaveBeenCalledWith(retryAt.getTime(), 'lock-token');
  });

  it('does not retry for an unavailable or an unknown installation', async () => {
    const id = await storedInstallation(new GitHubAppError('unavailable'));

    await expect(processJob(id)).resolves.toBeUndefined();
    await expect(processJob(String(randomInt(1e9, 2e9)))).resolves.toBeUndefined();
  });

  it('retries after other failures', async () => {
    const id = await storedInstallation(new GitHubAppError('failed'));

    await expect(processJob(id)).rejects.toThrow(/failed/);
  });

  it('handles the job a sign-in has queued', async () => {
    await queue.obliterate({ force: true });
    const installation = organization();
    const a = repo('a');
    worker.github.install(installation, [a]);
    const access = [{ installation, repositories: [admin(a)] }];
    await signIn('1', access);
    const client = await signIn('1', access);
    // Two sign-ins, one job.
    expect(await queue.getWaitingCount()).toBe(1);

    await worker.module.init();

    await vi.waitFor(async () => expect(await roles(client)).toEqual(['owner']), 10_000);
  });
});
