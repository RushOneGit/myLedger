import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { AccountTypeEnum } from '../account.entity';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from '../../../common/validation/pagination';

const SORTED_ITEMS = ['createdAt', 'name'];
export const SORTED_LIST = SORTED_ITEMS.flatMap((item) => [`${item}:ASC`, `${item}:DESC`]);

export class QueryAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsEnum(AccountTypeEnum)
  @IsOptional()
  type?: AccountTypeEnum;

  @ApiPropertyOptional({ type: Boolean, default: false })
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  @IsOptional()
  archivedFlag?: boolean = false;

  @ApiPropertyOptional({ enum: SORTED_LIST, isArray: true })
  @Transform(({ value }: { value: unknown }): unknown[] => (Array.isArray(value) ? value : [value]))
  @IsIn(SORTED_LIST, { each: true })
  @IsOptional()
  sort?: string[];

  @ApiPropertyOptional({ type: Number, default: DEFAULT_PAGE })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = DEFAULT_PAGE;

  @ApiPropertyOptional({ type: Number, default: DEFAULT_LIMIT })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_LIMIT)
  limit: number = DEFAULT_LIMIT;
}
