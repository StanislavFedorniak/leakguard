import { Column, Entity, Index, ManyToOne, type Relation } from 'typeorm';
import { MutableEntity } from '../../database/base.entity.js';
import { Installation } from '../installations/installation.entity.js';

/** Repository the user granted the GitHub App access to. */
@Entity('repository') // The class name avoids a clash with the Repository class of TypeORM.
export class RepositoryEntity extends MutableEntity {
  @Column({ type: 'bigint', unique: true })
  githubId: string;

  @Index()
  @Column({ type: 'uuid' })
  installationId: string;

  @ManyToOne(() => Installation, { onDelete: 'CASCADE' })
  installation: Relation<Installation>;

  @Column({ type: 'varchar', length: 255 })
  fullName: string;

  @Column({ type: 'varchar', length: 255 })
  defaultBranch: string;

  @Column({ type: 'boolean' })
  isPrivate: boolean;

  /**
   * Set when the installation no longer covers the repository. Scans stop and nobody sees it,
   * because access can no longer be checked. Findings are kept and return with the access.
   */
  @Column({ type: 'timestamptz', nullable: true })
  removedAt: Date | null;
}
