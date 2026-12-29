import { BadRequestException, Body, ConflictException, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { RoadmapAccessService } from '../../shared/roadmap-access.service';
import { CreateRoadmapRequestDto } from './dto/roadmap-request.dto';

@ApiTags('Roadmap Requests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('roadmap-requests')
export class RoadmapRequestsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly roadmapAccess: RoadmapAccessService,
  ) {}

  @Get()
  async getAccess(@CurrentUser() user: AuthUser) {
    await this.prisma.ensureDatabaseSchema();
    return this.roadmapAccess.getUserRoadmapAccess(user.id);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async create(@CurrentUser() user: AuthUser, @Body() body: CreateRoadmapRequestDto) {
    await this.prisma.ensureDatabaseSchema();
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const requestedTitle = typeof body.requestedTitle === 'string' ? body.requestedTitle.trim().slice(0, 200) : null;

    if (!reason || reason.length < 5) {
      throw new BadRequestException('Please explain why you want to start another roadmap (at least 5 characters).');
    }

    const access = await this.roadmapAccess.getUserRoadmapAccess(user.id);
    if (!access.hasUnfinishedGoal) {
      throw new BadRequestException('Your current roadmaps are finished — you can create a new roadmap directly.');
    }
    if (access.approvedRequest) {
      throw new BadRequestException('You already have an approved request! You can create your next roadmap now.');
    }
    if (access.pendingRequest) {
      throw new ConflictException({
        error: 'You already have a pending request waiting for admin review.',
        request: access.pendingRequest,
      });
    }

    const request = await this.prisma.roadmapRequest.create({
      data: {
        userId: user.id,
        requestedTitle: requestedTitle || null,
        reason: reason.slice(0, 1000),
      },
    });
    return { request };
  }
}
