import { IsArray, IsOptional, IsString } from 'class-validator';

export class CreateGoalDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  targetDate?: string | null;

  @IsOptional()
  durationDays?: number | string | null;

  @IsOptional()
  @IsString()
  skillLevel?: string | null;

  @IsOptional()
  @IsString()
  language?: string | null;

  @IsOptional()
  @IsArray()
  milestones?: any[];

  @IsOptional()
  @IsArray()
  resources?: any[];

  @IsOptional()
  @IsArray()
  days?: any[];

  @IsOptional()
  @IsString()
  advice?: string;

  @IsOptional()
  @IsString()
  curriculumFileName?: string;
}
