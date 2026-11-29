import { REPOSITORY_SEARCH_MAX_LENGTH } from '@leakguard/shared';
import { IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/page-query.dto.js';

export class ListRepositoriesDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  installationId?: string;

  /** Part of the full name, case-insensitive. */
  @IsOptional()
  @IsString()
  @MaxLength(REPOSITORY_SEARCH_MAX_LENGTH)
  // PostgreSQL refuses a NUL character with an error.
  @Matches(/^[^\0]*$/, { message: 'search must not contain NUL characters' })
  search?: string;
}
