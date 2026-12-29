import { IsIn } from 'class-validator';

export class UpdateMilestoneStatusDto {
  @IsIn(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED'])
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED';
}
