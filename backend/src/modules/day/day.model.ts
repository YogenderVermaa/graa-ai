import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class DayModel {
  constructor(private readonly prisma: PrismaService) {}

  findOwnedGoal(goalId: string, userId: string) {
    return this.prisma.goal.findFirst({
      where: { id: goalId, userId },
      select: { id: true, title: true, category: true, language: true, durationDays: true },
    });
  }

  findOwnedGoalWithTasks(goalId: string, userId: string) {
    return this.prisma.goal.findFirst({
      where: { id: goalId, userId },
      select: {
        id: true,
        title: true,
        durationDays: true,
        tasks: {
          select: { day: true, title: true, description: true, type: true, completed: true },
          orderBy: { day: 'asc' },
        },
      },
    });
  }

  findTask(goalId: string, day: number) {
    return this.prisma.task.findFirst({ where: { goalId, day } });
  }

  findDayContent(goalId: string, day: number) {
    return this.prisma.dayContent.findUnique({ where: { goalId_day: { goalId, day } } });
  }

  upsertDayContent(
    goalId: string,
    day: number,
    create: Prisma.DayContentUncheckedCreateInput,
    update: Prisma.DayContentUncheckedUpdateInput,
  ) {
    return this.prisma.dayContent.upsert({
      where: { goalId_day: { goalId, day } },
      create,
      update,
    });
  }

  deleteQuiz(goalId: string, day: number) {
    return this.prisma.quiz.deleteMany({ where: { goalId, day } }).catch(() => {});
  }

  findQuiz(goalId: string, day: number) {
    return this.prisma.quiz.findUnique({ where: { goalId_day: { goalId, day } } });
  }

  createQuiz(goalId: string, day: number, questions: Prisma.InputJsonValue) {
    return this.prisma.quiz.create({ data: { goalId, day, questions } });
  }

  findLastAttempt(goalId: string, day: number, userId: string) {
    return this.prisma.quizAttempt.findFirst({
      where: { goalId, day, userId },
      orderBy: { createdAt: 'desc' },
      select: { score: true, total: true, passed: true },
    });
  }

  findPassedAttempt(goalId: string, day: number, userId: string) {
    return this.prisma.quizAttempt.findFirst({
      where: { goalId, day, userId, passed: true },
      select: { id: true },
    });
  }

  createQuizAttempt(data: { goalId: string; day: number; userId: string; score: number; total: number; passed: boolean }) {
    return this.prisma.quizAttempt.create({ data });
  }

  updateTaskCompletion(taskId: string, completed: boolean) {
    return this.prisma.task.update({ where: { id: taskId }, data: { completed } });
  }

  completeDayTasks(goalId: string, day: number) {
    return this.prisma.task.updateMany({ where: { goalId, day }, data: { completed: true } });
  }
}
