import { SCAN_STATUSES, SCAN_TYPES, type ScanStatus, type ScanType } from '@leakguard/shared';
import { Check, Column, Entity, Index, ManyToOne, type Relation } from 'typeorm';
import { MutableEntity } from '../../database/base.entity.js';
import { RepositoryEntity } from '../repositories/repository.entity.js';
import { User } from '../users/user.entity.js';

@Entity()
@Index(['repositoryId', 'createdAt'])
// Serves the sweep that queues lost scans again.
@Index('idx_scan_unfinished', ['createdAt'], { where: `"status" IN ('queued', 'running')` })
// A slow scan must not overwrite the result of one that has read a newer state.
@Index('uq_scan_running', ['repositoryId'], { unique: true, where: `"status" = 'running'` })
// Two full scans of one repository would race for the same findings; pushes may queue up.
@Index('uq_scan_active_full', ['repositoryId'], {
  unique: true,
  where: `"type" <> 'incremental' AND "status" IN ('queued', 'running')`,
})
@Check('ck_scan_finished', `("status" IN ('completed', 'failed')) = ("finished_at" IS NOT NULL)`)
@Check('ck_scan_started', `"status" NOT IN ('running', 'completed') OR "started_at" IS NOT NULL`)
@Check('ck_scan_duration', `"finished_at" >= "started_at"`)
@Check('ck_scan_error', `"error_code" IS NULL OR "status" = 'failed'`)
@Check(
  'ck_scan_counters',
  `LEAST("files_total", "files_scanned", "files_skipped", "commits_scanned", "new_findings") >= 0`,
)
@Check('ck_scan_truncated', `"files_truncated" >= 0`)
@Check('ck_scan_rules_hash', `"rules_hash" ~ '^[0-9a-f]{64}$'`)
export class Scan extends MutableEntity {
  @Column({ type: 'uuid' })
  repositoryId: string;

  @ManyToOne(() => RepositoryEntity, { onDelete: 'CASCADE' })
  repository: Relation<RepositoryEntity>;

  @Column({ type: 'enum', enum: SCAN_TYPES, enumName: 'scan_type' })
  type: ScanType;

  @Column({ type: 'enum', enum: SCAN_STATUSES, enumName: 'scan_status', default: 'queued' })
  status: ScanStatus;

  /** Head commit of the scanned branch; unknown until the scan starts. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  headSha: string | null;

  /** What the rules of a completed scan were; results of other rules are not comparable. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  rulesHash: string | null;

  /** User who requested a manual scan; null for automatic scans. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  requestedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  requestedBy: Relation<User> | null;

  @Column({ type: 'integer', default: 0 })
  filesTotal: number;

  @Column({ type: 'integer', default: 0 })
  filesScanned: number;

  @Column({ type: 'integer', default: 0 })
  filesSkipped: number;

  /** Files and diffs the custom rules did not finish within the step budget. */
  @Column({ type: 'integer', default: 0 })
  filesTruncated: number;

  @Column({ type: 'integer', default: 0 })
  commitsScanned: number;

  @Column({ type: 'integer', default: 0 })
  newFindings: number;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  /** A code, not a message: error texts may quote file contents or connection strings. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  errorCode: string | null;
}
