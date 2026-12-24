import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class ProfileModel {
  constructor(private readonly prisma: PrismaService) {}

  findProfile(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        email: true,
        image: true,
        learningStyle: true,
        language: true,
        primaryLanguage: true,
        role: true,
        createdAt: true,
        _count: { select: { goals: true } },
      },
    });
  }

  countCompletedDays(userId: string) {
    return this.prisma.task.count({
      where: { completed: true, goal: { userId } },
    });
  }

  findLanguagePrefs(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { primaryLanguage: true, language: true },
    });
  }

  updateProfile(
    userId: string,
    data: { name?: string; learningStyle?: string | null; language?: string; primaryLanguage?: string },
  ) {
    return this.prisma.user.update({
      where: { id: userId },
      data,
      select: { name: true, email: true, learningStyle: true, language: true, primaryLanguage: true, image: true },
    });
  }
}
