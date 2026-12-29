import { Body, Controller, Delete, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { SaveAiKeyDto } from './dto/ai-key.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ProfileService } from './profile.service';
import { ProfileView } from './profile.view';

@ApiTags('Profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('profile')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  async getProfile(@CurrentUser() user: AuthUser) {
    const { user: profile, completedDays } = await this.profileService.getProfile(user.id);
    return ProfileView.detail(profile, completedDays);
  }

  @Patch()
  async updateProfile(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.profileService.updateProfile(user.id, dto);
  }

  @Get('ai-key')
  async getAiKeyStatus(@CurrentUser() user: AuthUser) {
    const meta = await this.profileService.getAiKeyStatus(user.id);
    return ProfileView.aiKeyStatus(meta);
  }

  @Post('ai-key')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async saveAiKey(@CurrentUser() user: AuthUser, @Body() dto: SaveAiKeyDto) {
    const saved = await this.profileService.saveAiKey(user.id, dto);
    return ProfileView.aiKeyStatus(saved);
  }

  @Delete('ai-key')
  async removeAiKey(@CurrentUser() user: AuthUser) {
    const cleared = await this.profileService.removeAiKey(user.id);
    return ProfileView.aiKeyStatus(cleared);
  }

  @Post('ai-key/skip')
  @HttpCode(200)
  async skipAiKey(@CurrentUser() user: AuthUser) {
    const skipped = await this.profileService.skipAiKey(user.id);
    return ProfileView.aiKeyStatus(skipped);
  }
}
