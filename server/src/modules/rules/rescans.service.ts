import type { RuleSettings } from '@leakguard/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RepositoryAccessService } from '../repositories/repository-access.service.js';
import { ScanQueue } from '../scans/scan.queue.js';
import { ScanScheduler } from '../scans/scan-scheduler.service.js';
import { rulesHash } from './rules-hash.js';
import { RulesetService } from './ruleset.service.js';

interface OutdatedRepository {
  readonly id: string;
  readonly isScanning: boolean;
}

@Injectable()
export class RescansService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: RepositoryAccessService,
    private readonly rulesets: RulesetService,
    private readonly scheduler: ScanScheduler,
    private readonly queue: ScanQueue,
  ) {}

  async countOutdated(userId: string, installationId: string): Promise<RuleSettings['outdated']> {
    const repositories = await this.findOutdated(userId, installationId);
    const scanning = repositories.filter(({ isScanning }) => isScanning).length;
    return { total: repositories.length, scanning };
  }

  /** The caller has checked that the user is an owner. Returns the number of new scans. */
  async start(userId: string, installationId: string): Promise<number> {
    const repositories = await this.findOutdated(userId, installationId);
    const scans = await this.scheduler.scheduleRescans(
      repositories.map(({ id }) => id),
      userId,
    );
    await this.queue.add(scans);
    return scans.length;
  }

  /** Repositories the user sees whose last completed scan has used other rules than the present. */
  private async findOutdated(
    userId: string,
    installationId: string,
  ): Promise<OutdatedRepository[]> {
    const visible = await this.access.visibleIds(userId, installationId);
    const rows: (OutdatedRepository & { rulesHash: string | null })[] = await this.dataSource.query(
      `SELECT r.id, last.rules_hash AS "rulesHash", EXISTS (
         SELECT 1 FROM scan s WHERE s.repository_id = r.id AND s.status IN ('queued', 'running')
       ) AS "isScanning"
       FROM unnest($1::uuid[]) AS r(id)
       CROSS JOIN LATERAL (
         SELECT s.rules_hash FROM scan s WHERE s.repository_id = r.id AND s.status = 'completed'
         ORDER BY s.finished_at DESC LIMIT 1
       ) last`,
      [visible],
    );
    const rules = await this.rulesets.load(installationId);
    return rows.filter((row) => row.rulesHash !== rulesHash(rules.forRepository(row.id)));
  }
}
