import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AppLogger } from '../common/logger/app-logger.service';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private schemaEnsured = false;
  private schemaPromise: Promise<void> | null = null;

  constructor(private readonly logger: AppLogger) {
    super();
  }

  async onModuleInit() {
    try {
      await this.$connect();
      await this.ensureDatabaseSchema();
    } catch (err) {
      this.logger.warn('DB', 'Initial DB connection deferred (check DATABASE_URL)', {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async onModuleDestroy() {
    await this.$disconnect().catch(() => {});
  }

  ensureDatabaseSchema(): Promise<void> {
    if (this.schemaEnsured) return Promise.resolve();
    if (this.schemaPromise) return this.schemaPromise;

    this.schemaPromise = (async () => {
      try {
        await this.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "language" TEXT DEFAULT 'en';`);
        await this.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "learningStyle" TEXT;`);
        await this.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "primaryLanguage" TEXT;`);
        await this.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "aiProvider" TEXT;`);
        await this.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "aiApiKeyEnc" TEXT;`);
        await this.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "aiKeyHint" TEXT;`);
        await this.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "aiKeySkipped" BOOLEAN NOT NULL DEFAULT false;`);
        await this.$executeRawUnsafe(`
          DO $$ BEGIN
            CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN');
          EXCEPTION
            WHEN duplicate_object THEN NULL;
          END $$;
        `);
        await this.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "role" "UserRole" NOT NULL DEFAULT 'USER';`);
        await this.$executeRawUnsafe(`ALTER TABLE "Goal" ADD COLUMN IF NOT EXISTS "language" TEXT DEFAULT 'en';`);
        await this.$executeRawUnsafe(`ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3);`);
        await this.$executeRawUnsafe(`
          UPDATE "User"
          SET "primaryLanguage" = "language"
          WHERE "primaryLanguage" IS NULL AND "language" IS NOT NULL AND "language" <> 'en';
        `);
        await this.$executeRawUnsafe(`
          DO $$ BEGIN
            CREATE TYPE "RoadmapRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'USED');
          EXCEPTION
            WHEN duplicate_object THEN NULL;
          END $$;
        `);
        await this.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "RoadmapRequest" (
            "id" TEXT NOT NULL,
            "userId" TEXT NOT NULL,
            "requestedTitle" TEXT,
            "reason" TEXT NOT NULL,
            "status" "RoadmapRequestStatus" NOT NULL DEFAULT 'PENDING',
            "adminNote" TEXT,
            "reviewedBy" TEXT,
            "reviewedAt" TIMESTAMP(3),
            "usedGoalId" TEXT,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "RoadmapRequest_pkey" PRIMARY KEY ("id"),
            CONSTRAINT "RoadmapRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
          );
        `);
        await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "RoadmapRequest_userId_status_idx" ON "RoadmapRequest"("userId", "status");`);
        await this.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "RoadmapRequest_status_createdAt_idx" ON "RoadmapRequest"("status", "createdAt");`);
        await this.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "LoginOtp" (
            "id" TEXT NOT NULL,
            "userId" TEXT NOT NULL,
            "otpHash" TEXT,
            "expiresAt" TIMESTAMP(3),
            "attempts" INTEGER NOT NULL DEFAULT 0,
            "lockedUntil" TIMESTAMP(3),
            "proofHash" TEXT,
            "proofExpiresAt" TIMESTAMP(3),
            "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "LoginOtp_pkey" PRIMARY KEY ("id"),
            CONSTRAINT "LoginOtp_userId_key" UNIQUE ("userId"),
            CONSTRAINT "LoginOtp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
          );
        `);
        this.schemaEnsured = true;
        this.logger.info('DB', 'Database schema successfully verified and patched.');
      } catch (err) {
        this.schemaPromise = null;
        this.logger.warn('DB', 'Schema patch skipped or pending initial migration.', {
          err: err instanceof Error ? err.message : String(err),
        });
      }
    })();

    return this.schemaPromise;
  }
}
