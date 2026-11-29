import { MEMBER_ROLES, type MemberRole } from '@leakguard/shared';
import { Column, Entity, Index, ManyToOne, type Relation, Unique } from 'typeorm';
import { MutableEntity } from '../../database/base.entity.js';
import { User } from '../users/user.entity.js';
import { Installation } from './installation.entity.js';

@Entity()
@Unique(['installationId', 'userId'])
export class InstallationMember extends MutableEntity {
  @Column({ type: 'uuid' })
  installationId: string;

  @ManyToOne(() => Installation, { onDelete: 'CASCADE' })
  installation: Relation<Installation>;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @Column({ type: 'enum', enum: MEMBER_ROLES, enumName: 'member_role' })
  role: MemberRole;
}
