import { Body, Controller, NotFoundException, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { AiService } from '../../shared/ai.service';
import { RoadmapAccessService } from '../../shared/roadmap-access.service';
import { UpdateMilestoneStatusDto } from './dto/milestone.dto';

@ApiTags('Milestones')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('milestones')
export class MilestonesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly roadmapAccess: RoadmapAccessService,
  ) {}

  @Patch(':id')
  async updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: UpdateMilestoneStatusDto,
  ) {
    await this.prisma.ensureDatabaseSchema();
    const existing = await this.prisma.milestone.findFirst({
      where: { id, goal: { userId: user.id } },
      select: { id: true, goalId: true },
    });
    if (!existing) throw new NotFoundException('Not found');

    const milestone = await this.prisma.milestone.update({
      where: { id },
      data: { status: body.status },
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        dueDate: true,
        order: true,
        goal: {
          select: {
            title: true,
            milestones: { select: { title: true, status: true }, orderBy: { order: 'asc' } },
          },
        },
      },
    });

    await this.roadmapAccess.syncGoalCompletionStatus(existing.goalId);

    let feedback: string | null = null;
    if (body.status === 'COMPLETED') {
      const completed = milestone.goal.milestones.filter((m) => m.status === 'COMPLETED').length;
      const total = milestone.goal.milestones.length;
      const nextPending = milestone.goal.milestones.find((m) => m.status === 'PENDING');
      feedback = await this.ai.getAdaptiveFeedback(milestone.goal.title, completed, total, nextPending?.title);
    }

    return {
      milestone: {
        id: milestone.id,
        title: milestone.title,
        description: milestone.description,
        status: milestone.status,
        dueDate: milestone.dueDate,
        order: milestone.order,
      },
      feedback,
    };
  }
}
