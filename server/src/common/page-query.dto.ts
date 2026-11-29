import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

/** Query of every paginated list. */
export class PageQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  // Keeps the offset within the range of integers PostgreSQL accepts.
  @Max(1_000_000)
  page: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}
