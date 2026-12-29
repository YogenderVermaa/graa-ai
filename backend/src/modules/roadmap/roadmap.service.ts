import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { getLanguage, isLanguageAllowed } from '../../common/constants/languages';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { AiService } from '../../shared/ai.service';
import { RoadmapAccessService } from '../../shared/roadmap-access.service';
import { UserAiKeyService } from '../../shared/user-ai-key.service';
import { GenerateRoadmapDto } from './dto/generate-roadmap.dto';
import { RoadmapModel } from './roadmap.model';

@Injectable()
export class RoadmapService {
  constructor(
    private readonly roadmapModel: RoadmapModel,
    private readonly ai: AiService,
    private readonly roadmapAccess: RoadmapAccessService,
    private readonly prisma: PrismaService,
    private readonly userAiKey: UserAiKeyService,
  ) {}

  async generate(user: AuthUser, dto: GenerateRoadmapDto) {
    await this.prisma.ensureDatabaseSchema();
    const access = await this.roadmapAccess.getUserRoadmapAccess(user.id);
    if (!access.canCreate) {
      throw new ForbiddenException({
        error: 'Please finish your current roadmap before starting another, or send a request to the admin.',
        code: 'ROADMAP_LOCKED',
        unfinishedGoals: access.unfinishedGoals,
        pendingRequest: access.pendingRequest,
      });
    }

    if (!dto.prompt?.trim()) {
      throw new BadRequestException('Prompt is required');
    }

    const prefs = await this.roadmapModel.getUserPrefs(user.id).catch(() => null);
    const rawLang = getLanguage(dto.language || user.language || 'en').code;
    const targetLanguage =
      prefs?.primaryLanguage && !isLanguageAllowed(rawLang, prefs.primaryLanguage)
        ? getLanguage(prefs.primaryLanguage).code
        : rawLang;

    const userKey = await this.userAiKey.getDecryptedKey(user.id);
    const draft = await this.ai.generateRoadmapDraft(
      dto.prompt.trim(),
      dto.roadmap,
      prefs?.learningStyle || undefined,
      {
        durationDays: Number.isFinite(dto.durationDays) ? Number(dto.durationDays) : null,
        skillLevel: typeof dto.skillLevel === 'string' ? dto.skillLevel : null,
        model: typeof dto.model === 'string' ? dto.model : undefined,
        language: targetLanguage,
        apiKey: userKey?.apiKey,
        userProvider: userKey?.provider,
      },
    );

    return { roadmap: draft };
  }
}
