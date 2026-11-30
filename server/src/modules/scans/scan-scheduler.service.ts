import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

/** A failed scan is not repeated at every sign-in. */
const RETRY_AFTER = '12 hours';
/** Enough for the worker to take a scan that was queued normally. */
const STUCK_AFTER = '1 minute';
const STUCK_LIMIT = 1000;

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
