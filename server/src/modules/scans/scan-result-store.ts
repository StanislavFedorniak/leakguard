import type { FindingKind, FindingStatus, NotificationType } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { FoundFinding, FoundOccurrence, ScanOutcome } from './scan-outcome.js';
import type { ScanTarget } from './scan-lifecycle.service.js';

/** More new findings of a push are reported by one notification. */
const MAX_SINGLE_NOTIFICATIONS = 10;
/** Rows of one statement. */
const CHUNK = 1000;

/**
 * - `finished`: somebody else has finished the scan;
 * - `inaccessible`: the repository or the installation was removed while the scan was running.
 */
export class ScanNotSavedError extends Error {
  constructor(readonly reason: 'finished' | 'inaccessible') {
    super(`Scan not saved: ${reason}`);
    this.name = 'ScanNotSavedError';
  }
}

function chunks<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    result.push(items.slice(i, i + CHUNK));
  }
  return result;
}

/** PostgreSQL accepts neither NUL nor halves of surrogate pairs, which masking may produce. */
function storable(text: string): string {
  return Buffer.from(text.replaceAll('\0', ''), 'utf8').toString('utf8');
}

/**
 * Stores the result of a scan. All or nothing: a crash leaves no trace, and a repeated scan
 * of the same state changes no finding.
 */
@Injectable()
export class ScanResultStore {
  constructor(private readonly dataSource: DataSource) {}

  async save(target: ScanTarget, outcome: ScanOutcome): Promise<void> {
    const { scanId, repositoryId } = target;
    await this.dataSource.transaction(async (manager) => {
      await this.lock(manager, target);
      const onBranchBefore = await this.findingsOnBranch(manager, repositoryId);

      const ids = await this.saveFindings(manager, repositoryId, outcome.findings);
      await this.saveOccurrences(manager, scanId, outcome.findings, ids);
      await this.removeGone(manager, target, outcome);
      await this.updateStrongest(manager, repositoryId, outcome.categories);
      const reopened = await this.reopen(manager, repositoryId, onBranchBefore);
      await this.resolveFixed(manager, repositoryId, onBranchBefore);

      for (const commits of chunks(outcome.commits)) {
        await manager.query(
          `INSERT INTO scanned_commit (repository_id, scan_id, sha, committed_at)
           SELECT $1, $2, * FROM unnest($3::text[], $4::timestamptz[])
           ON CONFLICT (repository_id, sha) DO UPDATE SET scan_id = EXCLUDED.scan_id`,
          [
            repositoryId,
            scanId,
            commits.map(({ sha }) => sha),
            commits.map(({ committedAt }) => committedAt),
          ],
        );
      }
      const newFindings = [...ids.values()].filter(({ isNew }) => isNew).map(({ id }) => id);
      await manager.query(
        `UPDATE scan SET status = 'completed', finished_at = now(), head_sha = $2,
           files_total = $3, files_scanned = $4, files_skipped = $3::int - $4::int,
           commits_scanned = $5, new_findings = $6, rules_hash = $7, files_truncated = $8,
           updated_at = now()
         WHERE id = $1`,
        [
          scanId,
          outcome.headSha,
          outcome.filesTotal,
          outcome.filesScanned,
          outcome.commits.length,
          newFindings.length,
          outcome.rulesHash,
          outcome.filesTruncated,
        ],
      );
      await this.notify(manager, target, newFindings, reopened);
    });
  }

