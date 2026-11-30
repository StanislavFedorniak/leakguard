import { Injectable } from '@nestjs/common';
import type { Octokit } from '@octokit/core';
import { RequestError } from '@octokit/request-error';
import { createBlobBatches } from './blob-batches.js';
import type {
  BlobContent,
  BlobRef,
  CommitFile,
  ContentSource,
  RepositoryReader,
  RepositoryRef,
  SourceCommit,
  SourceFile,
  SourceTree,
} from './content-source.js';
import { GitHubAppAuth, type ResponseHeaders, retryTime, toAppError } from './github-app-auth.js';
import { GitHubAppError } from './github-app-client.js';
import { PAGE_SIZE } from './paginate.js';

const TIMEOUT_MS = 30_000;
/** Requests left to the synchronization of installations, which shares the limit with scans. */
const RATE_LIMIT_RESERVE = 100;
/** GitHub lists at most 3000 files of a commit. */
const MAX_COMMIT_PAGES = 30;
const REGULAR_FILE_MODES = new Set(['100644', '100755']);
const BINARY_PROBE_BYTES = 8192;

/** The repository is gone, blocked or no longer granted to the installation. */
const GONE = [403, 404, 451];
/** 422: the token was requested for a repository the installation does not cover. */
const TOKEN_GONE = [...GONE, 422];
/** The commit is unknown, or the repository is empty. */
const MISSING_OBJECT = [404, 409, 422];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toDate(value: string | undefined): Date {
  const date = new Date(value ?? Number.NaN);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

/** Remembers how much of each rate limit is left and stops before it is used up. */
class RateLimitGuard {
  private readonly exhausted = new Map<string, ResponseHeaders>();

  constructor(octokit: Octokit) {
    octokit.hook.after('request', ({ headers }) => {
      this.update(headers);
    });
  }

  /** `resource` as GitHub names it: `core` is REST. */
  check(resource: 'core' | 'graphql'): void {
    const headers = this.exhausted.get(resource);
    if (headers) {
      throw new GitHubAppError('rate_limited', retryTime(headers));
    }
  }

  private update(headers: ResponseHeaders): void {
    const remaining = headers['x-ratelimit-remaining'];
    const resource = headers['x-ratelimit-resource'];
    if (remaining === undefined || resource === undefined) {
      return;
    }
    if (Number(remaining) < RATE_LIMIT_RESERVE) {
      this.exhausted.set(String(resource), headers);
    } else {
      this.exhausted.delete(String(resource));
    }
  }
}

interface Target {
  readonly owner: string;
  readonly repo: string;
  readonly defaultBranch: string;
}

class GitHubRepositoryReader implements RepositoryReader {
  private readonly limits: RateLimitGuard;

  constructor(
    private readonly octokit: Octokit,
    private readonly target: Target,
  ) {
    this.limits = new RateLimitGuard(octokit);
  }

  async listCommits(limit: number): Promise<SourceCommit[]> {
    const { owner, repo, defaultBranch } = this.target;
    const commits: SourceCommit[] = [];
    for (let page = 1; commits.length < limit; page++) {
      const response = await this.call(
        'core',
        () =>
          this.octokit.request('GET /repos/{owner}/{repo}/commits', {
            owner,
            repo,
            // Later pages start from the same commit, so a push cannot shift them.
            sha: commits[0]?.sha ?? defaultBranch,
            per_page: PAGE_SIZE,
            page,
          }),
        // "Git Repository is empty."
        (status) => status === 409,
      );
      const items = response?.data ?? [];
      for (const item of items) {
        commits.push({
          sha: item.sha,
          treeSha: item.commit.tree.sha,
          committedAt: toDate(item.commit.committer?.date),
          isMerge: item.parents.length > 1,
        });
      }
      if (items.length < PAGE_SIZE) {
        break;
      }
    }
    return commits.slice(0, limit);
  }

  async readTree(treeSha: string): Promise<SourceTree> {
    const tree = await this.requestTree(treeSha);
    if (!tree) {
      throw new GitHubAppError('unavailable');
    }
    return tree;
  }

  findTree(commitSha: string): Promise<SourceTree | null> {
    // The endpoint accepts a commit as well as a tree.
    return this.requestTree(commitSha, (status) => MISSING_OBJECT.includes(status));
  }

  private async requestTree(
    sha: string,
    isExpected?: (status: number) => boolean,
  ): Promise<SourceTree | null> {
    const { owner, repo } = this.target;
    const response = await this.call(
      'core',
      () =>
        this.octokit.request('GET /repos/{owner}/{repo}/git/trees/{tree_sha}', {
          owner,
          repo,
          tree_sha: sha,
          recursive: '1',
        }),
      isExpected,
    );
    if (!response) {
      return null;
    }
    const files: SourceFile[] = [];
    for (const { path, mode, sha: blobSha, size } of response.data.tree) {
      if (path && blobSha && mode && REGULAR_FILE_MODES.has(mode)) {
        files.push({ path, blobSha, size: size ?? 0 });
      }
    }
    return { files, complete: !response.data.truncated };
  }

  async *readBlobs(blobs: readonly BlobRef[], maxBytes: number): AsyncIterable<BlobContent> {
    for (const batch of createBlobBatches(blobs, maxBytes)) {
      yield* await this.readBatch(batch, maxBytes);
    }
  }

  async readCommitFiles(commitSha: string): Promise<CommitFile[] | null> {
    const { owner, repo } = this.target;
    const result: CommitFile[] = [];
    for (let page = 1; page <= MAX_COMMIT_PAGES; page++) {
      const response = await this.call(
        'core',
        () =>
          this.octokit.request('GET /repos/{owner}/{repo}/commits/{ref}', {
            owner,
            repo,
            ref: commitSha,
            per_page: PAGE_SIZE,
            page,
          }),
        // The diff is too large for GitHub.
        (status) => status === 422,
      );
      if (!response) {
        return null;
      }
      const files = response.data.files ?? [];
      for (const { filename, sha, status, additions, patch } of files) {
        if (status !== 'removed' && sha) {
          result.push({ path: filename, blobSha: sha, additions, patch: patch ?? null });
        }
      }
      if (files.length < PAGE_SIZE) {
        break;
      }
    }
    return result;
  }

  /** A batch that GitHub cannot answer is split in halves, down to single REST requests. */
  private async readBatch(batch: readonly BlobRef[], maxBytes: number): Promise<BlobContent[]> {
    const objects = await this.queryBlobs(batch);
    if (!objects) {
      const [only] = batch;
      if (only && batch.length === 1) {
        return [await this.readSingle(only.sha, maxBytes)];
      }
      const middle = Math.ceil(batch.length / 2);
      const left = await this.readBatch(batch.slice(0, middle), maxBytes);
      return [...left, ...(await this.readBatch(batch.slice(middle), maxBytes))];
    }
    const contents: BlobContent[] = [];
    for (const [i, { sha }] of batch.entries()) {
      const blob = objects[`b${i}`];
      if (isRecord(blob) && Number(blob.byteSize) > maxBytes) {
        contents.push({ sha, text: null });
      } else if (!isRecord(blob) || blob.isTruncated === true) {
        contents.push(await this.readSingle(sha, maxBytes));
      } else {
        contents.push({ sha, text: typeof blob.text === 'string' ? blob.text : null });
      }
    }
    return contents;
  }

  /** The blobs by alias, or null when the batch should be tried in smaller parts. */
  private async queryBlobs(batch: readonly BlobRef[]): Promise<Record<string, unknown> | null> {
    const { owner, repo } = this.target;
    const ids = batch.map((_, i) => `$o${i}:GitObjectID!`).join(',');
    const fields = batch
      .map((_, i) => `b${i}:object(oid:$o${i}){...on Blob{byteSize isTruncated text}}`)
      .join(' ');
    const response = await this.call(
      'graphql',
      () =>
        this.octokit.request('POST /graphql', {
          query: `query($owner:String!,$repo:String!,${ids}){repository(owner:$owner,name:$repo){${fields}}}`,
          variables: {
            owner,
            repo,
            ...Object.fromEntries(batch.map(({ sha }, i) => [`o${i}`, sha])),
          },
        }),
      // A timeout, or a failure that the smaller batch will show again.
      (status) => status >= 500,
    );
    const body: unknown = response?.data;
    if (!response || !isRecord(body)) {
      return null;
    }
    const errors: unknown[] = Array.isArray(body.errors) ? body.errors : [];
    // GraphQL reports the rate limit with the status 200.
    if (errors.some((error) => isRecord(error) && error.type === 'RATE_LIMITED')) {
      throw new GitHubAppError('rate_limited', retryTime(response.headers));
    }
    const repository = isRecord(body.data) ? body.data.repository : undefined;
    return errors.length === 0 && isRecord(repository) ? repository : null;
  }

  private async readSingle(sha: string, maxBytes: number): Promise<BlobContent> {
    const { owner, repo } = this.target;
    const response = await this.call(
      'core',
      () =>
        this.octokit.request('GET /repos/{owner}/{repo}/git/blobs/{file_sha}', {
          owner,
          repo,
          file_sha: sha,
        }),
      // One missing object must not make the repository unscannable.
      (status) => status === 404,
    );
    if (!response || (response.data.size ?? 0) > maxBytes) {
      return { sha, text: null };
    }
    const bytes = Buffer.from(response.data.content, 'base64');
    const isBinary = bytes.subarray(0, BINARY_PROBE_BYTES).includes(0);
    return { sha, text: isBinary ? null : bytes.toString('utf8') };
  }

  /** Returns null for the statuses that are an expected answer. */
  private async call<T>(
    resource: 'core' | 'graphql',
    request: () => Promise<T>,
    isExpected: (status: number) => boolean = () => false,
  ): Promise<T | null> {
    this.limits.check(resource);
    try {
      return await request();
    } catch (error) {
      if (error instanceof RequestError && isExpected(error.status)) {
        return null;
      }
      throw toAppError(error, GONE);
    }
  }
}

@Injectable()
export class GitHubApiContentSource implements ContentSource {
  constructor(private readonly auth: GitHubAppAuth) {}

  async open({
    installationGithubId,
    repositoryGithubId,
  }: RepositoryRef): Promise<RepositoryReader> {
    try {
      // The token is limited to the repository by its id. The current name is read with the same
      // token, so neither a rename nor another repository with the old name changes the target.
      const octokit = await this.auth.asInstallation(installationGithubId, {
        permissions: { contents: 'read', metadata: 'read' },
        repositoryGithubIds: [repositoryGithubId],
        timeoutMs: TIMEOUT_MS,
      });
      const { data } = await octokit.request('GET /installation/repositories', {
        per_page: PAGE_SIZE,
      });
      const found = data.repositories.find(({ id }) => String(id) === repositoryGithubId);
      if (!found) {
        throw new GitHubAppError('unavailable');
      }
      return new GitHubRepositoryReader(octokit, {
        owner: found.owner.login,
        repo: found.name,
        defaultBranch: found.default_branch,
      });
    } catch (error) {
      throw toAppError(error, TOKEN_GONE);
    }
  }
}
