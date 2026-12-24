import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateRoadmapRequestDto {
  @IsString()
  @MinLength(5, { message: 'Please explain why you want to start another roadmap (at least 5 characters).' })
  @MaxLength(1000)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  requestedTitle?: string;
}
