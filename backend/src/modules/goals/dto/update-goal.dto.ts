import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Explicit allow-list for user-editable Goal fields.
 * Intentionally excludes status, userId, planJson, and relations to prevent
 * mass assignment / bypassing the single-unfinished-roadmap lock.
 */
export class UpdateGoalDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @IsString()
  targetDate?: string | null;
}