  /**
   * One scan of a repository is saved at a time. An advisory lock instead of the repository row:
   * notifications refer to users, whose rows a sign-in locks before those of repositories.
   */
  private async lock(manager: EntityManager, { scanId, repositoryId }: ScanTarget): Promise<void> {
    await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [repositoryId]);
    const [scan]: { status: string; isAccessible: boolean }[] = await manager.query(
      `SELECT s.status,
         (r.removed_at IS NULL AND i.deleted_at IS NULL AND i.suspended_at IS NULL) AS "isAccessible"
       FROM scan s
       JOIN repository r ON r.id = s.repository_id
       JOIN installation i ON i.id = r.installation_id
       WHERE s.id = $1
       FOR UPDATE OF s`,
      [scanId],
    );
    if (scan?.status !== 'running') {
      throw new ScanNotSavedError('finished');
    }
    if (!scan.isAccessible) {
      throw new ScanNotSavedError('inaccessible');
    }
  }

  private async findingsOnBranch(manager: EntityManager, repositoryId: string): Promise<string[]> {
    const rows: { id: string }[] = await manager.query(
      `SELECT DISTINCT f.id FROM finding f
       JOIN finding_occurrence o ON o.finding_id = f.id AND o.source = 'head'
       WHERE f.repository_id = $1`,
      [repositoryId],
    );
    return rows.map(({ id }) => id);
  }

  /** Our ids by fingerprint. The status of a known finding is left alone. */
  private async saveFindings(
    manager: EntityManager,
    repositoryId: string,
    findings: readonly FoundFinding[],
  ): Promise<Map<string, { id: string; isNew: boolean }>> {
    const ids = new Map<string, { id: string; isNew: boolean }>();
    for (const part of chunks(findings)) {
      const rows: { id: string; fingerprint: string; isNew: boolean }[] = await manager.query(
        `INSERT INTO finding AS f (repository_id, kind, fingerprint, rule_id, category, severity,
           score, masked_preview, suggestions, first_seen_at, last_seen_at)
         SELECT $1, t.kind, t.fingerprint, t."ruleId", t.category, t.severity, t.score,
           t."maskedPreview", t.suggestions, now(), now()
         FROM jsonb_to_recordset($2::jsonb) AS t(kind finding_kind, fingerprint text,
           "ruleId" text, category text, severity severity, score double precision,
           "maskedPreview" text, suggestions text[])
         ON CONFLICT (repository_id, fingerprint) DO UPDATE SET
           category = EXCLUDED.category, masked_preview = EXCLUDED.masked_preview,
           suggestions = EXCLUDED.suggestions, updated_at = now(),
           last_seen_at = GREATEST(f.last_seen_at, EXCLUDED.last_seen_at)
         WHERE f.kind = EXCLUDED.kind
         RETURNING f.id, f.fingerprint, (f.xmax = 0) AS "isNew"`,
        [
          repositoryId,
          JSON.stringify(
            part.map((finding) => ({
              ...finding,
              maskedPreview:
                finding.maskedPreview === null ? null : storable(finding.maskedPreview),
              // Stored by `saveOccurrences`.
              occurrences: undefined,
            })),
          ),
        ],
      );
      for (const { id, fingerprint, isNew } of rows) {
        ids.set(fingerprint, { id, isNew });
      }
    }
    return ids;
  }

  private async saveOccurrences(
    manager: EntityManager,
    scanId: string,
    findings: readonly FoundFinding[],
    ids: ReadonlyMap<string, { id: string }>,
  ): Promise<void> {
    const rows = findings.flatMap(({ fingerprint, occurrences }) => {
      const findingId = ids.get(fingerprint)?.id;
      return findingId ? occurrences.map((occurrence) => ({ ...occurrence, findingId })) : [];
    });
    const ofSource = (source: FoundOccurrence['source']) =>
      chunks(rows.filter((row) => row.source === source));

    const insert = `INSERT INTO finding_occurrence (scan_id, finding_id, source, commit_sha, path,
        start_line, start_column, end_line, end_column, rule_id, score, severity)
      SELECT $1, t."findingId", t.source, t."commitSha", t.path, t."startLine", t."startColumn",
        t."endLine", t."endColumn", t."ruleId", t.score, t.severity
      FROM jsonb_to_recordset($2::jsonb) AS t("findingId" uuid, source occurrence_source,
        "commitSha" text, path text, "startLine" int, "startColumn" int, "endLine" int,
        "endColumn" int, "ruleId" text, score double precision, severity severity)`;
    const update = `DO UPDATE SET scan_id = EXCLUDED.scan_id, commit_sha = EXCLUDED.commit_sha,
        end_line = EXCLUDED.end_line, end_column = EXCLUDED.end_column,
        rule_id = EXCLUDED.rule_id, score = EXCLUDED.score, severity = EXCLUDED.severity`;

    for (const part of ofSource('head')) {
      await manager.query(
        `${insert} ON CONFLICT (finding_id, path, start_line, start_column)
         WHERE source = 'head' ${update}`,
        [scanId, JSON.stringify(part)],
      );
    }
    for (const part of ofSource('history')) {
      await manager.query(
        `${insert} ON CONFLICT (finding_id, commit_sha, path, start_line, start_column)
         WHERE source = 'history' ${update}`,
        [scanId, JSON.stringify(part)],
      );
    }
  }

  private async removeGone(
    manager: EntityManager,
    { scanId, repositoryId }: ScanTarget,
    outcome: ScanOutcome,
  ): Promise<void> {
    const unseen: { id: string; kind: FindingKind; path: string; ruleId: string }[] =
      await manager.query(
        `SELECT o.id, f.kind, o.path, o.rule_id AS "ruleId"
         FROM finding f JOIN finding_occurrence o ON o.finding_id = f.id
         WHERE f.repository_id = $1 AND o.source = 'head' AND o.scan_id IS DISTINCT FROM $2`,
        [repositoryId, scanId],
      );
    const gone = unseen.filter(outcome.isGone).map(({ id }) => id);
    await manager.query(`DELETE FROM finding_occurrence WHERE id = ANY($1::uuid[])`, [gone]);
  }

  /** The strongest occurrence decides. A finding without occurrences keeps its last values. */
  private async updateStrongest(
    manager: EntityManager,
    repositoryId: string,
    categories: Readonly<Record<string, string>>,
  ): Promise<void> {
    await manager.query(
      `UPDATE finding f
       SET severity = o.severity, score = o.score, rule_id = o.rule_id,
         category = COALESCE(o.category, f.category), updated_at = now()
       FROM (
         SELECT DISTINCT ON (o.finding_id) o.finding_id, o.severity, o.score, o.rule_id,
           $2::jsonb ->> o.rule_id AS category
         FROM finding_occurrence o JOIN finding f ON f.id = o.finding_id
         WHERE f.repository_id = $1
         ORDER BY o.finding_id, o.severity DESC, o.score DESC NULLS LAST, o.id
       ) o
       WHERE f.id = o.finding_id
         AND (f.severity, f.score, f.rule_id) IS DISTINCT FROM (o.severity, o.score, o.rule_id)`,
      [repositoryId, JSON.stringify(categories)],
    );
  }

  /** A resolved finding that had left the branch and is there again. */
  private reopen(
    manager: EntityManager,
    repositoryId: string,
    onBranchBefore: readonly string[],
  ): Promise<string[]> {
    return this.changeStatus(
      manager,
      `SELECT f.id FROM finding f
       WHERE f.repository_id = $1 AND f.status = 'resolved' AND f.id <> ALL($2::uuid[])
         AND EXISTS (SELECT 1 FROM finding_occurrence o WHERE o.finding_id = f.id AND o.source = 'head')`,
      [repositoryId, onBranchBefore],
      'resolved',
      'open',
    );
  }

  /** A completed `.gitignore` leaves nothing exposed, unlike a secret removed from the branch. */
  private resolveFixed(
    manager: EntityManager,
    repositoryId: string,
    onBranchBefore: readonly string[],
  ): Promise<string[]> {
    return this.changeStatus(
      manager,
      `SELECT f.id FROM finding f
       WHERE f.repository_id = $1 AND f.kind = 'gitignore' AND f.status = 'open'
         AND f.id = ANY($2::uuid[])
         AND NOT EXISTS (SELECT 1 FROM finding_occurrence o WHERE o.finding_id = f.id)`,
      [repositoryId, onBranchBefore],
      'open',
      'resolved',
    );
  }

  /** `select` returns the ids of the findings. The system has no user, so nobody is the author. */
  private async changeStatus(
    manager: EntityManager,
    select: string,
    parameters: unknown[],
    from: FindingStatus,
    to: FindingStatus,
  ): Promise<string[]> {
    const rows: { id: string }[] = await manager.query(`${select} FOR UPDATE OF f`, parameters);
    const ids = rows.map(({ id }) => id);
    await manager.query(
      `UPDATE finding SET status = $2, updated_at = now() WHERE id = ANY($1::uuid[])`,
      [ids, to],
    );
    await manager.query(
      `INSERT INTO finding_status_change (finding_id, from_status, to_status)
       SELECT id, $2::finding_status, $3::finding_status FROM unnest($1::uuid[]) AS t(id)`,
      [ids, from, to],
    );
    return ids;
  }

  /** A push is reported by finding; a full scan at once, because it may find hundreds. */
  private async notify(
    manager: EntityManager,
    { scanId, repositoryId, type }: ScanTarget,
    newFindings: readonly string[],
    reopened: readonly string[],
  ): Promise<void> {
    const isSingle = type === 'incremental' && newFindings.length <= MAX_SINGLE_NOTIFICATIONS;
    if (newFindings.length > 0 && !isSingle) {
      await manager.query(
        `INSERT INTO notification (user_id, type, scan_id)
         SELECT user_id, 'scan_completed', $2 FROM repository_access WHERE repository_id = $1`,
        [repositoryId, scanId],
      );
    }
    await this.notifyOfFindings(manager, repositoryId, 'finding_reopened', reopened);
    if (isSingle) {
      await this.notifyOfFindings(manager, repositoryId, 'new_finding', newFindings);
    }
  }

  private async notifyOfFindings(
    manager: EntityManager,
    repositoryId: string,
    type: NotificationType,
    findingIds: readonly string[],
  ): Promise<void> {
    await manager.query(
      `INSERT INTO notification (user_id, type, finding_id)
       SELECT a.user_id, $2::notification_type, t.id
       FROM repository_access a CROSS JOIN unnest($3::uuid[]) AS t(id)
       WHERE a.repository_id = $1`,
      [repositoryId, type, findingIds],
    );
  }
}
