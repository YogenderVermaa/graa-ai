import { IsOptional, IsString } from 'class-validator';

export class GenerateRoadmapDto {
  @IsString()
  prompt: string;

  @IsOptional()
  roadmap?: any;

  @IsOptional()
  durationDays?: number | null;

  @IsOptional()
  @IsString()
  skillLevel?: string | null;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsString()
  language?: string;
}
