import { Column, Entity, Index, ManyToOne, PrimaryColumn, type Relation } from 'typeorm';
import { User } from '../users/user.entity.js';
import { RepositoryEntity } from './repository.entity.js';

/**
 * What GitHub last reported about a user and a repository. Without a row the user sees
 * neither the repository nor its findings.
 */
@Entity()
export class RepositoryAccess {
  @PrimaryColumn({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @Index()
  @PrimaryColumn({ type: 'uuid' })
  repositoryId: string;

  @ManyToOne(() => RepositoryEntity, { onDelete: 'CASCADE' })
  repository: Relation<RepositoryEntity>;

  /** Admin of every repository makes the user an owner of the organization installation. */
  @Column({ type: 'boolean' })
  isAdmin: boolean;
}
