import type { SetBuiltinRule } from '@leakguard/shared';
import { IsBoolean } from 'class-validator';

export class SetBuiltinRuleDto implements SetBuiltinRule {
  @IsBoolean()
  enabled: boolean;
}
