import { createHash } from 'node:crypto';
import type {
  BlobContent,
  BlobRef,
  CommitFile,
  ContentSource,
  RepositoryReader,
  RepositoryRef,
  SourceCommit,
  SourceTree,
} from '../../src/modules/github/content-source.js';
import { GitHubAppError } from '../../src/modules/github/github-app-client.js';

export function fakeSha(text: string): string {
  return createHash('sha1').update(text).digest('hex');
}

/** A repository on the fake GitHub. An unknown commit or blob is an error of the test. */
export class FakeRepository implements RepositoryReader {
  files = new Map<string, string>();
  treeComplete = true;
  /** Newest first. */
  commits: (SourceCommit & { files: CommitFile[] | null })[] = [];
  readonly readCommits: string[] = [];
  readonly readBlobShas: string[] = [];
  /** Runs after the commits were listed. */
  onRead: () => Promise<void> = () => Promise.resolve();
  /** Files by commit, as they were when it was added. A missing commit is gone from GitHub. */
  readonly trees = new Map<string, SourceTree>();
  private readonly blobs = new Map<string, string>();

  /** Replaces the state of the branch. */
  setFiles(files: Record<string, string>): this {
    this.files = new Map(Object.entries(files));
    for (const content of this.files.values()) {
      this.addBlob(content);
    }
    if (this.commits.length === 0) {
      this.addCommit('base', []);
    }
    return this;
  }

  addBlob(content: string): string {
    const sha = fakeSha(content);
    this.blobs.set(sha, content);
    return sha;
  }

  addCommit(
    name: string,
    files: CommitFile[] | null,
    overrides: Partial<SourceCommit> = {},
  ): string {
    const sha = fakeSha(`commit ${name}`);
    const committedAt = new Date('2026-11-01T10:00:00Z');
    this.commits.unshift({
      sha,
      treeSha: 'tree',
      committedAt,
      isMerge: false,
      files,
      ...overrides,
    });
    this.trees.set(sha, this.tree());
    return sha;
  }

  /** A commit that adds a new file. */
  addFileCommit(name: string, path: string, content: string): string {
    const lines = content.split('\n');
    return this.addCommit(name, [
      {
        path,
        blobSha: this.addBlob(content),
        additions: lines.length,
        patch: [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join('\n'),
      },
    ]);
  }

  /** Replaces the state of the branch by a commit with the difference. Returns its sha. */
  push(name: string, files: Record<string, string>): string {
    const before = this.files;
    this.setFiles(files);
    const changed = [...this.files].filter(([path, content]) => before.get(path) !== content);
    return this.addCommit(
      name,
      changed.map(([path, content]) => {
        const lines = content.split('\n');
        return {
          path,
          blobSha: fakeSha(content),
          additions: lines.length,
          patch: [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join('\n'),
        };
      }),
    );
  }

  async listCommits(limit: number): Promise<SourceCommit[]> {
    await this.onRead();
    return this.commits.slice(0, limit);
  }

  readTree(): Promise<SourceTree> {
    return Promise.resolve(this.tree());
  }

  findTree(commitSha: string): Promise<SourceTree | null> {
    return Promise.resolve(this.trees.get(commitSha) ?? null);
  }

  private tree(): SourceTree {
    const files = [...this.files].map(([path, content]) => ({
      path,
      blobSha: fakeSha(content),
      size: Buffer.byteLength(content),
    }));
    return { files, complete: this.treeComplete };
  }

  async *readBlobs(refs: readonly BlobRef[]): AsyncIterable<BlobContent> {
    for (const sha of new Set(refs.map((ref) => ref.sha))) {
      this.readBlobShas.push(sha);
      const text = this.blobs.get(sha);
      if (text === undefined) {
        throw new Error(`Unknown blob ${sha}`);
      }
      yield await Promise.resolve({ sha, text: text.includes('\0') ? null : text });
    }
  }

  readCommitFiles(sha: string): Promise<CommitFile[] | null> {
    this.readCommits.push(sha);
    const commit = this.commits.find((item) => item.sha === sha);
    return commit ? Promise.resolve(commit.files) : Promise.reject(new Error('Unknown commit'));
  }
}

/** Repositories by GitHub id. The others are empty; an error is thrown when opened. */
export class FakeContentSource implements ContentSource {
  readonly repositories = new Map<string, FakeRepository | GitHubAppError>();

  /** Replaces or returns the repository. */
  repository(githubId: string): FakeRepository {
    const known = this.repositories.get(githubId);
    const repository = known instanceof FakeRepository ? known : new FakeRepository();
    this.repositories.set(githubId, repository);
    return repository;
  }

  reset(): void {
    this.repositories.clear();
  }

  open({ repositoryGithubId }: RepositoryRef): Promise<RepositoryReader> {
    const found = this.repositories.get(repositoryGithubId) ?? new FakeRepository();
    return found instanceof GitHubAppError ? Promise.reject(found) : Promise.resolve(found);
  }
}
