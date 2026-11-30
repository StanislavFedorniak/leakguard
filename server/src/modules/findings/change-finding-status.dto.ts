import {
  FINDING_COMMENT_MAX_LENGTH,
  FINDING_STATUSES,
  type ChangeFindingStatus,
  type FindingStatus,
} from '@leakguard/shared';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class ChangeFindingStatusDto implements ChangeFindingStatus {
  @IsIn(FINDING_STATUSES)
  from: FindingStatus;

  @IsIn(FINDING_STATUSES)
  to: FindingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(FINDING_COMMENT_MAX_LENGTH)
  // PostgreSQL refuses a NUL character with an error.
  @Matches(/^[^\0]*$/, { message: 'comment must not contain NUL characters' })
  comment?: string;
}
