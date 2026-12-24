import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface LoginOtpRow {
  id: string;
  userId: string;
  otpHash: string | null;
  expiresAt: Date | null;
  attempts: number;
  lockedUntil: Date | null;
  proofHash: string | null;
  proofExpiresAt: Date | null;
}

@Injectable()
export class AuthModel {
  constructor(private readonly prisma: PrismaService) {}

  findUserByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findUserById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        image: true,
        language: true,
        primaryLanguage: true,
        role: true,
      },
    });
  }

  createUser(data: {
    name: string;
    email: string;
    password: string;
    learningStyle: string | null;
    language: string;
    primaryLanguage: string | null;
  }) {
    return this.prisma.user.create({
      data,
      select: {
        id: true,
        email: true,
        name: true,
        language: true,
        primaryLanguage: true,
        role: true,
      },
    });
  }

  upsertGoogleUser(data: { email: string; name: string; image: string | null }) {
    return this.prisma.user.upsert({
      where: { email: data.email },
      create: { email: data.email, name: data.name, image: data.image },
      update: { name: data.name || undefined, image: data.image || undefined },
      select: {
        id: true,
        email: true,
        name: true,
        image: true,
        language: true,
        primaryLanguage: true,
        role: true,
      },
    });
  }

  async getLoginOtpRow(userId: string): Promise<LoginOtpRow | null> {
    const rows = await this.prisma.$queryRawUnsafe<LoginOtpRow[]>(
      `SELECT "id", "userId", "otpHash", "expiresAt", "attempts", "lockedUntil", "proofHash", "proofExpiresAt"
       FROM "LoginOtp"
       WHERE "userId" = $1
       LIMIT 1`,
      userId,
    );
    return rows[0] ?? null;
  }

  resetOtpLock(userId: string) {
    return this.prisma.$executeRawUnsafe(
      `UPDATE "LoginOtp" SET "attempts" = 0, "lockedUntil" = NULL, "updatedAt" = NOW() WHERE "userId" = $1`,
      userId,
    );
  }

  updateOtpHash(userId: string, otpHash: string, expiresAt: Date) {
    return this.prisma.$executeRawUnsafe(
      `UPDATE "LoginOtp"
       SET "otpHash" = $1, "expiresAt" = $2, "lockedUntil" = NULL, "updatedAt" = NOW()
       WHERE "userId" = $3`,
      otpHash,
      expiresAt,
      userId,
    );
  }

  insertOtpRow(id: string, userId: string, otpHash: string, expiresAt: Date) {
    return this.prisma.$executeRawUnsafe(
      `INSERT INTO "LoginOtp" ("id", "userId", "otpHash", "expiresAt", "attempts", "updatedAt")
       VALUES ($1, $2, $3, $4, 0, NOW())`,
      id,
      userId,
      otpHash,
      expiresAt,
    );
  }

  lockOtp(userId: string, attempts: number, lockedUntil: Date) {
    return this.prisma.$executeRawUnsafe(
      `UPDATE "LoginOtp"
       SET "attempts" = $1, "lockedUntil" = $2, "otpHash" = NULL, "expiresAt" = NULL, "updatedAt" = NOW()
       WHERE "userId" = $3`,
      attempts,
      lockedUntil,
      userId,
    );
  }

  incrementOtpAttempts(userId: string, attempts: number) {
    return this.prisma.$executeRawUnsafe(
      `UPDATE "LoginOtp" SET "attempts" = $1, "updatedAt" = NOW() WHERE "userId" = $2`,
      attempts,
      userId,
    );
  }

  clearOtpAfterSuccess(userId: string, proofHash: string | null, proofExpiresAt: Date | null) {
    return this.prisma.$executeRawUnsafe(
      `UPDATE "LoginOtp"
       SET "otpHash" = NULL, "expiresAt" = NULL, "attempts" = 0, "lockedUntil" = NULL, "proofHash" = $1, "proofExpiresAt" = $2, "updatedAt" = NOW()
       WHERE "userId" = $3`,
      proofHash,
      proofExpiresAt,
      userId,
    );
  }
}
