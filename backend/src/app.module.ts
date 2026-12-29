import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { DatabaseModule } from './database/database.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { ChatModule } from './modules/chat/chat.module';
import { CurriculumModule } from './modules/curriculum/curriculum.module';
import { DayModule } from './modules/day/day.module';
import { EvaluationModule } from './modules/evaluation/evaluation.module';
import { GoalsModule } from './modules/goals/goals.module';
import { HealthModule } from './modules/health/health.module';
import { MilestonesModule } from './modules/milestones/milestones.module';
import { PerformanceModule } from './modules/performance/performance.module';
import { ProfileModule } from './modules/profile/profile.module';
import { RoadmapRequestsModule } from './modules/roadmap-requests/roadmap-requests.module';
import { RoadmapModule } from './modules/roadmap/roadmap.module';
import { RunnerModule } from './modules/runner/runner.module';
import { SharedModule } from './shared/shared.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env.local', '.env'] }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 120,
      },
    ]),
    DatabaseModule,
    SharedModule,
    HealthModule,
    AuthModule,
    ProfileModule,
    GoalsModule,
    RoadmapModule,
    DayModule,
    MilestonesModule,
    EvaluationModule,
    PerformanceModule,
    ChatModule,
    CurriculumModule,
    RoadmapRequestsModule,
    AdminModule,
    RunnerModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
