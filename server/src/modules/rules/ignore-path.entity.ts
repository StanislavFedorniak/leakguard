import { Column, Entity, Index, ManyToOne, type Relation } from 'typeorm';
import { CreatedEntity } from '../../database/base.entity.js';
import { Installation } from '../installations/installation.entity.js';
import { RepositoryEntity } from '../repositories/repository.entity.js';

/** Path pattern in `.gitignore` syntax that scans skip. */
@Entity()
// NULL values are distinct in a unique index, so each scope needs its own one.
@Index('uq_ignore_path_installation', ['installationId', 'pattern'], {
  unique: true,
  where: `"repository_id" IS NULL`,
})
@Index('uq_ignore_path_repository', ['repositoryId', 'pattern'], {
  unique: true,
  where: `"repository_id" IS NOT NULL`,
})
export class IgnorePath extends CreatedEntity {
  @Index()
  @Column({ type: 'uuid' })
  installationId: string;

  @ManyToOne(() => Installation, { onDelete: 'CASCADE' })
  installation: Relation<Installation>;

  /** Null: applies to all repositories of the installation. */
  @Column({ type: 'uuid', nullable: true })
  repositoryId: string | null;

  @ManyToOne(() => RepositoryEntity, { onDelete: 'CASCADE' })
  repository: Relation<RepositoryEntity> | null;

  /** Same limit as `MAX_IGNORE_PATTERN_LENGTH` in the detector. */
  @Column({ type: 'varchar', length: 256 })
  pattern: string;
}
