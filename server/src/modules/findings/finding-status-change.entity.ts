import { FINDING_STATUSES, type FindingStatus } from '@leakguard/shared';
import { Check, Column, Entity, Index, ManyToOne, type Relation } from 'typeorm';
import { CreatedEntity } from '../../database/base.entity.js';
import { User } from '../users/user.entity.js';
import { Finding } from './finding.entity.js';

/** Audit trail of the finding life cycle. */
@Entity()
@Index(['findingId', 'createdAt'])
// The same rule as `canTransition` in @leakguard/shared: exactly one side is `open`.
@Check('ck_finding_status_change_transition', `("from_status" = 'open') <> ("to_status" = 'open')`)
export class FindingStatusChange extends CreatedEntity {
  @Column({ type: 'uuid' })
  findingId: string;

  @ManyToOne(() => Finding, { onDelete: 'CASCADE' })
  finding: Relation<Finding>;

  @Column({ type: 'enum', enum: FINDING_STATUSES, enumName: 'finding_status' })
  fromStatus: FindingStatus;

  @Column({ type: 'enum', enum: FINDING_STATUSES, enumName: 'finding_status' })
  toStatus: FindingStatus;

  /** Null when the system changed the status (a resolved secret reappeared). */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  changedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  changedBy: Relation<User> | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  comment: string | null;
}
