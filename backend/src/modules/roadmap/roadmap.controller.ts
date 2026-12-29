import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { GenerateRoadmapDto } from './dto/generate-roadmap.dto';
import { RoadmapService } from './roadmap.service';

@ApiTags('Roadmap')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('roadmap')
export class RoadmapController {
  constructor(private readonly roadmapService: RoadmapService) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async generate(@CurrentUser() user: AuthUser, @Body() dto: GenerateRoadmapDto) {
    return this.roadmapService.generate(user, dto);
  }
}
