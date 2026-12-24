import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class ReviewRoadmapRequestDto {
  @IsString()
  requestId: string;

  @IsIn(['APPROVE', 'REJECT'])
  action: 'APPROVE' | 'REJECT';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNote?: string;
}
