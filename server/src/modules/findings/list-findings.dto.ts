import {
  FINDING_KINDS,
  FINDING_SORTS,
  FINDING_STATUSES,
  SEVERITIES,
  type FindingKind,
  type FindingSort,
  type FindingStatus,
  type Severity,
} from '@leakguard/shared';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';
import { PageQueryDto } from '../../common/page-query.dto.js';

/** A parameter that is given once arrives as a string. */
function toArray({ value }: { value: unknown }): unknown {
  return value === undefined || Array.isArray(value) ? value : [value];
}

/** Anything else is left as it is and refused by the validator. */
function toBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') {
    return true;
  }
  return value === 'false' ? false : value;
}

export class ListFindingsDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  repositoryId?: string;

  @IsOptional()
  @Transform(toArray)
  @IsIn(FINDING_STATUSES, { each: true })
  @ArrayMaxSize(FINDING_STATUSES.length)
  status?: FindingStatus[];

  @IsOptional()
  @Transform(toArray)
  @IsIn(SEVERITIES, { each: true })
  @ArrayMaxSize(SEVERITIES.length)
  severity?: Severity[];

  @IsOptional()
  @IsIn(FINDING_KINDS)
  kind?: FindingKind;

  /** `false`: only in the history. */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  onBranch?: boolean;

  @IsIn(FINDING_SORTS)
  sort: FindingSort = 'risk';
}
