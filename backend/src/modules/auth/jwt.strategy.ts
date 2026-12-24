import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { resolveUserRole } from '../../common/constants/admin.util';
import type { AuthUser, JwtPayload } from '../../common/types/auth-user.type';
import { AuthModel } from './auth.model';

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET must be set to a strong secret of at least 32 characters in production.');
    }
    return secret;
  }
  return secret || 'graa-ai-dev-jwt-secret-change-in-production';
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly authModel: AuthModel) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    if (!payload?.sub) {
      throw new UnauthorizedException('Invalid token payload');
    }
    const dbUser = await this.authModel.findUserById(payload.sub);
    if (!dbUser) {
      throw new UnauthorizedException('User account no longer exists');
    }
    return {
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      role: resolveUserRole(dbUser.role, dbUser.email),
      language: dbUser.language || 'en',
      primaryLanguage: dbUser.primaryLanguage ?? null,
      otpVerified: Boolean(payload.otpVerified),
    };
  }
}
