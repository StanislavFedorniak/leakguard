import { setImmediate as nextTick } from 'node:timers/promises';
import {
  checkGitignore,
  type ConfigFileIssue,
  createFindingAggregator,
  type FindingAggregator,
  findCommittedSensitiveFiles,
  type FindingCandidate,
  type Fingerprinter,
  parsePatch,
  scanPatch,
  type StepBudget,
} from '@leakguard/detector';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In } from 'typeorm';
import type { WorkerEnvironmentVariables } from '../../config/env.validation.js';
import {
  type BlobRef,
  CONTENT_SOURCE,
  type ContentSource,
  type RepositoryReader,
  type SourceCommit,
  type SourceFile,
  type SourceTree,
} from '../github/content-source.js';
import { DetectorFactory, type ScanRules } from './detector-factory.service.js';
import { isScannablePath, MAX_PATH_LENGTH, selectFiles } from './file-selection.js';
import { createHmacFingerprinter } from './hmac-fingerprinter.js';
import type { ScanTarget } from './scan-lifecycle.service.js';
import type { FoundFinding, KnownOccurrence, ReadCommit, ScanOutcome } from './scan-outcome.js';
import { ScannedCommit } from './scanned-commit.entity.js';
import { changedFiles } from './tree-diff.js';

const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
/** GitHub asks for few simultaneous requests. */
const PARALLEL_COMMITS = 5;
/**
 * Steps the custom rules of one scan may take: tens of seconds. The limit per file alone would let
 * one installation occupy the worker for long. Files come in the order of their priority, so the
 * likely places of secrets are covered first.
 */
const MAX_SCAN_STEPS = 2_000_000_000;
const GITIGNORE = '.gitignore';

interface Context {
  readonly reader: RepositoryReader;
  readonly rules: ScanRules;
  readonly aggregator: FindingAggregator;
  readonly steps: StepBudget;
  /** What the custom rules did not see completely: paths, with the commit for diffs. */
  readonly truncated: Set<string>;
}

interface HeadResult {
  readonly scannedPaths: ReadonlySet<string>;
  /** Scanned, but not completely by the custom rules. */
  readonly truncatedPaths: ReadonlySet<string>;
  /** Null when the file could not be read, '' when there is none. */
  readonly gitignore: string | null;
}

function addTo<T>(map: Map<string, T[]>, key: string, value: T): void {
  const values = map.get(key);
  if (values) {
    values.push(value);
  } else {
    map.set(key, [value]);
  }
}

/** Reads a repository and finds everything in it. Stores nothing. */
@Injectable()
export class ScanRunner {
  private readonly fingerprinter: Fingerprinter;
  private readonly maxFiles: number;
  private readonly maxCommits: number;
  private readonly maxFileBytes: number;
  /** Lowered by tests. */
  maxSteps = MAX_SCAN_STEPS;

  constructor(
    private readonly dataSource: DataSource,
    private readonly detectors: DetectorFactory,
    @Inject(CONTENT_SOURCE) private readonly source: ContentSource,
    config: ConfigService<WorkerEnvironmentVariables, true>,
  ) {
    this.fingerprinter = createHmacFingerprinter(config.get('FINGERPRINT_PEPPER', { infer: true }));
    this.maxFiles = config.get('SCAN_MAX_FILES', { infer: true });
    this.maxCommits = config.get('SCAN_MAX_COMMITS', { infer: true });
    this.maxFileBytes = config.get('SCAN_MAX_FILE_BYTES', { infer: true });
  }

  async run(target: ScanTarget): Promise<ScanOutcome> {
    const reader = await this.source.open(target);
    const rules = await this.detectors.create(target.installationId, target.repositoryId);
    const aggregator = createFindingAggregator({ fingerprinter: this.fingerprinter });
    const context: Context = {
      reader,
      rules,
      aggregator,
      steps: { remaining: this.maxSteps },
      truncated: new Set(),
    };

    const commits = await reader.listCommits(this.maxCommits);
    // Everything below belongs to this commit, even if somebody pushes in the meantime.
    const [head] = commits;
    const tree: SourceTree = head
      ? await reader.readTree(head.treeSha)
      : { files: [], complete: true };

    const files = head ? await this.filesToScan(context, target, head, tree) : [];
    const headResult = await this.scanHead(context, tree, files);
    const { scannedPaths, gitignore } = headResult;
    const readCommits = await this.scanHistory(context, target.repositoryId, commits);

    const headSha = head?.sha ?? null;
    const findings = new Map<string, FoundFinding>();
    if (headSha !== null) {
      const issues = this.configIssues(rules, tree, gitignore).map((issue) =>
        this.fromIssue(issue, headSha),
      );
      const secrets = aggregator
        .result()
        .map((candidate) => this.fromCandidate(candidate, headSha));
      for (const finding of [...issues, ...secrets]) {
        findings.set(finding.fingerprint, finding);
      }
    }
    return {
      headSha,
      rulesHash: rules.hash,
      findings: [...findings.values()],
      commits: readCommits,
      filesTotal: files.length,
      filesScanned: scannedPaths.size,
      filesTruncated: context.truncated.size,
      categories: Object.fromEntries(
        rules.detector.rules.map(({ id, category }) => [id, category]),
      ),
      isGone: this.goneCheck(rules, tree, headResult),
    };
  }

