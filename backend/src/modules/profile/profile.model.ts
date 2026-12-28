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
        aiProvider: true,
        aiKeyHint: true,
        aiKeySkipped: true,
        aiApiKeyEnc: true,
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

  findAiKeyMeta(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { aiProvider: true, aiKeyHint: true, aiKeySkipped: true, aiApiKeyEnc: true },
    });
  }

  saveAiKey(userId: string, data: { aiProvider: string; aiApiKeyEnc: string; aiKeyHint: string }) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { ...data, aiKeySkipped: false },
      select: { aiProvider: true, aiKeyHint: true, aiKeySkipped: true },
    });
  }

  clearAiKey(userId: string) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { aiProvider: null, aiApiKeyEnc: null, aiKeyHint: null },
      select: { aiProvider: true, aiKeyHint: true, aiKeySkipped: true },
    });
  }

  skipAiKey(userId: string) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { aiKeySkipped: true },
      select: { aiProvider: true, aiKeyHint: true, aiKeySkipped: true },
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
