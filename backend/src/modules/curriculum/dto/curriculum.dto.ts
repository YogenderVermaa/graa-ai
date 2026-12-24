import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ParseCurriculumDto {
  @IsOptional()
  @IsString()
  @MaxLength(200000)
  text?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  fileName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  skillLevel?: string;

  @IsOptional()
  durationDays?: string | number;

  @IsOptional()
  extractOnly?: boolean | string;
}
