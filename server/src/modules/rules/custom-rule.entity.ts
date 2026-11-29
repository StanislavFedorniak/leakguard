import { CREDENTIAL_CLASSES, type CredentialClass } from '@leakguard/shared';
import { Check, Column, Entity, ManyToOne, type Relation, Unique } from 'typeorm';
import { MutableEntity } from '../../database/base.entity.js';
import { Installation } from '../installations/installation.entity.js';

/** User-defined rule. The pattern is validated by `compileCustomRule` before it is saved. */
@Entity()
@Unique(['installationId', 'name'])
@Check('ck_custom_rule_confidence', `"confidence" BETWEEN 0 AND 1`)
@Check('ck_custom_rule_pattern', `"pattern" ~ '[^[:space:]]'`)
export class CustomRule extends MutableEntity {
  @Column({ type: 'uuid' })
  installationId: string;

  @ManyToOne(() => Installation, { onDelete: 'CASCADE' })
  installation: Relation<Installation>;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  /** Same limit as `MAX_CUSTOM_PATTERN_LENGTH` in the detector. */
  @Column({ type: 'varchar', length: 512 })
  pattern: string;

  @Column({ type: 'boolean', default: false })
  caseInsensitive: boolean;

  @Column({ type: 'double precision', default: 0.6 })
  confidence: number;

  @Column({ type: 'text', array: true, default: () => `'{}'` })
  keywords: string[];

  @Column({
    type: 'enum',
    enum: CREDENTIAL_CLASSES,
    enumName: 'credential_class',
    default: 'limited',
  })
  credentialClass: CredentialClass;

  @Column({ type: 'boolean', default: true })
  enabled: boolean;
}
