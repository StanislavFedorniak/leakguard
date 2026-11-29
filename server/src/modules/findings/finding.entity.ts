import {
  FINDING_KINDS,
  FINDING_STATUSES,
  SEVERITIES,
  type FindingKind,
  type FindingStatus,
  type Severity,
} from '@leakguard/shared';
import { Check, Column, Entity, Index, ManyToOne, type Relation, Unique } from 'typeorm';
import { MutableEntity } from '../../database/base.entity.js';
import { RepositoryEntity } from '../repositories/repository.entity.js';

/**
 * One problem in a repository, possibly seen in many places (`FindingOccurrence`).
 * The raw secret is never stored: only its keyed hash and a masked preview.
 */
@Entity()
@Unique(['repositoryId', 'fingerprint'])
@Index(['repositoryId', 'status', 'severity'])
// A hash has exactly this shape, so a raw secret cannot get into the column by mistake.
@Check('ck_finding_fingerprint', `"fingerprint" ~ '^[0-9a-f]{64}$'`)
@Check(
  'ck_finding_secret_fields',
  `("kind" = 'secret') = ("masked_preview" IS NOT NULL) AND ` +
    `("kind" = 'secret') = ("score" IS NOT NULL) AND ` +
    `("kind" = 'secret') = ("category" IS NOT NULL)`,
)
@Check('ck_finding_suggestions', `"kind" = 'gitignore' OR cardinality("suggestions") = 0`)
@Check('ck_finding_score', `"score" BETWEEN 0 AND 1`)
@Check('ck_finding_seen', `"last_seen_at" >= "first_seen_at"`)
export class Finding extends MutableEntity {
  @Column({ type: 'uuid' })
  repositoryId: string;

  @ManyToOne(() => RepositoryEntity, { onDelete: 'CASCADE' })
  repository: Relation<RepositoryEntity>;

  @Column({ type: 'enum', enum: FINDING_KINDS, enumName: 'finding_kind' })
  kind: FindingKind;

  /**
   * Hex HMAC-SHA256: of the normalized secret, or of `config:<ruleId>:<path>`
   * for configuration problems.
   */
  @Column({ type: 'varchar', length: 64 })
  fingerprint: string;

  /** Built-in rule id, or the id of a custom rule. No FK: findings outlive rules. */
  @Column({ type: 'varchar', length: 64 })
  ruleId: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  category: string | null;

  /** Maximum over the occurrences. Stored, so that lists and statistics need no aggregation. */
  @Column({ type: 'enum', enum: SEVERITIES, enumName: 'severity' })
  severity: Severity;

  @Column({ type: 'enum', enum: FINDING_STATUSES, enumName: 'finding_status', default: 'open' })
  status: FindingStatus;

  @Column({ type: 'double precision', nullable: true })
  score: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  maskedPreview: string | null;

  /** Lines to add to `.gitignore`. */
  @Column({ type: 'text', array: true, default: () => `'{}'` })
  suggestions: string[];

  @Column({ type: 'timestamptz' })
  firstSeenAt: Date;

  @Column({ type: 'timestamptz' })
  lastSeenAt: Date;
}
