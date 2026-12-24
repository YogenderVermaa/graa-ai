import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { DayService } from './day.service';
import { ReverifyVideoDto, SubmitPracticeDto, SubmitQuizDto, ToggleDayCompletionDto } from './dto/day.dto';

@ApiTags('Day Learning')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('goals/:id/day/:day')
export class DayController {
  constructor(private readonly dayService: DayService) {}

  @Get('page-data')
  getPageData(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('day') day: string) {
    return this.dayService.getPageData(id, day, user.id);
  }

  @Get()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  getDay(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('day') day: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.dayService.getDayContent(id, day, user.id, refresh === '1');
  }

  @Patch()
  toggleCompletion(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('day') day: string,
    @Body() body: ToggleDayCompletionDto,
  ) {
    return this.dayService.toggleDayCompletion(id, day, user.id, body?.completed);
  }

  @Post('video')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  reverifyVideo(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('day') day: string,
    @Body() body: ReverifyVideoDto,
  ) {
    return this.dayService.reverifyVideo(id, day, user, body || {});
  }

  @Get('quiz')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  getQuiz(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('day') day: string) {
    return this.dayService.getQuiz(id, day, user.id);
  }

  @Post('quiz')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  submitQuiz(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('day') day: string,
    @Body() body: SubmitQuizDto,
  ) {
    return this.dayService.submitQuiz(id, day, user.id, body.answers);
  }

  @Get('practice')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  getPractice(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('day') day: string) {
    return this.dayService.getPractice(id, day, user.id);
  }

  @Post('practice')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  submitPractice(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('day') day: string,
    @Body() body: SubmitPracticeDto,
  ) {
    return this.dayService.submitPractice(id, day, user.id, body || {});
  }
}
