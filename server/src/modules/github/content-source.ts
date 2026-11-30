/** Injection token of `ContentSource`. Available only in the worker. */
export const CONTENT_SOURCE = Symbol('CONTENT_SOURCE');

export interface RepositoryRef {
  readonly installationGithubId: string;
  readonly repositoryGithubId: string;
}

export interface SourceCommit {
  readonly sha: string;
  readonly treeSha: string;
  readonly committedAt: Date;
  readonly isMerge: boolean;
}

export interface SourceFile {
  readonly path: string;
  readonly blobSha: string;
  /** Bytes. */
  readonly size: number;
}

export interface SourceTree {
  /** Regular files only: no symbolic links and no submodules. */
  readonly files: readonly SourceFile[];
  /** False when the repository is too large and GitHub left some files out. */
  readonly complete: boolean;
}

export interface BlobRef {
  readonly sha: string;
  /** Null when it is not known in advance. */
  readonly size: number | null;
}

export interface BlobContent {
  readonly sha: string;
  /** Null when the blob is binary, larger than the limit or not readable. */
  readonly text: string | null;
}

/** A file a commit has added or changed. */
export interface CommitFile {
  readonly path: string;
  readonly blobSha: string;
  /** Number of lines the commit adds to the file. */
  readonly additions: number;
  /** Hunks of the diff; absent for binary and very large files, and may be cut. */
  readonly patch: string | null;
}

/** Reads one repository. Errors are `GitHubAppError`. */
export interface RepositoryReader {
  /** Newest first, from the head of the default branch. Empty for an empty repository. */
  listCommits(limit: number): Promise<SourceCommit[]>;
  readTree(treeSha: string): Promise<SourceTree>;
  /** Files of a commit; null when GitHub no longer has it, e.g. after a force push. */
  findTree(commitSha: string): Promise<SourceTree | null>;
  /** Every distinct blob exactly once. */
  readBlobs(blobs: readonly BlobRef[], maxBytes: number): AsyncIterable<BlobContent>;
  /** Null when GitHub cannot produce the diff. */
  readCommitFiles(commitSha: string): Promise<CommitFile[] | null>;
}

/** Where file contents come from. The GitHub API today; a clone could replace it. */
export interface ContentSource {
  open(repository: RepositoryRef): Promise<RepositoryReader>;
}
