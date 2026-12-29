import { Body, Controller, Get, Headers, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SkipOtpCheck } from '../../common/decorators/skip-otp-check.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { AuthService } from './auth.service';
import { AuthView } from './auth.view';
import { GoogleExchangeDto, LoginDto, RegisterDto, SendOtpDto, VerifyOtpDto } from './dto/auth.dto';

@ApiTags('Auth')
@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Post('auth/register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async register(@Body() dto: RegisterDto) {
    const user = await this.authService.register(dto);
    return AuthView.registered(user);
  }

  @Post('auth/otp/send')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 15 * 60_000 } })
  async sendOtp(@Body() dto: SendOtpDto, @Headers('authorization') authHeader?: string) {
    const result = await this.authService.sendOtp(dto, authHeader);
    return AuthView.otpSent(result.email, result.expiresAt, result.attemptsRemaining);
  }

  @Post('auth/login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Body() dto: LoginDto) {
    const { accessToken, user } = await this.authService.login(dto);
    return AuthView.authTokenResponse(accessToken, user);
  }

  @Post('auth/otp/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard)
  @SkipOtpCheck()
  @ApiBearerAuth()
  async verifyOtp(@CurrentUser() user: AuthUser, @Body() dto: VerifyOtpDto) {
    const result = await this.authService.verifyOtpAndUpgradeToken(user, dto.otp);
    return AuthView.otpVerified(result.accessToken, result.user, result.proof);
  }

  @Post('auth/google')
  @HttpCode(200)
  async googleExchange(
    @Body() dto: GoogleExchangeDto,
    @Headers('x-internal-auth-secret') internalSecret?: string,
  ) {
    const { accessToken, user } = await this.authService.exchangeGoogleUser(dto, internalSecret);
    return AuthView.authTokenResponse(accessToken, user);
  }

  @Get('auth/me')
  @UseGuards(JwtAuthGuard)
  @SkipOtpCheck()
  @ApiBearerAuth()
  me(@CurrentUser() user: AuthUser) {
    return AuthView.user(user);
  }
}