  /**
   * What differs from the state of the last scan. The result for a file depends only on its path,
   * its content and the rules, so with the same rules the stored result of the others still holds.
   */
  private async filesToScan(
    { reader, rules }: Context,
    { type, baseSha, baseRulesHash }: ScanTarget,
    head: SourceCommit,
    tree: SourceTree,
  ): Promise<readonly SourceFile[]> {
    if (type !== 'incremental' || baseSha === null || baseRulesHash !== rules.hash) {
      return tree.files;
    }
    if (baseSha === head.sha) {
      return [];
    }
    const base = await reader.findTree(baseSha);
    return base?.complete ? changedFiles(base.files, tree.files) : tree.files;
  }

  private async scanHead(
    { reader, rules: { detector }, aggregator, steps, truncated }: Context,
    tree: SourceTree,
    files: readonly SourceFile[],
  ): Promise<HeadResult> {
    const selected = selectFiles(files, (path) => detector.isIgnored(path), {
      maxFiles: this.maxFiles,
      maxFileBytes: this.maxFileBytes,
      maxTotalBytes: MAX_TOTAL_BYTES,
    });
    const pathsByBlob = new Map<string, string[]>();
    for (const { path, blobSha } of selected) {
      addTo(pathsByBlob, blobSha, path);
    }
    const gitignoreFile = tree.files.find(({ path }) => path === GITIGNORE);
    const blobs: BlobRef[] = selected.map(({ blobSha, size }) => ({ sha: blobSha, size }));
    if (gitignoreFile && gitignoreFile.size <= this.maxFileBytes) {
      // Needed for the check even when the file itself was not selected.
      blobs.unshift({ sha: gitignoreFile.blobSha, size: gitignoreFile.size });
    }

    const scannedPaths = new Set<string>();
    const truncatedPaths = new Set<string>();
    let gitignore: string | null = gitignoreFile ? null : '';
    for await (const { sha, text } of reader.readBlobs(blobs, this.maxFileBytes)) {
      if (sha === gitignoreFile?.blobSha) {
        gitignore = text;
      }
      // The same content is scanned for every path, because the path affects the result.
      for (const path of text === null ? [] : (pathsByBlob.get(sha) ?? [])) {
        const { detections, skipped, exhausted } = detector.scan({
          path,
          content: text ?? '',
          sharedSteps: steps,
        });
        if (exhausted) {
          truncatedPaths.add(path);
          truncated.add(path);
        }
        if (skipped === null) {
          scannedPaths.add(path);
          for (const detection of detections) {
            aggregator.add({ path, detection });
          }
        }
      }
      // Lets the queue renew its lock on the job.
      await nextTick();
    }
    return { scannedPaths, truncatedPaths, gitignore };
  }

  /** Scans what each commit adds. Returns the commits that need not be read again. */
  private async scanHistory(
    context: Context,
    repositoryId: string,
    commits: readonly SourceCommit[],
  ): Promise<ReadCommit[]> {
    const known = await this.dataSource.getRepository(ScannedCommit).find({
      select: { sha: true },
      where: {
        repositoryId,
        sha: In(commits.map(({ sha }) => sha)),
        // Other rules may have missed something in the rest.
        scan: { rulesHash: context.rules.hash },
      },
    });
    const knownShas = new Set(known.map(({ sha }) => sha));
    const fresh = commits.filter(({ sha }) => !knownShas.has(sha));
    const read: ReadCommit[] = [];
    for (let i = 0; i < fresh.length; i += PARALLEL_COMMITS) {
      const part = fresh.slice(i, i + PARALLEL_COMMITS);
      const results = await Promise.all(
        // A merge repeats the changes of the merged commits, which are in the list themselves.
        part.map(async ({ isMerge, sha }) => (isMerge ? [] : context.reader.readCommitFiles(sha))),
      );
      const incomplete = new Map<string, { path: string; commitSha: string }[]>();
      for (const [j, commit] of part.entries()) {
        const files = results[j];
        if (!files) {
          continue;
        }
        read.push({ sha: commit.sha, committedAt: commit.committedAt });
        for (const { path, blobSha, additions, patch } of files) {
          const isSkipped =
            additions === 0 || !isScannablePath(path) || context.rules.detector.isIgnored(path);
          if (!isSkipped && !this.scanDiff(context, commit.sha, path, additions, patch)) {
            addTo(incomplete, blobSha, { path, commitSha: commit.sha });
          }
          await nextTick();
        }
      }
      await this.scanWholeFiles(context, incomplete);
    }
    return read;
  }

