import { Column, Entity, Index } from 'typeorm';
import { CreatedEntity } from '../../database/base.entity.js';

export const WEBHOOK_STATUSES = ['received', 'processed', 'skipped', 'failed'] as const;

export type WebhookStatus = (typeof WEBHOOK_STATUSES)[number];

/**
 * Received GitHub webhook, kept for idempotency. The payload is not stored: commit
 * messages may contain secrets. Ids are plain numbers, because a delivery may refer
 * to an installation or a repository that is not (or no longer) in the database.
 */
@Entity()
@Index(['createdAt']) // Old deliveries are removed by date.
export class WebhookDelivery extends CreatedEntity {
  /** `X-GitHub-Delivery`. */
  @Column({ type: 'uuid', unique: true })
  deliveryId: string;

  @Column({ type: 'varchar', length: 64 })
  event: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  action: string | null;

  @Column({ type: 'bigint', nullable: true })
  installationGithubId: string | null;

  @Column({ type: 'bigint', nullable: true })
  repositoryGithubId: string | null;

  @Column({
    type: 'enum',
    enum: WEBHOOK_STATUSES,
    enumName: 'webhook_status',
    default: 'received',
  })
  status: WebhookStatus;
}
