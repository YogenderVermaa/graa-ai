import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

export interface GoalCompletionShape {
  id: string;
  title: string;
  status: string;
  tasks: { completed: boolean }[];
  milestones: { status: string }[];
}

@Injectable()
export class RoadmapAccessService {
  constructor(private readonly prisma: PrismaService) {}

  isGoalFinished(goal: GoalCompletionShape): boolean {
    if (goal.status === 'COMPLETED' || goal.status === 'ABANDONED') return true;
    if (goal.tasks.length > 0) return goal.tasks.every((t) => t.completed);
    if (goal.milestones.length > 0) return goal.milestones.every((m) => m.status === 'COMPLETED');
    return false;
  }

  getGoalProgressPct(goal: GoalCompletionShape): number {
    if (goal.tasks.length > 0) {
      const done = goal.tasks.filter((t) => t.completed).length;
      return Math.round((done / goal.tasks.length) * 100);
    }
    if (goal.milestones.length > 0) {
      const done = goal.milestones.filter((m) => m.status === 'COMPLETED').length;
      return Math.round((done / goal.milestones.length) * 100);
    }
    return goal.status === 'COMPLETED' ? 100 : 0;
  }

  async syncGoalCompletionStatus(goalId: string): Promise<boolean> {
    const goal = await this.prisma.goal.findUnique({
      where: { id: goalId },
      select: {
        id: true,
        title: true,
        status: true,
        tasks: { select: { completed: true } },
        milestones: { select: { status: true } },
      },
    });
    if (!goal) return false;

    const finished =
      goal.tasks.length > 0
        ? goal.tasks.every((t) => t.completed)
        : goal.milestones.length > 0
        ? goal.milestones.every((m) => m.status === 'COMPLETED')
        : goal.status === 'COMPLETED';

    if (finished && goal.status !== 'COMPLETED') {
      await this.prisma.goal.update({ where: { id: goalId }, data: { status: 'COMPLETED' } });
    } else if (!finished && goal.status === 'COMPLETED') {
      await this.prisma.goal.update({ where: { id: goalId }, data: { status: 'ACTIVE' } });
    }
    return finished;
  }

  async getUserRoadmapAccess(userId: string) {
    const [goals, requests] = await Promise.all([
      this.prisma.goal.findMany({
        where: { userId },
        select: {
          id: true,
          title: true,
          status: true,
          tasks: { select: { completed: true } },
          milestones: { select: { status: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.roadmapRequest.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const unfinishedGoals = goals
      .filter((g) => !this.isGoalFinished(g))
      .map((g) => ({
        id: g.id,
        title: g.title,
        status: g.status,
        progressPct: this.getGoalProgressPct(g),
      }));

    const approvedRequest = requests.find((r) => r.status === 'APPROVED') ?? null;
    const pendingRequest = requests.find((r) => r.status === 'PENDING') ?? null;
    const latestRequest = requests[0] ?? null;
    const canCreate = unfinishedGoals.length === 0 || Boolean(approvedRequest);

    return {
      canCreate,
      hasUnfinishedGoal: unfinishedGoals.length > 0,
      unfinishedGoals,
      approvedRequest,
      pendingRequest,
      latestRequest,
      requests,
    };
  }

  async consumeApprovedRoadmapRequest(userId: string, goalId: string) {
    const approved = await this.prisma.roadmapRequest.findFirst({
      where: { userId, status: 'APPROVED' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!approved) return null;
    return this.prisma.roadmapRequest.update({
      where: { id: approved.id },
      data: { status: 'USED', usedGoalId: goalId },
    });
  }

  async setTaskCompletionTimestamp(goalId: string, day: number, completed: boolean) {
    try {
      await this.prisma.$executeRawUnsafe(
        `UPDATE "Task" SET "completedAt" = $1 WHERE "goalId" = $2 AND "day" = $3`,
        completed ? new Date() : null,
        goalId,
        day,
      );
    } catch {
      // Safe fallback if column patch hasn't completed
    }
  }

  async getTaskCompletionDatesMap(userId: string): Promise<Map<string, Date>> {
    const map = new Map<string, Date>();
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string; completedAt: Date | null }>>(
        `SELECT t."id", t."completedAt"
         FROM "Task" t
         JOIN "Goal" g ON g."id" = t."goalId"
         WHERE g."userId" = $1 AND t."completed" = true AND t."completedAt" IS NOT NULL`,
        userId,
      );
      for (const r of rows) {
        if (r.completedAt) map.set(r.id, new Date(r.completedAt));
      }
    } catch {
      // Safe fallback
    }
    return map;
  }
}