  /** Returns false when the diff is missing, cut or too large to be scanned. */
  private scanDiff(
    { rules: { detector }, aggregator, steps, truncated }: Context,
    commitSha: string,
    path: string,
    additions: number,
    patch: string | null,
  ): boolean {
    const parsed = parsePatch(patch ?? '');
    if (parsed.addedLines !== additions) {
      return false;
    }
    const { detections, skipped, exhausted } = scanPatch(detector, path, parsed, steps);
    if (exhausted) {
      truncated.add(`${commitSha}:${path}`);
    }
    for (const detection of detections) {
      aggregator.add({ path, commitSha, detection });
    }
    return skipped !== 'too-large';
  }

  /** The fallback for incomplete diffs: everything in the file counts as added by the commit. */
  private async scanWholeFiles(
    { reader, rules: { detector }, aggregator, steps, truncated }: Context,
    files: ReadonlyMap<string, { path: string; commitSha: string }[]>,
  ): Promise<void> {
    const blobs = [...files.keys()].map((sha) => ({ sha, size: null }));
    for await (const { sha, text } of reader.readBlobs(blobs, this.maxFileBytes)) {
      for (const { path, commitSha } of text === null ? [] : (files.get(sha) ?? [])) {
        const { detections, exhausted } = detector.scan({
          path,
          content: text ?? '',
          sharedSteps: steps,
        });
        if (exhausted) {
          truncated.add(`${commitSha}:${path}`);
        }
        for (const detection of detections) {
          aggregator.add({ path, commitSha, detection });
        }
      }
      await nextTick();
    }
  }

  private configIssues(
    { ignore, disabledRuleIds }: ScanRules,
    tree: SourceTree,
    gitignore: string | null,
  ): ConfigFileIssue[] {
    const paths = tree.files
      .map(({ path }) => path)
      .filter((path) => path.length <= MAX_PATH_LENGTH);
    return [
      ...findCommittedSensitiveFiles(paths, ignore),
      ...(gitignore === null ? [] : checkGitignore(gitignore, paths, ignore)),
    ].filter(({ ruleId }) => !disabledRuleIds.has(ruleId));
  }

  private goneCheck(
    { detector, disabledRuleIds, customRuleIds }: ScanRules,
    tree: SourceTree,
    { scannedPaths, truncatedPaths, gitignore }: HeadResult,
  ): (occurrence: KnownOccurrence) => boolean {
    const treePaths = new Set(tree.files.map(({ path }) => path));
    const activeRules = new Set(detector.rules.map(({ id }) => id));
    return ({ kind, path, ruleId }) => {
      if (kind === 'gitignore') {
        return tree.complete && gitignore !== null && !disabledRuleIds.has(ruleId);
      }
      const isDeleted = tree.complete && !treePaths.has(path);
      const isSeen =
        scannedPaths.has(path) && !(truncatedPaths.has(path) && customRuleIds.has(ruleId));
      return isDeleted || (kind === 'secret' && isSeen && activeRules.has(ruleId));
    };
  }

  private fromCandidate(candidate: FindingCandidate, headSha: string): FoundFinding {
    const { fingerprint, ruleId, category, severity, score, maskedPreview } = candidate;
    return {
      kind: 'secret',
      fingerprint,
      ruleId,
      category,
      severity,
      score,
      maskedPreview,
      suggestions: [],
      occurrences: candidate.occurrences.map((occurrence) => ({
        source: occurrence.commitSha === undefined ? 'head' : 'history',
        commitSha: occurrence.commitSha ?? headSha,
        path: occurrence.path,
        startLine: occurrence.line,
        startColumn: occurrence.column,
        endLine: occurrence.endLine,
        endColumn: occurrence.endColumn,
        ruleId: occurrence.ruleId,
        score: occurrence.score,
        severity: occurrence.severity,
      })),
    };
  }

  private fromIssue(issue: ConfigFileIssue, headSha: string): FoundFinding {
    const { ruleId, severity, path } = issue;
    return {
      kind: issue.kind === 'sensitive-file-committed' ? 'committed_file' : 'gitignore',
      fingerprint: this.fingerprinter(`config:${ruleId}:${path}`),
      ruleId,
      category: null,
      severity,
      score: null,
      maskedPreview: null,
      suggestions: issue.suggestions,
      occurrences: [
        {
          source: 'head',
          commitSha: headSha,
          path,
          // A problem of the whole file.
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 1,
          ruleId,
          score: null,
          severity,
        },
      ],
    };
  }
}
