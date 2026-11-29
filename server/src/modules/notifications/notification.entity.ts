import { NOTIFICATION_TYPES, type NotificationType } from '@leakguard/shared';
import { Check, Column, Entity, Index, ManyToOne, type Relation } from 'typeorm';
import { CreatedEntity } from '../../database/base.entity.js';
import { Finding } from '../findings/finding.entity.js';
import { Scan } from '../scans/scan.entity.js';
import { User } from '../users/user.entity.js';

/** In-app notification. The text is built on the client from the type and the target. */
@Entity()
@Index(['userId', 'createdAt'])
// Serves the unread counter, which is requested on every page.
@Index('idx_notification_unread', ['userId'], { where: `"read_at" IS NULL` })
@Check(
  'ck_notification_target',
  `CASE WHEN "type" IN ('new_finding', 'finding_reopened') ` +
    `THEN "finding_id" IS NOT NULL ELSE "scan_id" IS NOT NULL END`,
)
export class Notification extends CreatedEntity {
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @Column({ type: 'enum', enum: NOTIFICATION_TYPES, enumName: 'notification_type' })
  type: NotificationType;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  findingId: string | null;

  @ManyToOne(() => Finding, { onDelete: 'CASCADE' })
  finding: Relation<Finding> | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  scanId: string | null;

  @ManyToOne(() => Scan, { onDelete: 'CASCADE' })
  scan: Relation<Scan> | null;

  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null;
}
