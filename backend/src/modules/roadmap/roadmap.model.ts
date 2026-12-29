import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class RoadmapModel {
  constructor(private readonly prisma: PrismaService) {}

  getUserPrefs(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { learningStyle: true, primaryLanguage: true },
    });
  }
}
