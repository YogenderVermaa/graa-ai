import { Controller, Get, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';

@ApiTags('Evaluation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('goals/:id/evaluation')
export class EvaluationController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async evaluate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.prisma.ensureDatabaseSchema();
    const goal = await this.prisma.goal.findFirst({
      where: { id, userId: user.id },
      include: {
        milestones: { orderBy: { order: 'asc' } },
        tasks: { orderBy: [{ week: 'asc' }, { day: 'asc' }] },
        quizzes: true,
        quizAttempts: { where: { userId: user.id }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!goal) throw new NotFoundException('Goal not found');

    const tasks = goal.tasks || [];
    const milestones = goal.milestones || [];
    const usingMilestonesOnly = tasks.length === 0;
    const totalDays = usingMilestonesOnly ? milestones.length : tasks.length;
    const completedDays = usingMilestonesOnly
      ? milestones.filter((m) => m.status === 'COMPLETED').length
      : tasks.filter((t) => t.completed).length;
    const overallProgressPct = totalDays > 0 ? Math.round((completedDays / totalDays) * 100) : 0;

    const dayQuizMap = new Map<number, { latestScore: number; latestTotal: number; passed: boolean; attemptsCount: number }>();
    for (const attempt of goal.quizAttempts || []) {
      if (!dayQuizMap.has(attempt.day)) {
        dayQuizMap.set(attempt.day, {
          latestScore: attempt.score,
          latestTotal: attempt.total,
          passed: attempt.passed,
          attemptsCount: 1,
        });
      } else {
        dayQuizMap.get(attempt.day)!.attemptsCount += 1;
      }
    }

    let totalQuizScore = 0;
    let totalQuizMax = 0;
    let totalQuizzesAttempted = 0;
    let firstAttemptPassCount = 0;

    const dailyTimeline = tasks.map((task) => {
      const q = dayQuizMap.get(task.day);
      const quizPct = q && q.latestTotal > 0 ? Math.round((q.latestScore / q.latestTotal) * 100) : null;
      if (q) {
        totalQuizScore += q.latestScore;
        totalQuizMax += q.latestTotal;
        totalQuizzesAttempted += 1;
        if (q.passed && q.attemptsCount === 1) firstAttemptPassCount += 1;
      }
      const practiceMarks = task.completed ? 100 : 0;
      const compositeScore = quizPct !== null ? Math.round(quizPct * 0.5 + practiceMarks * 0.5) : task.completed ? 100 : 0;
      return {
        day: task.day,
        week: task.week || Math.floor((task.day - 1) / 7) + 1,
        phase: task.phase || 'General',
        title: task.title,
        completed: task.completed,
        type: task.type,
        quizScore: q ? q.latestScore : null,
        quizTotal: q ? q.latestTotal : null,
        quizPct,
        quizPassed: q ? q.passed : false,
        practiceMarks,
        compositeScore,
      };
    });

    const avgQuizAccuracy = totalQuizMax > 0 ? Math.round((totalQuizScore / totalQuizMax) * 100) : 0;
    const practicePassRate = totalDays > 0 ? Math.round((completedDays / totalDays) * 100) : 0;
    const firstAttemptRate = totalQuizzesAttempted > 0 ? Math.round((firstAttemptPassCount / totalQuizzesAttempted) * 100) : 0;

    const modulePerformance = milestones.map((m, idx) => {
      const inMilestone = tasks.filter(
        (t) =>
          (t.phase && t.phase.toLowerCase().includes(m.title.toLowerCase())) ||
          (t.phase && m.title.toLowerCase().includes(t.phase.toLowerCase())),
      );
      const effectiveTasks =
        inMilestone.length > 0
          ? inMilestone
          : tasks.slice(
              Math.floor((idx / Math.max(1, milestones.length)) * tasks.length),
              Math.floor(((idx + 1) / Math.max(1, milestones.length)) * tasks.length),
            );
      const modTotal = usingMilestonesOnly ? 1 : effectiveTasks.length;
      const modCompleted = usingMilestonesOnly
        ? m.status === 'COMPLETED' ? 1 : 0
        : effectiveTasks.filter((t) => t.completed).length;
      const modPct = modTotal > 0 ? Math.round((modCompleted / modTotal) * 100) : 0;
      const modQuizzes = effectiveTasks
        .map((t) => dayQuizMap.get(t.day))
        .filter((q): q is NonNullable<typeof q> => Boolean(q && q.latestTotal > 0));
      const hasModQuiz = modQuizzes.length > 0;
      const modQuizAvg = hasModQuiz
        ? Math.round(modQuizzes.reduce((acc, q) => acc + (q.latestScore / q.latestTotal) * 100, 0) / modQuizzes.length)
        : 0;
      const modMarks = hasModQuiz ? Math.round(modPct * 0.5 + modQuizAvg * 0.5) : modPct;

      let masteryLevel: 'Mastered' | 'Proficient' | 'Developing' | 'Pending' = 'Pending';
      if (modPct === 100 && (!hasModQuiz || modQuizAvg >= 80)) masteryLevel = 'Mastered';
      else if (modPct >= 60 || (hasModQuiz && modQuizAvg >= 70)) masteryLevel = 'Proficient';
      else if (modPct > 0 || hasModQuiz) masteryLevel = 'Developing';

      return {
        id: m.id,
        order: m.order,
        title: m.title,
        description: m.description,
        status: m.status,
        totalTasks: modTotal,
        completedTasks: modCompleted,
        progressPct: modPct,
        quizAverage: modQuizAvg,
        moduleMarks: modMarks,
        masteryLevel,
      };
    });

    const avgModuleMarks =
      modulePerformance.length > 0
        ? Math.round(modulePerformance.reduce((a, b) => a + b.moduleMarks, 0) / modulePerformance.length)
        : overallProgressPct;

    const radarMetrics = [
      { subject: 'Conceptual Retention', score: avgQuizAccuracy, fullMark: 100 },
      { subject: 'Hands-on Execution', score: practicePassRate, fullMark: 100 },
      { subject: 'Curriculum Pacing', score: overallProgressPct, fullMark: 100 },
      { subject: 'First-Attempt Precision', score: firstAttemptRate, fullMark: 100 },
      { subject: 'Module Mastery', score: avgModuleMarks, fullMark: 100 },
    ];
    const readinessScore = Math.round(radarMetrics.reduce((acc, r) => acc + r.score, 0) / radarMetrics.length);
    let grade = 'N/A';
    if (completedDays > 0 || totalQuizzesAttempted > 0) {
      grade =
        readinessScore >= 92 ? 'A+' :
        readinessScore >= 85 ? 'A' :
        readinessScore >= 78 ? 'B+' :
        readinessScore >= 70 ? 'B' :
        readinessScore >= 60 ? 'C+' :
        readinessScore >= 50 ? 'C' : 'In Progress';
    }

    return {
      goal: {
        id: goal.id,
        title: goal.title,
        category: goal.category,
        description: goal.description,
        skillLevel: goal.skillLevel,
        durationDays: goal.durationDays,
        language: goal.language,
      },
      summary: {
        totalDays,
        completedDays,
        remainingDays: Math.max(0, totalDays - completedDays),
        overallProgressPct,
        readinessScore,
        grade,
        avgQuizAccuracy,
        quizzesAttempted: totalQuizzesAttempted,
        firstAttemptPassRate: firstAttemptRate,
        practicePassRate,
      },
      radarMetrics,
      modulePerformance,
      dailyTimeline,
    };
  }
}
