import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { getLanguage, isLanguageAllowed } from '../../common/constants/languages';
import { AppLogger } from '../../common/logger/app-logger.service';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { AiService, DailyTaskItem, MilestoneItem, ResourceItem } from '../../shared/ai.service';
import { RoadmapAccessService } from '../../shared/roadmap-access.service';
import { UserAiKeyService } from '../../shared/user-ai-key.service';
import { CreateGoalDto } from './dto/create-goal.dto';
import { UpdateGoalDto } from './dto/update-goal.dto';
import { GoalsModel } from './goals.model';

function parseDate(value: unknown): Date | null {
  if (!value || typeof value !== 'string') return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

@Injectable()
export class GoalsService {
  constructor(
    private readonly goalsModel: GoalsModel,
    private readonly ai: AiService,
    private readonly roadmapAccess: RoadmapAccessService,
    private readonly prisma: PrismaService,
    private readonly logger: AppLogger,
    private readonly userAiKey: UserAiKeyService,
  ) {}

  async list(userId: string) {
    await this.prisma.ensureDatabaseSchema();
    return this.goalsModel.findAllByUser(userId);
  }

  async getById(id: string, userId: string) {
    await this.prisma.ensureDatabaseSchema();
    const goal = await this.goalsModel.findOneOwned(id, userId);
    if (!goal) throw new NotFoundException('Not found');
    return goal;
  }

  async create(user: AuthUser, dto: CreateGoalDto) {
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

    const title = dto.title?.trim() || '';
    if (!title) throw new BadRequestException('Title is required');

    const dbUser = await this.goalsModel.findUserLanguagePrefs(user.id);
    const description = dto.description?.trim() || '';
    const category = dto.category?.trim() || 'Other';
    const rawLang = dto.language?.trim()
      ? getLanguage(dto.language.trim()).code
      : dbUser?.language || user.language || 'en';
    const language =
      dbUser?.primaryLanguage && !isLanguageAllowed(rawLang, dbUser.primaryLanguage)
        ? getLanguage(dbUser.primaryLanguage).code
        : rawLang;

    const targetDate = parseDate(dto.targetDate);
    const skillLevel = dto.skillLevel?.trim() || null;

    let milestones: MilestoneItem[] = Array.isArray(dto.milestones) ? dto.milestones : [];
    let resources: ResourceItem[] = Array.isArray(dto.resources) ? dto.resources : [];
    let days: DailyTaskItem[] = Array.isArray(dto.days) ? dto.days : [];
    let advice = dto.advice || '';
    let durationDays = this.ai.clampDuration(dto.durationDays);

    if (milestones.length === 0) {
      const userKey = await this.userAiKey.getDecryptedKey(user.id);
      const generated = await this.ai.analyzeGoalAndGenerateMilestones(
        title,
        description,
        category,
        dto.targetDate || undefined,
        undefined,
        { durationDays, skillLevel, language, apiKey: userKey?.apiKey, userProvider: userKey?.provider },
      );
      milestones = generated.milestones;
      resources = generated.resources;
      days = generated.days;
      advice = generated.advice;
    }

    if (!durationDays && days.length > 0) durationDays = days.length;

    const cleanMilestones = milestones
      .filter((m) => m && typeof m.title === 'string' && m.title.trim())
      .map((m, index) => ({
        title: m.title.trim().slice(0, 300),
        description: (typeof m.description === 'string' ? m.description.trim() : '').slice(0, 2000),
        order: typeof m.order === 'number' ? m.order : index + 1,
        dueDate: parseDate(m.dueDate),
      }));

    const cleanResources = resources
      .filter((r) => r && typeof r.title === 'string' && r.title.trim())
      .map((r) => ({
        title: r.title.trim().slice(0, 300),
        url: typeof r.url === 'string' && r.url.startsWith('http') ? r.url.slice(0, 500) : null,
        type: (typeof r.type === 'string' ? r.type : 'article').slice(0, 50),
      }));

    const cleanDays = days
      .filter((d) => d && typeof d.title === 'string' && d.title.trim())
      .map((d, index) => ({
        day: typeof d.day === 'number' && d.day > 0 ? d.day : index + 1,
        week: typeof d.week === 'number' ? d.week : Math.floor(index / 7) + 1,
        phase: (typeof d.phase === 'string' ? d.phase : null)?.slice(0, 200) || null,
        title: d.title.trim().slice(0, 300),
        description: (typeof d.description === 'string' ? d.description.trim() : '').slice(0, 2000),
        type: (typeof d.type === 'string' ? d.type : 'lesson').slice(0, 50),
      }))
      .filter((d, i, arr) => arr.findIndex((x) => x.day === d.day) === i);

    const planJson = dto.milestones
      ? {
          title: title.slice(0, 300),
          description: description.slice(0, 2000),
          category: category.slice(0, 100),
          durationDays,
          skillLevel,
          language,
          milestones: cleanMilestones,
          resources: cleanResources,
          days: cleanDays,
          advice: (advice || '').slice(0, 2000),
          curriculumFileName: dto.curriculumFileName ? dto.curriculumFileName.slice(0, 255) : undefined,
        }
      : undefined;

    const goal = await this.goalsModel.createGoal({
      title: title.slice(0, 300),
      description: description.slice(0, 3000),
      category: category.slice(0, 100),
      targetDate,
      durationDays,
      skillLevel,
      language,
      planJson: planJson ? JSON.parse(JSON.stringify(planJson)) : undefined,
      userId: user.id,
      milestones: { create: cleanMilestones },
      resources: { create: cleanResources },
      tasks: { create: cleanDays },
    });

    if (access.hasUnfinishedGoal && access.approvedRequest) {
      await this.roadmapAccess.consumeApprovedRoadmapRequest(user.id, goal.id);
    }

    this.logger.info('GOALS', 'New goal created successfully', { goalId: goal.id, title: goal.title });
    return { goal, advice };
  }

  async update(id: string, userId: string, dto: UpdateGoalDto) {
    const data: { title?: string; description?: string; category?: string; targetDate?: Date | null } = {};
    if (typeof dto.title === 'string') data.title = dto.title.trim().slice(0, 300);
    if (typeof dto.description === 'string') data.description = dto.description.trim().slice(0, 3000);
    if (typeof dto.category === 'string') data.category = dto.category.trim().slice(0, 100);
    if (dto.targetDate !== undefined) data.targetDate = parseDate(dto.targetDate);
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No valid fields provided for update');
    }
    return this.goalsModel.updateManyOwned(id, userId, data);
  }

  async remove(id: string, userId: string) {
    await this.goalsModel.deleteManyOwned(id, userId);
    return { success: true };
  }
}
