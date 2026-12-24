import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export const GOAL_SELECT = {
  id: true,
  title: true,
  description: true,
  category: true,
  status: true,
  targetDate: true,
  durationDays: true,
  skillLevel: true,
  language: true,
  planJson: true,
  milestones: {
    select: { id: true, title: true, description: true, status: true, dueDate: true, order: true },
    orderBy: { order: 'asc' as const },
  },
  resources: {
    select: { id: true, title: true, url: true, type: true },
  },
  tasks: {
    select: { id: true, day: true, week: true, phase: true, title: true, description: true, type: true, platform: true, url: true, completed: true },
    orderBy: [{ day: 'asc' as const }],
  },
};

@Injectable()
export class GoalsModel {
  constructor(private readonly prisma: PrismaService) {}

  findAllByUser(userId: string) {
    return this.prisma.goal.findMany({
      where: { userId },
      select: GOAL_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  findOneOwned(id: string, userId: string) {
    return this.prisma.goal.findFirst({
      where: { id, userId },
      select: {
        ...GOAL_SELECT,
        tasks: {
          ...GOAL_SELECT.tasks,
          orderBy: [{ week: 'asc' as const }, { day: 'asc' as const }, { createdAt: 'asc' as const }],
        },
      },
    });
  }

  findUserLanguagePrefs(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { primaryLanguage: true, language: true },
    });
  }

  createGoal(data: any) {
    return this.prisma.goal.create({ data, select: GOAL_SELECT });
  }

  updateManyOwned(id: string, userId: string, data: any) {
    return this.prisma.goal.updateMany({ where: { id, userId }, data });
  }

  deleteManyOwned(id: string, userId: string) {
    return this.prisma.goal.deleteMany({ where: { id, userId } });
  }
}
