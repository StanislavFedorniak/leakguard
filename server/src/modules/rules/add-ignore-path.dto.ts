import type { AddIgnorePath } from '@leakguard/shared';
import { IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import { NO_CONTROL_CHARACTERS } from './no-control-characters.js';

export class AddIgnorePathDto implements AddIgnorePath {
  /** Checked by `validateIgnorePattern`. */
  @IsString()
  @Matches(NO_CONTROL_CHARACTERS)
  pattern: string;

  @IsOptional()
  @IsUUID()
  repositoryId?: string;
}
