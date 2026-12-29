import { BadRequestException, Body, Controller, Get, NotFoundException, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { RoadmapAccessService } from '../../shared/roadmap-access.service';
import { ReviewRoadmapRequestDto } from './dto/admin.dto';

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard, RolesGuard)
@Roles('ADMIN')
@Controller('digital/icfai/admin/roadmap-requests')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly roadmapAccess: RoadmapAccessService,
  ) {}

  @Get()
  async list() {
    await this.prisma.ensureDatabaseSchema();
    const rawRequests = await this.prisma.roadmapRequest.findMany({
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            language: true,
            primaryLanguage: true,
            goals: {
              select: {
                id: true,
                title: true,
                status: true,
                tasks: { select: { completed: true } },
                milestones: { select: { status: true } },
              },
              orderBy: { createdAt: 'desc' },
            },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    const requests = rawRequests.map((req) => ({
      id: req.id,
      userId: req.userId,
      requestedTitle: req.requestedTitle,
      reason: req.reason,
      status: req.status,
      adminNote: req.adminNote,
      reviewedBy: req.reviewedBy,
      reviewedAt: req.reviewedAt,
      usedGoalId: req.usedGoalId,
      createdAt: req.createdAt,
      user: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        language: req.user.language,
        primaryLanguage: req.user.primaryLanguage,
        totalGoals: req.user.goals.length,
        unfinishedGoals: req.user.goals
          .filter((g) => !this.roadmapAccess.isGoalFinished(g))
          .map((g) => ({
            id: g.id,
            title: g.title,
            status: g.status,
            progressPct: this.roadmapAccess.getGoalProgressPct(g),
          })),
      },
    }));

    return { requests };
  }

  @Patch()
  async review(@CurrentUser() user: AuthUser, @Body() body: ReviewRoadmapRequestDto) {
    await this.prisma.ensureDatabaseSchema();
    const requestId = body.requestId;
    const action = body.action;
    const adminNote = typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 500) : null;

    const existing = await this.prisma.roadmapRequest.findUnique({ where: { id: requestId } });
    if (!existing) throw new NotFoundException('Request not found');
    if (existing.status !== 'PENDING') {
      throw new BadRequestException(`Request is already ${existing.status.toLowerCase()}`);
    }

    const request = await this.prisma.roadmapRequest.update({
      where: { id: requestId },
      data: {
        status: action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        adminNote: adminNote || null,
        reviewedBy: user.email || user.id,
        reviewedAt: new Date(),
      },
    });
    return { request };
  }
}
