import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Scan } from './scan.entity.js';

/** A failed scan is not repeated at every sign-in. */
const RETRY_AFTER = '12 hours';
/** Enough for the worker to take a scan that was queued normally. */
const STUCK_AFTER = '1 minute';
const STUCK_LIMIT = 1000;
/** Manual scans of a repository spend the request limit of the whole installation. */
const MANUAL_COOLDOWN_SECONDS = 300;

export type ManualScanResult =
  | { readonly outcome: 'scheduled'; readonly scan: Scan }
  | { readonly outcome: 'active' }
  | { readonly outcome: 'too_soon'; readonly retryAfterSeconds: number };

@Injectable()
export class ScanScheduler {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Creates the first scan of every repository that has none. Runs in the transaction that stores
   * the repositories, so a repository cannot be left without a scan. Returns the new scans.
   */
  async scheduleInitial(manager: EntityManager, installationId: string): Promise<string[]> {
    const rows: { id: string }[] = await manager.query(
      `INSERT INTO scan (repository_id, type)
       SELECT r.id, 'initial' FROM repository r
       WHERE r.installation_id = $1 AND r.removed_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM scan s
         WHERE s.repository_id = r.id AND s.type <> 'incremental'
           AND (s.status <> 'failed' OR s.finished_at > now() - $2::interval)
       )
       ON CONFLICT (repository_id) WHERE type <> 'incremental' AND status IN ('queued', 'running')
       DO NOTHING
       RETURNING id`,
      [installationId, RETRY_AFTER],
    );
    return rows.map(({ id }) => id);
  }

  /** The unique index of active scans decides between simultaneous requests. */
  async scheduleManual(repositoryId: string, userId: string): Promise<ManualScanResult> {
    const { manager } = this.dataSource;
    const [created]: { id: string }[] = await manager.query(
      `INSERT INTO scan (repository_id, type, requested_by_id)
       SELECT $1::uuid, 'manual', $2::uuid
       WHERE NOT EXISTS (
         SELECT 1 FROM scan
         WHERE repository_id = $1 AND type = 'manual'
           AND created_at > now() - make_interval(secs => $3)
       )
       ON CONFLICT (repository_id) WHERE type <> 'incremental' AND status IN ('queued', 'running')
       DO NOTHING
       RETURNING id`,
      [repositoryId, userId, MANUAL_COOLDOWN_SECONDS],
    );
    if (created) {
      return { outcome: 'scheduled', scan: await manager.findOneByOrFail(Scan, created) };
    }
    const [state]: { isActive: boolean | null; retryAfterSeconds: number | null }[] =
      await manager.query(
        `SELECT bool_or(status IN ('queued', 'running')) AS "isActive",
           CEIL(EXTRACT(EPOCH FROM max(created_at) FILTER (WHERE type = 'manual')
             + make_interval(secs => $2) - now()))::int AS "retryAfterSeconds"
         FROM scan WHERE repository_id = $1 AND type <> 'incremental'`,
        [repositoryId, MANUAL_COOLDOWN_SECONDS],
      );
    const wait = state?.retryAfterSeconds ?? 0;
    // Nothing to wait for: the other scan finished between the two statements.
    return state?.isActive || wait <= 0
      ? { outcome: 'active' }
      : { outcome: 'too_soon', retryAfterSeconds: wait };
  }

  /** Scans that should be in the queue by now. Some may be there already. */
  async findUnfinished(): Promise<string[]> {
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM scan
       WHERE type <> 'incremental' AND status IN ('queued', 'running')
         AND created_at < now() - $1::interval
       ORDER BY created_at LIMIT $2`,
      [STUCK_AFTER, STUCK_LIMIT],
    );
    return rows.map(({ id }) => id);
  }
}
