import { ACCOUNT_TYPES, type AccountType } from '@leakguard/shared';
import { Column, Entity } from 'typeorm';
import { MutableEntity } from '../../database/base.entity.js';

/** Installation of the GitHub App on a user or an organization. Acts as a team. */
@Entity()
export class Installation extends MutableEntity {
  @Column({ type: 'bigint', unique: true })
  githubId: string;

  @Column({ type: 'varchar', length: 100 })
  accountLogin: string;

  @Column({ type: 'enum', enum: ACCOUNT_TYPES, enumName: 'account_type' })
  accountType: AccountType;

  @Column({ type: 'timestamptz', nullable: true })
  suspendedAt: Date | null;

  /** When the worker last received the complete list of repositories. */
  @Column({ type: 'timestamptz', nullable: true })
  repositoriesSyncedAt: Date | null;

  /**
   * Set when the app was uninstalled. Nobody sees the data any more, and it is erased after the
   * retention period. Until then it returns with the repositories if the app is installed again.
   */
  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
