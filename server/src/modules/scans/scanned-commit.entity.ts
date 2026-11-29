import { Column, Entity, Index, ManyToOne, type Relation, Unique } from 'typeorm';
import { CreatedEntity } from '../../database/base.entity.js';
import { RepositoryEntity } from '../repositories/repository.entity.js';
import { Scan } from './scan.entity.js';

/** Commit whose diff was already scanned. Makes repeated pushes and job retries cheap. */
@Entity()
@Unique(['repositoryId', 'sha'])
export class ScannedCommit extends CreatedEntity {
  @Column({ type: 'uuid' })
  repositoryId: string;

  @ManyToOne(() => RepositoryEntity, { onDelete: 'CASCADE' })
  repository: Relation<RepositoryEntity>;

  @Index()
  @Column({ type: 'uuid' })
  scanId: string;

  @ManyToOne(() => Scan, { onDelete: 'CASCADE' })
  scan: Relation<Scan>;

  @Column({ type: 'varchar', length: 64 })
  sha: string;

  @Column({ type: 'timestamptz' })
  committedAt: Date;
}
