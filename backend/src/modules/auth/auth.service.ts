import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { resolveUserRole } from '../../common/constants/admin.util';
import { getLanguage } from '../../common/constants/languages';
import { AppLogger } from '../../common/logger/app-logger.service';
import type { AuthUser, JwtPayload } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { MailerService } from '../../shared/mailer.service';
import { AuthModel } from './auth.model';
import { GoogleExchangeDto, LoginDto, RegisterDto, SendOtpDto } from './dto/auth.dto';
import { getJwtSecret } from './jwt.strategy';

const MAX_OTP_ATTEMPTS = 3;
const OTP_LOCK_DURATION_MS = 60 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const PROOF_TTL_MS = 2 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly authModel: AuthModel,
    private readonly jwtService: JwtService,
    private readonly mailer: MailerService,
    private readonly prisma: PrismaService,
    private readonly logger: AppLogger,
  ) {}

  private hashValue(userId: string, value: string): string {
    return crypto.createHmac('sha256', getJwtSecret()).update(`${userId}:${value}`).digest('hex');
  }

  private safeEqualHex(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }

  private signToken(user: AuthUser): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      language: user.language,
      primaryLanguage: user.primaryLanguage,
      otpVerified: user.otpVerified,
    };
    return this.jwtService.sign(payload);
  }

  private toAuthUser(
    dbUser: {
      id: string;
      email: string;
      name: string;
      role: string;
      language: string;
      primaryLanguage: string | null;
    },
    otpVerified: boolean,
  ): AuthUser {
    return {
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      role: resolveUserRole(dbUser.role, dbUser.email),
      language: dbUser.language || 'en',
      primaryLanguage: dbUser.primaryLanguage ?? null,
      otpVerified,
    };
  }

  async getOtpLockStatus(userId: string) {
    await this.prisma.ensureDatabaseSchema();
    const row = await this.authModel.getLoginOtpRow(userId);
    if (!row) return { locked: false, lockedUntil: null, remainingMinutes: 0, attempts: 0 };

    if (row.lockedUntil) {
      const lockedUntil = new Date(row.lockedUntil);
      if (lockedUntil.getTime() > Date.now()) {
        const remainingMinutes = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 60000));
        return { locked: true, lockedUntil, remainingMinutes, attempts: row.attempts };
      }
      await this.authModel.resetOtpLock(userId);
      return { locked: false, lockedUntil: null, remainingMinutes: 0, attempts: 0 };
    }

    return { locked: false, lockedUntil: null, remainingMinutes: 0, attempts: row.attempts || 0 };
  }

  private throwLocked(lockedUntil: Date, remainingMinutes: number, message?: string): never {
    throw new HttpException(
      {
        error:
          message ||
          `Account is locked for 1 hour after 3 failed OTP attempts. Please try again in ${remainingMinutes} minute(s).`,
        locked: true,
        lockedUntil: lockedUntil.toISOString(),
        remainingMinutes,
      },
      423,
    );
  }

  async register(dto: RegisterDto) {
    await this.prisma.ensureDatabaseSchema();
    const email = dto.email.toLowerCase().trim();
    const name = dto.name.trim();
    const language = dto.language?.trim() ? getLanguage(dto.language.trim()).code : 'en';
    const primaryLanguage = dto.primaryLanguage?.trim()
      ? getLanguage(dto.primaryLanguage.trim()).code
      : language !== 'en'
      ? language
      : null;

    const existing = await this.authModel.findUserByEmail(email);
    if (existing) {
      throw new ConflictException('An account with this email address already exists.');
    }

    const hashed = await bcrypt.hash(dto.password, 12);
    const user = await this.authModel.createUser({
      name,
      email,
      password: hashed,
      learningStyle: dto.learningStyle || null,
      language,
      primaryLanguage,
    });

    this.logger.info('AUTH', 'New user registered successfully', { userId: user.id, email: user.email });
    return user;
  }

  async issueLoginOtp(userId: string, email: string, name?: string | null) {
    await this.prisma.ensureDatabaseSchema();
    const lock = await this.getOtpLockStatus(userId);
    if (lock.locked && lock.lockedUntil) {
      this.throwLocked(lock.lockedUntil, lock.remainingMinutes);
    }

    const existing = await this.authModel.getLoginOtpRow(userId);
    if (existing?.expiresAt) {
      const issuedAtMs = new Date(existing.expiresAt).getTime() - OTP_TTL_MS;
      const elapsedMs = Date.now() - issuedAtMs;
      if (elapsedMs >= 0 && elapsedMs < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.max(1, Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000));
        throw new HttpException(
          { error: `Please wait ${waitSec}s before requesting another OTP code.`, retryAfterSeconds: waitSec },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = this.hashValue(userId, otp);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    await this.mailer.sendLoginOtpEmail({ to: email, name, otp, expiresMinutes: 10 });

    if (existing) {
      await this.authModel.updateOtpHash(userId, otpHash, expiresAt);
    } else {
      await this.authModel.insertOtpRow(crypto.randomUUID(), userId, otpHash, expiresAt);
    }

    const attemptsRemaining = Math.max(1, MAX_OTP_ATTEMPTS - lock.attempts);
    this.logger.info('OTP', 'Issued login OTP email', { userId, email, attemptsRemaining });
    return { email, expiresAt, attemptsRemaining };
  }

  async sendOtp(dto: SendOtpDto, authHeader?: string) {
    await this.prisma.ensureDatabaseSchema();
    const email = dto.email?.toLowerCase().trim();
    const password = dto.password;

    if (email && password) {
      const user = await this.authModel.findUserByEmail(email);
      if (!user || !user.password) {
        throw new UnauthorizedException('Invalid email or password');
      }
      const valid = await bcrypt.compare(password, user.password);
      if (!valid) {
        throw new UnauthorizedException('Invalid email or password');
      }
      return this.issueLoginOtp(user.id, user.email, user.name);
    }

    // Allow authenticated Google OAuth user awaiting OTP verification to resend code
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      try {
        const payload = this.jwtService.verify<JwtPayload>(token, { secret: getJwtSecret() });
        const dbUser = await this.authModel.findUserById(payload.sub);
        if (dbUser) {
          return this.issueLoginOtp(dbUser.id, dbUser.email, dbUser.name);
        }
      } catch {
        throw new UnauthorizedException('Invalid or expired session token');
      }
    }

    throw new BadRequestException('Email and password are required');
  }

  async verifyLoginOtp(userId: string, rawOtp: string, issueProof = false) {
    await this.prisma.ensureDatabaseSchema();
    const lock = await this.getOtpLockStatus(userId);
    if (lock.locked && lock.lockedUntil) {
      this.throwLocked(lock.lockedUntil, lock.remainingMinutes);
    }

    const cleanOtp = rawOtp.replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      throw new BadRequestException('Please enter the 6-digit verification code sent to your email.');
    }

    const row = await this.authModel.getLoginOtpRow(userId);
    if (!row || !row.otpHash || !row.expiresAt) {
      throw new BadRequestException('No active verification code found. Please request a new OTP.');
    }
    if (new Date(row.expiresAt).getTime() <= Date.now()) {
      throw new BadRequestException('Verification code expired. Please request a new OTP.');
    }

    const expectedHash = this.hashValue(userId, cleanOtp);
    if (!this.safeEqualHex(expectedHash, row.otpHash)) {
      const nextAttempts = (row.attempts || 0) + 1;
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + OTP_LOCK_DURATION_MS);
        await this.authModel.lockOtp(userId, nextAttempts, lockedUntil);
        this.logger.warn('OTP', 'User locked for 1 hour after 3 failed OTP attempts', { userId });
        this.throwLocked(lockedUntil, 60, 'Maximum 3 OTP attempts exceeded. Your account is locked for 1 hour.');
      }

      await this.authModel.incrementOtpAttempts(userId, nextAttempts);
      const remaining = MAX_OTP_ATTEMPTS - nextAttempts;
      throw new BadRequestException({
        error: `Invalid OTP code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before a 1-hour lock.`,
        attemptsRemaining: remaining,
      });
    }

    const proof = issueProof ? crypto.randomBytes(24).toString('hex') : null;
    const proofHash = proof ? this.hashValue(userId, proof) : null;
    const proofExpiresAt = proof ? new Date(Date.now() + PROOF_TTL_MS) : null;
    await this.authModel.clearOtpAfterSuccess(userId, proofHash, proofExpiresAt);

    this.logger.info('OTP', 'Login OTP verified successfully', { userId });
    return { verified: true as const, proof };
  }

  async login(dto: LoginDto) {
    await this.prisma.ensureDatabaseSchema();
    const email = dto.email.toLowerCase().trim();
    const user = await this.authModel.findUserByEmail(email);
    if (!user || !user.password) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const valid = await bcrypt.compare(dto.password, user.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    await this.verifyLoginOtp(user.id, dto.otp, false);

    const authUser = this.toAuthUser(user, true);
    const accessToken = this.signToken(authUser);
    this.logger.info('AUTH', 'User signed in via credentials + email OTP', { userId: user.id, email: user.email });
    return { accessToken, user: authUser };
  }

  async verifyOtpAndUpgradeToken(currentUser: AuthUser, rawOtp: string) {
    const result = await this.verifyLoginOtp(currentUser.id, rawOtp, true);
    const upgradedUser: AuthUser = { ...currentUser, otpVerified: true };
    const accessToken = this.signToken(upgradedUser);
    return { accessToken, user: upgradedUser, proof: result.proof };
  }

  async exchangeGoogleUser(dto: GoogleExchangeDto, internalSecret?: string) {
    const dedicatedSecret = process.env.INTERNAL_AUTH_SECRET?.trim();
    const expected = dedicatedSecret || (process.env.NODE_ENV !== 'production' ? process.env.NEXTAUTH_SECRET?.trim() : '');
    if (process.env.NODE_ENV === 'production' && (!dedicatedSecret || dedicatedSecret.length < 32)) {
      throw new ForbiddenException('INTERNAL_AUTH_SECRET must be set (>= 32 chars) in production.');
    }
    if (expected) {
      const a = Buffer.from(internalSecret || '');
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new UnauthorizedException('Invalid internal authentication secret');
      }
    }

    await this.prisma.ensureDatabaseSchema();
    const email = dto.email.toLowerCase().trim();
    const name = dto.name?.trim() || email.split('@')[0];
    const dbUser = await this.authModel.upsertGoogleUser({
      email,
      name,
      image: dto.image ?? null,
    });

    // Google users must complete email OTP verification before accessing protected routes
    const authUser = this.toAuthUser(dbUser, false);
    const accessToken = this.signToken(authUser);
    return { accessToken, user: authUser };
  }
}
