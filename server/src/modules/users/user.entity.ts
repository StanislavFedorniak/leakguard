import { Column, Entity } from 'typeorm';
import { MutableEntity } from '../../database/base.entity.js';

/** GitHub user who signed in. Neither email nor OAuth tokens are stored. */
@Entity('app_user') // "user" is a reserved word in PostgreSQL.
export class User extends MutableEntity {
  /** GitHub ids are 64-bit, so they are strings in JavaScript. */
  @Column({ type: 'bigint', unique: true })
  githubId: string;

  @Column({ type: 'varchar', length: 100 })
  login: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  avatarUrl: string | null;
}
