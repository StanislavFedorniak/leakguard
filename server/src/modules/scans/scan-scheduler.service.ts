import type { ScanType } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { GitHubRepository } from '../github/github-types.js';
import { Scan } from './scan.entity.js';

/** A failed scan is not repeated at every sign-in. */
const RETRY_AFTER = '12 hours';
/** Enough for the worker to take a scan that was queued normally. */
const STUCK_AFTER = '1 minute';
const STUCK_LIMIT = 1000;
/** Manual scans of a repository spend the request limit of the whole installation. */
const MANUAL_COOLDOWN_SECONDS = 300;

/** A push right before a scan may be missing in what that scan has read. */
const MISSED_PUSH_MARGIN = '1 minute';

/** What the queue needs to know. */
export interface ScanRef {
  readonly id: string;
  readonly type: ScanType;
}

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
  async scheduleInitial(manager: EntityManager, installationId: string): Promise<ScanRef[]> {
    return manager.query(
      `INSERT INTO scan (repository_id, type)
       SELECT r.id, 'initial' FROM repository r
       WHERE r.installation_id = $1 AND r.removed_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM scan s
         WHERE s.repository_id = r.id AND s.type <> 'incremental'
           AND (s.status <> 'failed' OR s.finished_at > now() - $2::interval)
       )
       ON CONFLICT (repository_id) WHERE type <> 'incremental' AND status IN ('queued', 'running')
       DO NOTHING
       RETURNING id, type`,
      [installationId, RETRY_AFTER],
    );
  }

  /**
   * After a push. A scan that is still queued will read the state after the push, so pushes that
   * come together share it. One that is running may have read the state before.
   */
  async scheduleIncremental(repositoryGithubId: string): Promise<ScanRef[]> {
    return this.dataSource.manager.query(
      `INSERT INTO scan (repository_id, type)
       SELECT r.id, 'incremental'
       FROM repository r JOIN installation i ON i.id = r.installation_id
       WHERE r.github_id = $1
         AND r.removed_at IS NULL AND i.deleted_at IS NULL AND i.suspended_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM scan s WHERE s.repository_id = r.id AND s.status = 'queued'
         )
       RETURNING id, type`,
      [repositoryGithubId],
    );
  }

  /**
   * GitHub does not repeat webhooks, so a push may go unnoticed. A repository that was pushed to
   * after its last scan is scanned; a push to another branch costs one scan without changes.
   */
  async scheduleMissed(
    manager: EntityManager,
    installationId: string,
    repositories: readonly Pick<GitHubRepository, 'githubId' | 'pushedAt'>[],
  ): Promise<ScanRef[]> {
    return manager.query(
      `INSERT INTO scan (repository_id, type)
       SELECT r.id, 'incremental'
       FROM unnest($2::bigint[], $3::timestamptz[]) AS p(github_id, pushed_at)
       JOIN repository r ON r.github_id = p.github_id AND r.installation_id = $1
       CROSS JOIN LATERAL (
         SELECT s.started_at FROM scan s WHERE s.repository_id = r.id AND s.status = 'completed'
         ORDER BY s.finished_at DESC LIMIT 1
       ) last
       WHERE p.pushed_at > last.started_at - $4::interval AND NOT EXISTS (
         SELECT 1 FROM scan s WHERE s.repository_id = r.id AND (
           s.status IN ('queued', 'running')
           OR (s.status = 'failed' AND s.finished_at > now() - $5::interval)
         )
       )
       RETURNING id, type`,
      [
        installationId,
        repositories.map(({ githubId }) => githubId),
        repositories.map(({ pushedAt }) => pushedAt),
        MISSED_PUSH_MARGIN,
        RETRY_AFTER,
      ],
    );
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

  /**
   * Full scans of several repositories. Left out: those with a queued scan, which will use the
   * present rules anyway, with an active full scan or with a recent manual one.
   */
  async scheduleRescans(repositoryIds: readonly string[], userId: string): Promise<ScanRef[]> {
    return this.dataSource.manager.query(
      `INSERT INTO scan (repository_id, type, requested_by_id)
       SELECT r.id, 'manual', $2::uuid
       FROM repository r
       WHERE r.id = ANY($1::uuid[]) AND r.removed_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM scan s WHERE s.repository_id = r.id AND (
           s.status = 'queued'
           OR (s.type = 'manual' AND s.created_at > now() - make_interval(secs => $3))
         )
       )
       ORDER BY r.id
       ON CONFLICT (repository_id) WHERE type <> 'incremental' AND status IN ('queued', 'running')
       DO NOTHING
       RETURNING id, type`,
      [repositoryIds, userId, MANUAL_COOLDOWN_SECONDS],
    );
  }

  /** Scans that should be in the queue by now. Some may be there already. */
  async findUnfinished(): Promise<ScanRef[]> {
    return this.dataSource.query(
      `SELECT id, type FROM scan
       WHERE status IN ('queued', 'running')
         AND created_at < now() - $1::interval
       ORDER BY created_at LIMIT $2`,
      [STUCK_AFTER, STUCK_LIMIT],
    );
  }
}
