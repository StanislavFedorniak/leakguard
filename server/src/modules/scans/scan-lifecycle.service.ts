import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** A code, not a message: messages may quote file contents. */
export type ScanErrorCode = 'repository_unavailable' | 'github_error' | 'internal_error';

/** What the worker needs to know about the repository of a scan. */
export interface ScanTarget {
  readonly scanId: string;
  readonly repositoryId: string;
  readonly installationId: string;
  readonly repositoryGithubId: string;
  readonly installationGithubId: string;
}

/** Status changes of a scan: `queued` → `running` → `completed` | `failed`. */
@Injectable()
export class ScanLifecycle {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Returns null when the scan is finished or does not exist. A scan that is already running is
   * started again: its worker may have died.
   */
  async start(scanId: string): Promise<(ScanTarget & { isAccessible: boolean }) | null> {
    const [rows]: [(ScanTarget & { isAccessible: boolean })[], number] =
      await this.dataSource.query(
        `UPDATE scan s
         SET status = 'running', started_at = COALESCE(s.started_at, now()), updated_at = now()
         FROM repository r JOIN installation i ON i.id = r.installation_id
         WHERE s.id = $1 AND r.id = s.repository_id AND s.status IN ('queued', 'running')
         RETURNING s.id AS "scanId", r.id AS "repositoryId", i.id AS "installationId",
           r.github_id AS "repositoryGithubId", i.github_id AS "installationGithubId",
           (r.removed_at IS NULL AND i.deleted_at IS NULL AND i.suspended_at IS NULL)
             AS "isAccessible"`,
        [scanId],
      );
    return rows[0] ?? null;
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
