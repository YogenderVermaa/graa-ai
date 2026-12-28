import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { getLanguage, isLanguageAllowed } from '../../common/constants/languages';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { AiService } from '../../shared/ai.service';
import { CurriculumParserService } from '../../shared/curriculum-parser.service';
import { RoadmapAccessService } from '../../shared/roadmap-access.service';
import { UserAiKeyService } from '../../shared/user-ai-key.service';
import { GOAL_SELECT } from '../goals/goals.model';
import { ParseCurriculumDto } from './dto/curriculum.dto';

const ALLOWED_CURRICULUM_EXTENSIONS = new Set([
  'pdf', 'docx', 'doc', 'txt', 'md', 'markdown', 'csv', 'json', 'rtf', 'png', 'jpg', 'jpeg', 'webp',
]);

@ApiTags('Curriculum')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('curriculum')
export class CurriculumController {
  constructor(
    private readonly parser: CurriculumParserService,
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
    private readonly roadmapAccess: RoadmapAccessService,
    private readonly userAiKey: UserAiKeyService,
  ) {}

  @Post('parse')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        const ext = (file.originalname || '').toLowerCase().split('.').pop() || '';
        if (!ALLOWED_CURRICULUM_EXTENSIONS.has(ext)) {
          return cb(new BadRequestException(`Unsupported file type: .${ext}`), false);
        }
        cb(null, true);
      },
    }),
  )
  async parse(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: ParseCurriculumDto,
  ) {
    await this.prisma.ensureDatabaseSchema();
    let extractedText = typeof body?.text === 'string' ? body.text.trim() : '';
    let fileName = typeof body?.fileName === 'string' ? body.fileName : 'curriculum.pdf';
    const language = typeof body?.language === 'string' && body.language ? body.language : user.language || 'en';
    const skillLevel = typeof body?.skillLevel === 'string' && body.skillLevel ? body.skillLevel : undefined;
    const durationDays = body?.durationDays ? parseInt(String(body.durationDays), 10) : undefined;
    const extractOnly = body?.extractOnly === true || body?.extractOnly === 'true';

    if (!extractedText && file) {
      fileName = file.originalname;
      const parsed = await this.parser.parseBuffer(file.buffer, file.originalname, file.mimetype);
      extractedText = parsed.text;
    }

    if (!extractedText) {
      throw new BadRequestException(
        'Could not extract text from document. Please ensure it is not an empty or password-protected file.',
      );
    }

    if (extractOnly) {
      return { text: extractedText, fileName, charCount: extractedText.length };
    }

    const access = await this.roadmapAccess.getUserRoadmapAccess(user.id);
    if (!access.canCreate) {
      throw new ForbiddenException({
        error: 'Please finish your current roadmap before starting another, or send a request to the admin.',
        code: 'ROADMAP_LOCKED',
        unfinishedGoals: access.unfinishedGoals,
        pendingRequest: access.pendingRequest,
      });
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { learningStyle: true, language: true, primaryLanguage: true },
    });
    const requestedLang = getLanguage(language || dbUser?.language || 'en').code;
    const effectiveLanguage =
      dbUser?.primaryLanguage && !isLanguageAllowed(requestedLang, dbUser.primaryLanguage)
        ? getLanguage(dbUser.primaryLanguage).code
        : requestedLang;

    const userKey = await this.userAiKey.getDecryptedKey(user.id);
    const roadmap = await this.ai.generateRoadmapFromCurriculum(extractedText, dbUser?.learningStyle || undefined, {
      durationDays: durationDays && Number.isFinite(durationDays) ? durationDays : null,
      skillLevel: skillLevel || null,
      language: effectiveLanguage,
      apiKey: userKey?.apiKey,
      userProvider: userKey?.provider,
    });

    const cleanMilestones = (roadmap.milestones || [])
      .filter((m) => m && typeof m.title === 'string' && m.title.trim())
      .map((m, idx) => ({
        title: m.title.trim().slice(0, 300),
        description: (typeof m.description === 'string' ? m.description.trim() : '').slice(0, 2000),
        order: typeof m.order === 'number' ? m.order : idx + 1,
      }));

    const cleanResources = (roadmap.resources || [])
      .filter((r) => r && typeof r.title === 'string' && r.title.trim())
      .map((r) => ({
        title: r.title.trim().slice(0, 300),
        url: typeof r.url === 'string' && r.url.startsWith('http') ? r.url.slice(0, 500) : null,
        type: (typeof r.type === 'string' ? r.type : 'article').slice(0, 50),
      }));

    const cleanDays = (Array.isArray(roadmap.days) ? roadmap.days : [])
      .filter((d) => d && typeof d.title === 'string' && d.title.trim())
      .map((d, idx) => ({
        day: typeof d.day === 'number' && d.day > 0 ? d.day : idx + 1,
        week: typeof d.week === 'number' ? d.week : Math.floor(idx / 7) + 1,
        phase: (typeof d.phase === 'string' ? d.phase : null)?.slice(0, 200) || null,
        title: d.title.trim().slice(0, 300),
        description: (typeof d.description === 'string' ? d.description.trim() : '').slice(0, 2000),
        type: (typeof d.type === 'string' ? d.type : 'lesson').slice(0, 50),
      }))
      .filter((d, i, arr) => arr.findIndex((x) => x.day === d.day) === i);

    if (cleanMilestones.length === 0) {
      cleanMilestones.push({
        title: 'Core Curriculum Mastery',
        description: 'Master foundational and advanced syllabus topics',
        order: 1,
      });
    }

    const effectiveDuration = cleanDays.length || roadmap.durationDays || 30;
    const planJson = {
      title: (roadmap.title || 'Curriculum Roadmap').slice(0, 300),
      description: (roadmap.description || 'Custom Curriculum Roadmap').slice(0, 2000),
      category: (roadmap.category || 'General').slice(0, 100),
      durationDays: effectiveDuration,
      skillLevel: roadmap.skillLevel || 'beginner',
      language: effectiveLanguage,
      milestones: cleanMilestones,
      resources: cleanResources,
      days: cleanDays,
      advice: (roadmap.advice || '').slice(0, 2000),
      curriculumFileName: fileName.slice(0, 255),
    };

    const goal = await this.prisma.goal.create({
      data: {
        title: planJson.title,
        description: (roadmap.description || 'Custom Curriculum Roadmap').slice(0, 3000),
        category: planJson.category,
        durationDays: effectiveDuration,
        skillLevel: planJson.skillLevel,
        language: effectiveLanguage,
        planJson: JSON.parse(JSON.stringify(planJson)),
        userId: user.id,
        milestones: { create: cleanMilestones },
        resources: { create: cleanResources },
        tasks: { create: cleanDays },
      },
      select: GOAL_SELECT,
    });

    if (access.hasUnfinishedGoal && access.approvedRequest) {
      await this.roadmapAccess.consumeApprovedRoadmapRequest(user.id, goal.id);
    }

    return { goal, roadmap: planJson, text: extractedText, fileName, charCount: extractedText.length };
  }
}
