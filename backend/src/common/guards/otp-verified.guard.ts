import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SKIP_OTP_CHECK_KEY } from '../decorators/skip-otp-check.decorator';
import type { AuthUser } from '../types/auth-user.type';

@Injectable()
export class OtpVerifiedGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_OTP_CHECK_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthUser | undefined;
    if (!user) return false;
    if (!user.otpVerified) {
      throw new ForbiddenException({
        error: 'Email OTP verification required before accessing this resource.',
        code: 'OTP_REQUIRED',
      });
    }
    return true;
  }
}
