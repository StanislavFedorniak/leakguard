import type { ScanErrorCode, ScanType } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { isUniqueViolation } from '../../database/unique-violation.js';

/** What the worker needs to know about the repository of a scan. */
export interface ScanTarget {
  readonly scanId: string;
  readonly type: ScanType;
  /** Head of the last completed scan, whose result is in the database. */
  readonly baseSha: string | null;
  /** Hash of the rules that scan has used. */
  readonly baseRulesHash: string | null;
  readonly repositoryId: string;
  readonly installationId: string;
  readonly repositoryGithubId: string;
  readonly installationGithubId: string;
}

type StartedScan = ScanTarget & { readonly isAccessible: boolean };
type ClaimedScan = Omit<StartedScan, 'baseSha' | 'baseRulesHash'>;

/** Another scan of the repository is running. */
export class ScanBusyError extends Error {
  constructor() {
    super('Another scan of the repository is running');
    this.name = 'ScanBusyError';
  }
}

/** Status changes of a scan: `queued` → `running` → `completed` | `failed`. */
@Injectable()
export class ScanLifecycle {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Returns null when the scan is finished or does not exist. A scan that is already running is
   * started again: its worker may have died. Throws `ScanBusyError` while another scan of the
   * repository is running.
   */
  async start(scanId: string): Promise<StartedScan | null> {
    const started = await this.claim(scanId);
    if (!started) {
      return null;
    }
    // Only now, when no other scan of the repository can be completed any more: the statement
    // above may have waited for one and would still not see its result.
    const [base]: { headSha: string | null; rulesHash: string | null }[] =
      await this.dataSource.query(
        `SELECT head_sha AS "headSha", rules_hash AS "rulesHash"
       FROM scan WHERE repository_id = $1 AND status = 'completed'
       ORDER BY finished_at DESC LIMIT 1`,
        [started.repositoryId],
      );
    return {
      ...started,
      baseSha: base?.headSha ?? null,
      baseRulesHash: base?.rulesHash ?? null,
    };
  }

  private async claim(scanId: string): Promise<ClaimedScan | null> {
    try {
      const [rows]: [ClaimedScan[], number] = await this.dataSource.query(
        `UPDATE scan s
         SET status = 'running', started_at = COALESCE(s.started_at, now()), updated_at = now()
         FROM repository r JOIN installation i ON i.id = r.installation_id
         WHERE s.id = $1 AND r.id = s.repository_id AND s.status IN ('queued', 'running')
         RETURNING s.id AS "scanId", s.type, r.id AS "repositoryId", i.id AS "installationId",
           r.github_id AS "repositoryGithubId", i.github_id AS "installationGithubId",
           (r.removed_at IS NULL AND i.deleted_at IS NULL AND i.suspended_at IS NULL)
             AS "isAccessible"`,
        [scanId],
      );
      return rows[0] ?? null;
    } catch (error) {
      throw isUniqueViolation(error, 'uq_scan_running') ? new ScanBusyError() : error;
    }
  }

  /** The scan waits for the rate limit. */
  async requeue(scanId: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE scan SET status = 'queued', updated_at = now() WHERE id = $1 AND status = 'running'`,
      [scanId],
    );
  }

  /** Does nothing to a finished scan. */
  async fail(scanId: string, code: ScanErrorCode): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const [rows]: [{ id: string }[], number] = await manager.query(
        `UPDATE scan SET status = 'failed', finished_at = now(), error_code = $2, updated_at = now()
         WHERE id = $1 AND status IN ('queued', 'running')
         RETURNING id`,
        [scanId, code],
      );
      if (rows.length > 0) {
        await manager.query(
          `INSERT INTO notification (user_id, type, scan_id)
           SELECT a.user_id, 'scan_failed', s.id
           FROM scan s JOIN repository_access a ON a.repository_id = s.repository_id
           WHERE s.id = $1`,
          [scanId],
        );
      }
    });
  }
}
