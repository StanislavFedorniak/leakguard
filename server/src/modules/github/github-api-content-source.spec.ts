import { generateKeyPairSync } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerEnvironmentVariables } from '../../config/env.validation.js';
import { createBlobBatches, MAX_BATCH_BLOBS, MAX_BATCH_BYTES } from './blob-batches.js';
import type { BlobContent, BlobRef, RepositoryReader } from './content-source.js';
import { GitHubApiContentSource } from './github-api-content-source.js';
import { GitHubAppAuth } from './github-app-auth.js';

const TOKEN = 'ghs_FAKE';
const MAX_BYTES = 1000;
const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs1',
  format: 'pem',
});
const values: Record<string, string> = {
  GITHUB_APP_CLIENT_ID: 'fake-client-id',
  GITHUB_APP_PRIVATE_KEY: Buffer.from(pem).toString('base64'),
};
const config = { get: (key: string) => values[key] } as unknown as ConfigService<
  WorkerEnvironmentVariables,
  true
>;

interface Call {
  readonly path: string;
  readonly query: Record<string, string>;
  readonly body: Record<string, unknown>;
}

type Answer = (call: Call) => Response;

interface GraphqlBody {
  variables: Record<string, string>;
}

let calls: Call[];
let answers: Record<string, Answer>;

const status = (code: number, headers: Record<string, string> = {}) =>
  Response.json({ message: TOKEN }, { status: code, headers });

