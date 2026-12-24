import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { RoadmapAccessService } from '../../shared/roadmap-access.service';

const toUtcDateKey = (date: Date) => date.toISOString().slice(0, 10);

@ApiTags('Performance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('performance')
export class PerformanceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly roadmapAccess: RoadmapAccessService,
  ) {}

  @Get()
  async getOverall(@CurrentUser() user: AuthUser) {
    await this.prisma.ensureDatabaseSchema();
    const userId = user.id;

    const [goals, completionDateMap] = await Promise.all([
      this.prisma.goal.findMany({
        where: { userId },
        include: {
          milestones: { orderBy: { order: 'asc' } },
          tasks: { orderBy: [{ day: 'asc' }] },
          quizAttempts: { where: { userId }, orderBy: { createdAt: 'desc' } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.roadmapAccess.getTaskCompletionDatesMap(userId),
    ]);

    if (goals.length === 0) {
      return {
        totalGoals: 0,
        activeGoals: 0,
        completedGoals: 0,
        totalDays: 0,
        completedDays: 0,
        overallProgressPct: 0,
        overallMasteryScore: 0,
        overallGrade: 'N/A',
        avgQuizAccuracy: 0,
        totalQuizzesTaken: 0,
        firstAttemptRate: 0,
        streakDays: 0,
        longestStreak: 0,
        learningVelocity: 0,
        subjectBreakdown: [],
        radarMetrics: [],
        goalSummaries: [],
        weeklyActivity: [],
      };
    }

    let totalDays = 0;
    let completedDays = 0;
    let totalQuizScore = 0;
    let totalQuizMax = 0;
    let totalQuizzesTaken = 0;
    let firstAttemptPassCount = 0;
    const activeGoals = goals.filter((g) => g.status === 'ACTIVE').length;
    const completedGoals = goals.filter((g) => g.status === 'COMPLETED').length;

    const subjectMap = new Map<string, { category: string; totalDays: number; completedDays: number; quizScore: number; quizMax: number; goalCount: number }>();
    const goalSummaries: any[] = [];
    const activityDates = new Set<string>();
    const completedDayDates: Date[] = [];

    for (const goal of goals) {
      const tasks = goal.tasks || [];
      const usingMilestonesOnly = tasks.length === 0;
      const gTotalDays = usingMilestonesOnly ? goal.milestones.length : tasks.length;
      const gCompletedDays = usingMilestonesOnly
        ? goal.milestones.filter((m) => m.status === 'COMPLETED').length
        : tasks.filter((t) => t.completed).length;
      totalDays += gTotalDays;
      completedDays += gCompletedDays;

      const dayQuizMap = new Map<number, { score: number; total: number; passed: boolean; count: number; latestAt: Date }>();
      for (const attempt of goal.quizAttempts || []) {
        activityDates.add(toUtcDateKey(new Date(attempt.createdAt)));
        if (!dayQuizMap.has(attempt.day)) {
          dayQuizMap.set(attempt.day, {
            score: attempt.score, total: attempt.total, passed: attempt.passed, count: 1, latestAt: new Date(attempt.createdAt),
          });
        } else {
          dayQuizMap.get(attempt.day)!.count += 1;
        }
      }

      let gQuizScore = 0;
      let gQuizMax = 0;
      for (const [, q] of dayQuizMap) {
        gQuizScore += q.score;
        gQuizMax += q.total;
        totalQuizzesTaken += 1;
        if (q.passed && q.count === 1) firstAttemptPassCount += 1;
      }
      totalQuizScore += gQuizScore;
      totalQuizMax += gQuizMax;

      const gQuizAccuracy = gQuizMax > 0 ? Math.round((gQuizScore / gQuizMax) * 100) : 0;
      const gProgressPct = gTotalDays > 0 ? Math.round((gCompletedDays / gTotalDays) * 100) : 0;
      const gMasteryScore = gQuizMax > 0 ? Math.round(gProgressPct * 0.5 + gQuizAccuracy * 0.5) : gProgressPct;
      const gGrade =
        gCompletedDays > 0 || gQuizMax > 0
          ? gMasteryScore >= 92 ? 'A+' : gMasteryScore >= 85 ? 'A' : gMasteryScore >= 78 ? 'B+' :
            gMasteryScore >= 70 ? 'B' : gMasteryScore >= 60 ? 'C+' : gMasteryScore >= 50 ? 'C' : 'In Progress'
          : 'N/A';

      goalSummaries.push({
        id: goal.id, title: goal.title, category: goal.category,
        totalDays: gTotalDays, completedDays: gCompletedDays, progressPct: gProgressPct,
        quizAccuracy: gQuizAccuracy, masteryScore: gMasteryScore, grade: gGrade, status: goal.status,
      });

      const cat = goal.category || 'Other';
      if (!subjectMap.has(cat)) subjectMap.set(cat, { category: cat, totalDays: 0, completedDays: 0, quizScore: 0, quizMax: 0, goalCount: 0 });
      const sub = subjectMap.get(cat)!;
      sub.totalDays += gTotalDays; sub.completedDays += gCompletedDays;
      sub.quizScore += gQuizScore; sub.quizMax += gQuizMax; sub.goalCount += 1;

      for (const task of tasks) {
        if (task.completed) {
          const dt = completionDateMap.get(task.id) ?? dayQuizMap.get(task.day)?.latestAt ?? null;
          if (dt) {
            activityDates.add(toUtcDateKey(dt));
            completedDayDates.push(dt);
          }
        }
      }
    }

    const sortedDates = [...activityDates].sort();
    let currentStreak = 0;
    let longestStreak = 0;
    let tempStreak = 0;
    for (let i = 0; i < sortedDates.length; i++) {
      if (i === 0) tempStreak = 1;
      else {
        const diff = Math.round((Date.parse(`${sortedDates[i]}T00:00:00Z`) - Date.parse(`${sortedDates[i - 1]}T00:00:00Z`)) / 86400000);
        tempStreak = diff === 1 ? tempStreak + 1 : 1;
      }
      longestStreak = Math.max(longestStreak, tempStreak);
    }

    const todayMs = Date.parse(`${toUtcDateKey(new Date())}T00:00:00Z`);
    for (let i = sortedDates.length - 1; i >= 0; i--) {
      const dateMs = Date.parse(`${sortedDates[i]}T00:00:00Z`);
      if (i === sortedDates.length - 1) {
        if (Math.round((todayMs - dateMs) / 86400000) > 1) break;
        currentStreak = 1;
      } else {
        const nextMs = Date.parse(`${sortedDates[i + 1]}T00:00:00Z`);
        if (Math.round((nextMs - dateMs) / 86400000) !== 1) break;
        currentStreak += 1;
      }
    }

    const overallProgressPct = totalDays > 0 ? Math.round((completedDays / totalDays) * 100) : 0;
    const avgQuizAccuracy = totalQuizMax > 0 ? Math.round((totalQuizScore / totalQuizMax) * 100) : 0;
    const firstAttemptRate = totalQuizzesTaken > 0 ? Math.round((firstAttemptPassCount / totalQuizzesTaken) * 100) : 0;
    const learningVelocity = Math.round((completedDays / goals.length) * 10) / 10;

    const subjectBreakdown = [...subjectMap.values()].map((s) => ({
      category: s.category, goalCount: s.goalCount, totalDays: s.totalDays, completedDays: s.completedDays,
      progressPct: s.totalDays > 0 ? Math.round((s.completedDays / s.totalDays) * 100) : 0,
      quizAccuracy: s.quizMax > 0 ? Math.round((s.quizScore / s.quizMax) * 100) : 0,
    }));

    const avgModuleMastery = Math.round(goalSummaries.reduce((a, g) => a + g.masteryScore, 0) / goalSummaries.length);
    const radarMetrics = [
      { subject: 'Knowledge Retention', score: avgQuizAccuracy, fullMark: 100 },
      { subject: 'Practical Execution', score: overallProgressPct, fullMark: 100 },
      { subject: 'Learning Consistency', score: Math.min(100, currentStreak * 15), fullMark: 100 },
      { subject: 'First-Attempt Precision', score: firstAttemptRate, fullMark: 100 },
      { subject: 'Cross-Subject Mastery', score: avgModuleMastery, fullMark: 100 },
    ];
    const overallMasteryScore = Math.round(radarMetrics.reduce((a, r) => a + r.score, 0) / radarMetrics.length);
    const overallGrade =
      completedDays > 0 || totalQuizzesTaken > 0
        ? overallMasteryScore >= 92 ? 'A+' : overallMasteryScore >= 85 ? 'A' : overallMasteryScore >= 78 ? 'B+' :
          overallMasteryScore >= 70 ? 'B' : overallMasteryScore >= 60 ? 'C+' : overallMasteryScore >= 50 ? 'C' : 'Getting Started'
        : 'N/A';

    const today = new Date();
    const weeklyActivity: { week: string; completedDays: number }[] = [];
    for (let w = 11; w >= 0; w--) {
      const start = new Date(today);
      start.setDate(start.getDate() - (w * 7 + start.getDay()));
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      end.setHours(23, 59, 59, 999);
      const count = completedDayDates.filter((d) => d >= start && d <= end).length;
      weeklyActivity.push({ week: `${start.getMonth() + 1}/${start.getDate()}`, completedDays: count });
    }

    return {
      totalGoals: goals.length, activeGoals, completedGoals, totalDays, completedDays,
      overallProgressPct, overallMasteryScore, overallGrade, avgQuizAccuracy, totalQuizzesTaken,
      firstAttemptRate, streakDays: currentStreak, longestStreak, learningVelocity,
      subjectBreakdown, radarMetrics, goalSummaries, weeklyActivity,
    };
  }
}
