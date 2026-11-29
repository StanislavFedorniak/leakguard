import {
  OCCURRENCE_SOURCES,
  SEVERITIES,
  type OccurrenceSource,
  type Severity,
} from '@leakguard/shared';
import { Check, Column, Entity, Index, ManyToOne, type Relation } from 'typeorm';
import { CreatedEntity } from '../../database/base.entity.js';
import { Scan } from '../scans/scan.entity.js';
import { Finding } from './finding.entity.js';

/**
 * Place where a finding was seen. `head` rows describe the current state of the branch and
 * are updated by every full scan; `history` rows belong to a commit.
 * A finding without `head` rows is gone from the branch but still exposed in the history.
 */
@Entity()
@Index('uq_finding_occurrence_head', ['findingId', 'path', 'startLine', 'startColumn'], {
  unique: true,
  where: `"source" = 'head'`,
})
@Index(
  'uq_finding_occurrence_history',
  ['findingId', 'commitSha', 'path', 'startLine', 'startColumn'],
  { unique: true, where: `"source" = 'history'` },
)
@Check('ck_finding_occurrence_start', `"start_line" >= 1 AND "start_column" >= 1`)
@Check(
  'ck_finding_occurrence_range',
  `("end_line", "end_column") >= ("start_line", "start_column")`,
)
@Check('ck_finding_occurrence_score', `"score" BETWEEN 0 AND 1`)
export class FindingOccurrence extends CreatedEntity {
  // The partial unique indexes cannot serve the foreign key, hence a separate index.
  @Index()
  @Column({ type: 'uuid' })
  findingId: string;

  @ManyToOne(() => Finding, { onDelete: 'CASCADE' })
  finding: Relation<Finding>;

  /** Scan that saw the occurrence last. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  scanId: string | null;

  @ManyToOne(() => Scan, { onDelete: 'SET NULL' })
  scan: Relation<Scan> | null;

  @Column({ type: 'enum', enum: OCCURRENCE_SOURCES, enumName: 'occurrence_source' })
  source: OccurrenceSource;

  /** The commit itself for `history`, the scanned head for `head`. */
  @Column({ type: 'varchar', length: 64 })
  commitSha: string;

  /** Bounded, because the column is a part of B-tree keys (at most about 2700 bytes). */
  @Column({ type: 'varchar', length: 1024 })
  path: string;

  /** 1-based. Problems of a whole file are located at 1:1. */
  @Column({ type: 'integer' })
  startLine: number;

  @Column({ type: 'integer' })
  startColumn: number;

  @Column({ type: 'integer' })
  endLine: number;

  /** Exclusive. */
  @Column({ type: 'integer' })
  endColumn: number;

  /** Rule that matched here; may differ from the rule of the finding. */
  @Column({ type: 'varchar', length: 64 })
  ruleId: string;

  @Column({ type: 'double precision', nullable: true })
  score: number | null;

  @Column({ type: 'enum', enum: SEVERITIES, enumName: 'severity' })
  severity: Severity;
}