beforeEach(() => {
  calls = [];
  answers = {
    '/app/installations/7/access_tokens': () =>
      Response.json(
        { token: TOKEN, expires_at: new Date(Date.now() + 3_600_000).toISOString() },
        { status: 201 },
      ),
    '/installation/repositories': () =>
      Response.json({
        total_count: 1,
        repositories: [
          { id: 42, name: 'new-name', owner: { login: 'octo' }, default_branch: 'trunk' },
        ],
      }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const call: Call = {
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : {},
      };
      calls.push(call);
      const answer = answers[url.pathname];
      if (!answer) {
        throw new Error(`Unexpected request: ${url.pathname}`);
      }
      return answer(call);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(): Promise<RepositoryReader> {
  return new GitHubApiContentSource(new GitHubAppAuth(config)).open({
    installationGithubId: '7',
    repositoryGithubId: '42',
  });
}

async function read(blobs: readonly BlobRef[]): Promise<BlobContent[]> {
  const reader = await open();
  const result: BlobContent[] = [];
  for await (const blob of reader.readBlobs(blobs, MAX_BYTES)) {
    result.push(blob);
  }
  return result;
}

const refs = (...shas: string[]): BlobRef[] => shas.map((sha) => ({ sha, size: 10 }));

function shasOf(call: Call): string[] {
  const { variables } = call.body as unknown as GraphqlBody;
  return Object.entries(variables)
    .filter(([name]) => name.startsWith('o') && name !== 'owner')
    .map(([, sha]) => sha);
}

/** Answers a GraphQL query; every blob holds its own sha. */
function graphql(call: Call, overrides: Record<string, unknown> = {}): Response {
  const blobs = shasOf(call).map((sha, i) => [
    `b${i}`,
    sha in overrides ? overrides[sha] : { byteSize: 10, isTruncated: false, text: sha },
  ]);
  return Response.json({ data: { repository: Object.fromEntries(blobs) } });
}

const restBlob =
  (content: string | Buffer, size = 10) =>
  () =>
    Response.json({ content: Buffer.from(content).toString('base64'), encoding: 'base64', size });

const REPO = '/repos/octo/new-name';

const commit = (sha: string, parents = 1) => ({
  sha,
  commit: { tree: { sha: `tree-${sha}` }, committer: { date: '2026-11-01T10:00:00Z' } },
  parents: Array.from({ length: parents }, () => ({})),
});

const entry = (path: string, mode: string) => ({
  path,
  mode,
  type: 'blob',
  sha: path,
  size: 5,
});

const file = (filename: string, overrides: object = {}) => ({
  filename,
  sha: `blob-${filename}`,
  status: 'modified',
  additions: 1,
  patch: '@@ -0,0 +1 @@\n+x',
  ...overrides,
});

describe('open', () => {
  it('limits the token to contents of the one repository', async () => {
    await open();

    expect(calls[0]?.body).toEqual({
      permissions: { contents: 'read', metadata: 'read' },
      repository_ids: [42],
    });
  });

  it.each([403, 404, 422])('reports a repository that is gone (%i)', async (code) => {
    answers['/app/installations/7/access_tokens'] = () => status(code);

    await expect(open()).rejects.toMatchObject({ reason: 'unavailable' });
  });

  it('does not take another repository for the requested one', async () => {
    answers['/installation/repositories'] = () =>
      Response.json({ total_count: 1, repositories: [{ id: 43, owner: { login: 'octo' } }] });

    await expect(open()).rejects.toMatchObject({ reason: 'unavailable' });
  });
});

describe('listCommits', () => {
  it('reads pages from the same commit', async () => {
    answers[`${REPO}/commits`] = ({ query }) =>
      Response.json(
        query.page === '1'
          ? Array.from({ length: 100 }, (_, i) => commit(`c${i}`))
          : [commit('last', 2)],
      );

    const commits = await (await open()).listCommits(150);

    expect(commits).toHaveLength(101);
    expect(commits[0]).toEqual({
      sha: 'c0',
      treeSha: 'tree-c0',
      committedAt: new Date('2026-11-01T10:00:00Z'),
      isMerge: false,
    });
    expect(commits[100]?.isMerge).toBe(true);
    expect(calls.slice(-2).map(({ query }) => query.sha)).toEqual(['trunk', 'c0']);
  });

  it('respects the limit', async () => {
    answers[`${REPO}/commits`] = () =>
      Response.json(Array.from({ length: 100 }, (_, i) => commit(`c${i}`)));

    expect(await (await open()).listCommits(30)).toHaveLength(30);
  });

  it('returns nothing for an empty repository', async () => {
    answers[`${REPO}/commits`] = () => status(409);

    expect(await (await open()).listCommits(10)).toEqual([]);
  });

  it('survives an impossible date', async () => {
    answers[`${REPO}/commits`] = () =>
      Response.json([{ ...commit('a'), commit: { tree: { sha: 't' }, committer: null } }]);

    const [first] = await (await open()).listCommits(10);
    expect(first?.committedAt.getTime()).not.toBeNaN();
  });

  it.each([403, 404, 451])('reports a repository that is gone (%i)', async (code) => {
    answers[`${REPO}/commits`] = () => status(code);

    await expect((await open()).listCommits(10)).rejects.toMatchObject({ reason: 'unavailable' });
  });
});

describe('readTree', () => {
  it('returns regular files only and tells whether the tree is complete', async () => {
    answers[`${REPO}/git/trees/t`] = () =>
      Response.json({
        truncated: true,
        tree: [
          entry('a', '100644'),
          entry('run.sh', '100755'),
          entry('link', '120000'),
          entry('submodule', '160000'),
          entry('dir', '040000'),
        ],
      });

    const tree = await (await open()).readTree('t');

    expect(tree.files.map(({ path }) => path)).toEqual(['a', 'run.sh']);
    expect(tree.files[0]).toEqual({ path: 'a', blobSha: 'a', size: 5 });
    expect(tree.complete).toBe(false);
  });
});

describe('findTree', () => {
  it('returns the files of a commit', async () => {
    answers[`${REPO}/git/trees/c`] = () =>
      Response.json({ truncated: false, tree: [entry('a', '100644')] });

    const tree = await (await open()).findTree('c');

    expect(tree).toEqual({ files: [{ path: 'a', blobSha: 'a', size: 5 }], complete: true });
  });

  it.each([404, 409, 422])('returns null for the status %i', async (code) => {
    answers[`${REPO}/git/trees/c`] = () => status(code);

    await expect((await open()).findTree('c')).resolves.toBeNull();
  });

  it('does not take another failure for a missing commit', async () => {
    answers[`${REPO}/git/trees/c`] = () => status(403);

    await expect((await open()).findTree('c')).rejects.toMatchObject({ reason: 'unavailable' });
    await expect((await open()).readTree('c')).rejects.toMatchObject({ reason: 'unavailable' });
  });
});

describe('readCommitFiles', () => {
  it('reads all pages without removed files', async () => {
    answers[`${REPO}/commits/c`] = ({ query }) =>
      Response.json({
        files:
          query.page === '1'
            ? Array.from({ length: 100 }, (_, i) => file(`f${i}`))
            : [file('gone', { status: 'removed' }), file('image', { patch: undefined })],
      });

    const files = await (await open()).readCommitFiles('c');

    expect(files).toHaveLength(101);
    expect(files?.at(-1)).toEqual({
      path: 'image',
      blobSha: 'blob-image',
      additions: 1,
      patch: null,
    });
  });

  it('returns null when GitHub cannot produce the diff', async () => {
    answers[`${REPO}/commits/c`] = () => status(422);

    expect(await (await open()).readCommitFiles('c')).toBeNull();
  });
});

describe('readBlobs', () => {
  it('reads every blob once, in one query', async () => {
    answers['/graphql'] = graphql;

    expect(await read(refs('a', 'b', 'a'))).toEqual([
      { sha: 'a', text: 'a' },
      { sha: 'b', text: 'b' },
    ]);
    expect(calls.filter(({ path }) => path === '/graphql')).toHaveLength(1);
  });

  it('does not put values into the text of the query', async () => {
    answers['/graphql'] = graphql;

    await read(refs('abc123'));

    const body = calls.at(-1)?.body;
    expect(body?.query).not.toContain('abc123');
    expect(body?.query).not.toContain('octo');
    expect(body?.variables).toEqual({ owner: 'octo', repo: 'new-name', o0: 'abc123' });
  });

  it('returns no text for binary and too large blobs', async () => {
    answers['/graphql'] = (call) =>
      graphql(call, {
        bin: { byteSize: 10, isTruncated: false, text: null },
        big: { byteSize: MAX_BYTES + 1, isTruncated: true, text: 'cut' },
      });

    expect(await read(refs('bin', 'big'))).toEqual([
      { sha: 'bin', text: null },
      { sha: 'big', text: null },
    ]);
  });

  it('reads truncated and missing blobs one by one', async () => {
    answers['/graphql'] = (call) =>
      graphql(call, { cut: { byteSize: 900, isTruncated: true, text: 'c' }, none: null });
    answers[`${REPO}/git/blobs/cut`] = restBlob('complete');
    answers[`${REPO}/git/blobs/none`] = () => status(404);

    expect(await read(refs('cut', 'none', 'ok'))).toEqual([
      { sha: 'cut', text: 'complete' },
      { sha: 'none', text: null },
      { sha: 'ok', text: 'ok' },
    ]);
  });

  it('splits a batch that GitHub cannot answer', async () => {
    answers['/graphql'] = (call) => (shasOf(call).includes('bad') ? status(502) : graphql(call));
    answers[`${REPO}/git/blobs/bad`] = restBlob('bad');

    expect((await read(refs('a', 'b', 'bad', 'd'))).map(({ text }) => text)).toEqual([
      'a',
      'b',
      'bad',
      'd',
    ]);
  });

  it('does the same for errors reported with the status 200', async () => {
    answers['/graphql'] = (call) =>
      shasOf(call).length > 1
        ? Response.json({ data: { repository: null }, errors: [{ type: 'TIMEOUT' }] })
        : graphql(call);

    expect((await read(refs('a', 'b'))).map(({ text }) => text)).toEqual(['a', 'b']);
  });

  it('decodes REST blobs and recognizes binary ones', async () => {
    answers['/graphql'] = () => status(504);
    answers[`${REPO}/git/blobs/text`] = restBlob('пароль');
    answers[`${REPO}/git/blobs/bin`] = restBlob(Buffer.from([1, 0, 2]));
    answers[`${REPO}/git/blobs/big`] = restBlob('x', MAX_BYTES + 1);

    expect((await read(refs('text', 'bin', 'big'))).map(({ text }) => text)).toEqual([
      'пароль',
      null,
      null,
    ]);
  });

  it('does not hide an outage', async () => {
    answers['/graphql'] = () => status(503);
    answers[`${REPO}/git/blobs/a`] = () => status(503);

    const error: unknown = await read(refs('a', 'b')).catch((cause: unknown) => cause);

    expect(error).toMatchObject({ name: 'GitHubAppError', reason: 'failed' });
    expect(String(error)).not.toContain(TOKEN);
  });
});

describe('rate limits', () => {
  const reset = Math.ceil(Date.now() / 1000) + 600;
  const limit = (remaining: number, resource: string) => ({
    'x-ratelimit-remaining': String(remaining),
    'x-ratelimit-reset': String(reset),
    'x-ratelimit-resource': resource,
  });
  const limited = { reason: 'rate_limited', retryAt: new Date(reset * 1000) };

  it('recognizes the limit GraphQL reports with the status 200', async () => {
    answers['/graphql'] = () =>
      Response.json({ errors: [{ type: 'RATE_LIMITED' }] }, { headers: limit(0, 'graphql') });

    await expect(read(refs('a'))).rejects.toMatchObject(limited);
  });

  it('stops before the limit is used up', async () => {
    answers[`${REPO}/commits`] = () => Response.json([], { headers: limit(99, 'core') });
    const reader = await open();

    await reader.listCommits(10);
    await expect(reader.listCommits(10)).rejects.toMatchObject(limited);
    expect(calls.filter(({ path }) => path === `${REPO}/commits`)).toHaveLength(1);
  });

  it('counts REST and GraphQL separately', async () => {
    answers[`${REPO}/commits`] = () => Response.json([], { headers: limit(99, 'core') });
    answers['/graphql'] = graphql;
    const reader = await open();
    await reader.listCommits(10);

    const texts: (string | null)[] = [];
    for await (const { text } of reader.readBlobs(refs('a'), MAX_BYTES)) {
      texts.push(text);
    }
    expect(texts).toEqual(['a']);
  });
});

describe('createBlobBatches', () => {
  it('limits the number of blobs', () => {
    const blobs = Array.from({ length: MAX_BATCH_BLOBS + 1 }, (_, i) => ({ sha: `${i}`, size: 1 }));

    expect(createBlobBatches(blobs, 10).map(({ length }) => length)).toEqual([MAX_BATCH_BLOBS, 1]);
  });

  it('limits the size, but never drops a blob', () => {
    const half = MAX_BATCH_BYTES / 2;
    const blobs = [half, half, 1, MAX_BATCH_BYTES + 1].map((size, i) => ({ sha: `${i}`, size }));

    expect(createBlobBatches(blobs, half).map(({ length }) => length)).toEqual([2, 1, 1]);
  });

  it('counts an unknown size as the largest', () => {
    const blobs = ['a', 'b', 'c'].map((sha) => ({ sha, size: null }));

    expect(createBlobBatches(blobs, MAX_BATCH_BYTES / 2).map(({ length }) => length)).toEqual([
      2, 1,
    ]);
  });

  it('has nothing to do without blobs', () => {
    expect(createBlobBatches([], 10)).toEqual([]);
  });
});
