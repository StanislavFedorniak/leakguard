import { Column, Entity, ManyToOne, PrimaryColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { Installation } from '../installations/installation.entity.js';

/**
 * Deviation from the default state of a built-in rule. The rules themselves live in
 * `packages/detector`, so a rule without a row here simply keeps its default.
 */
@Entity()
export class RuleOverride {
  @PrimaryColumn({ type: 'uuid' })
  installationId: string;

  @ManyToOne(() => Installation, { onDelete: 'CASCADE' })
  installation: Relation<Installation>;

  @PrimaryColumn({ type: 'varchar', length: 64 })
  ruleId: string;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
