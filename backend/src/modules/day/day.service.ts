import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppLogger } from '../../common/logger/app-logger.service';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { AiService, PracticeTask, QuizQuestion } from '../../shared/ai.service';
import { RagService } from '../../shared/rag.service';
import { RoadmapAccessService } from '../../shared/roadmap-access.service';
import { DualVideoResult, ScraperService, VideoResult } from '../../shared/scraper.service';
import { DayModel } from './day.model';

const PASS_RATIO = 0.7;

interface LessonShape {
  summary?: string;
  sections?: { heading: string; body: string }[];
  keyPoints?: string[];
}
interface DocShape {
  title: string;
  source: string;
  snippet?: string;
}

function buildGrounding(text: unknown, docs: unknown): string {
  const lesson = (text || {}) as LessonShape;
  const parts: string[] = [];
  if (lesson.summary) parts.push(lesson.summary);
  for (const s of lesson.sections ?? []) parts.push(`${s.heading}: ${s.body}`);
  if (lesson.keyPoints?.length) parts.push(`Key points: ${lesson.keyPoints.join('; ')}`);
  for (const d of (Array.isArray(docs) ? docs : []) as DocShape[]) {
    if (d.snippet) parts.push(`${d.title}: ${d.snippet}`);
  }
  return parts.join('\n').slice(0, 6000);
}

function parseStoredVideo(raw: unknown): { global: VideoResult | null; localized: VideoResult | null } {
  if (!raw || typeof raw !== 'object') return { global: null, localized: null };
  const obj = raw as Record<string, unknown>;
  if ('global' in obj || 'localized' in obj) {
    return {
      global: (obj.global as VideoResult | null | undefined) ?? null,
      localized: (obj.localized as VideoResult | null | undefined) ?? null,
    };
  }
  if (typeof obj.videoId === 'string') return { global: raw as VideoResult, localized: null };
  return { global: null, localized: null };
}

@Injectable()
export class DayService {
  constructor(
    private readonly dayModel: DayModel,
    private readonly scraper: ScraperService,
    private readonly ai: AiService,
    private readonly rag: RagService,
    private readonly roadmapAccess: RoadmapAccessService,
    private readonly prisma: PrismaService,
    private readonly logger: AppLogger,
  ) {}

  private parseDay(dayStr: string): number {
    const day = parseInt(dayStr, 10);
    if (!Number.isInteger(day) || day < 1) throw new BadRequestException('Invalid day');
    return day;
  }

  /**
   * Server-side enforcement of sequential day unlocking so callers cannot bypass
   * the UI lock via direct API requests.
   */
  private async assertDayUnlocked(goalId: string, day: number, userId: string): Promise<void> {
    const goal = await this.dayModel.findOwnedGoalWithTasks(goalId, userId);
    if (!goal) throw new NotFoundException('Not found');
    if (goal.tasks.length === 0) return;
    const sorted = [...goal.tasks].sort((a, b) => a.day - b.day);
    const maxDay = sorted[sorted.length - 1].day;
    const firstIncomplete = sorted.find((t) => !t.completed)?.day ?? maxDay;
    if (day > firstIncomplete) {
      throw new ForbiddenException({
        error: `Day ${day} is locked. Finish Day ${firstIncomplete} first.`,
        code: 'DAY_LOCKED',
        firstIncomplete,
      });
    }
  }

  async getPageData(goalId: string, dayStr: string, userId: string) {
    await this.prisma.ensureDatabaseSchema();
    const day = this.parseDay(dayStr);
    const goal = await this.dayModel.findOwnedGoalWithTasks(goalId, userId);
    if (!goal) throw new NotFoundException('Not found');

    const task = goal.tasks.find((t) => t.day === day) ?? null;
    const maxDay = goal.tasks.reduce((m, t) => Math.max(m, t.day), 0);
    const totalDays = goal.durationDays || maxDay || day;
    const sorted = [...goal.tasks].sort((a, b) => a.day - b.day);
    const firstIncomplete = sorted.find((t) => !t.completed)?.day ?? (maxDay || day);
    const locked = goal.tasks.length > 0 && day > firstIncomplete;

    const [passedAttempt, lastAttempt] = await Promise.all([
      this.dayModel.findPassedAttempt(goal.id, day, userId),
      this.dayModel.findLastAttempt(goal.id, day, userId),
    ]);

    return {
      goalId: goal.id,
      goalTitle: goal.title,
      day,
      totalDays,
      firstIncomplete,
      locked,
      task,
      initialQuizPassed: Boolean(passedAttempt),
      lastAttempt,
    };
  }

  async getDayContent(goalId: string, dayStr: string, userId: string, refresh: boolean) {
    await this.prisma.ensureDatabaseSchema();
    const day = this.parseDay(dayStr);
    const goal = await this.dayModel.findOwnedGoal(goalId, userId);
    if (!goal) throw new NotFoundException('Not found');
    await this.assertDayUnlocked(goalId, day, userId);

    const task = await this.dayModel.findTask(goalId, day);

    if (!refresh) {
      const cached = await this.dayModel.findDayContent(goalId, day);
      if (cached) {
        return { task, content: { video: cached.video, docs: cached.docs, text: cached.text }, cached: true };
      }
    }

    const topic = task?.title || `${goal.title} — day ${day}`;
    const description = task?.description || '';
    const sources = await this.scraper.gatherSources(topic, {
      goalTitle: goal.title,
      phase: task?.phase ?? undefined,
      category: goal.category,
      description,
      language: goal.language,
    });
    const lesson = await this.ai.generateDayLesson(topic, description, sources.snippets, goal.language);
    const content = {
      video: sources.video ?? undefined,
      docs: sources.docs.map((d) => ({ title: d.title, url: d.url, source: d.source, snippet: d.snippet })),
      text: lesson,
    };

    const videoJson: Prisma.InputJsonValue | typeof Prisma.JsonNull = content.video
      ? (content.video as unknown as Prisma.InputJsonValue)
      : Prisma.JsonNull;
    const docsJson = content.docs as unknown as Prisma.InputJsonValue;
    const textJson = content.text as unknown as Prisma.InputJsonValue;

    await this.dayModel.upsertDayContent(
      goalId,
      day,
      { goalId, day, video: videoJson, docs: docsJson, text: textJson },
      { video: videoJson, docs: docsJson, text: textJson, ...(refresh ? { practice: Prisma.JsonNull } : {}) },
    );

    if (refresh) {
      await this.dayModel.deleteQuiz(goalId, day);
    }

    // Best-effort RAG indexing via Python embedding microservice
    try {
      await this.rag.indexDayContent(goalId, day, { lesson: content.text, docs: content.docs });
    } catch (err) {
      this.logger.warn('RAG', 'Failed to index day content for RAG', {
        goalId,
        day,
        err: err instanceof Error ? err.message : String(err),
      });
    }

    return { task, content, cached: false };
  }

  async toggleDayCompletion(goalId: string, dayStr: string, userId: string, completed?: boolean) {
    await this.prisma.ensureDatabaseSchema();
    const day = this.parseDay(dayStr);
    await this.assertDayUnlocked(goalId, day, userId);
    const task = await this.dayModel.findTask(goalId, day);
    if (!task) throw new NotFoundException('Not found');

    const nextCompleted = typeof completed === 'boolean' ? completed : !task.completed;
    const updated = await this.dayModel.updateTaskCompletion(task.id, nextCompleted);
    await this.roadmapAccess.setTaskCompletionTimestamp(goalId, day, nextCompleted);
    const goalCompleted = await this.roadmapAccess.syncGoalCompletionStatus(goalId);
    return { task: updated, goalCompleted };
  }

  async reverifyVideo(
    goalId: string,
    dayStr: string,
    user: AuthUser,
    body: { language?: string; type?: 'global' | 'localized' | 'both' },
  ) {
    await this.prisma.ensureDatabaseSchema();
    const day = this.parseDay(dayStr);
    const goal = await this.dayModel.findOwnedGoal(goalId, user.id);
    if (!goal) throw new NotFoundException('Goal not found');

    const task = await this.dayModel.findTask(goalId, day);
    const topic = task?.title || `${goal.title} — day ${day}`;
    const description = task?.description || '';
    const effectiveLanguage = body?.language || goal.language || user.language || 'en';
    const reqType = body?.type === 'global' || body?.type === 'localized' ? body.type : 'both';
    const phase = task?.phase ?? undefined;

    const existingContent = await this.dayModel.findDayContent(goalId, day);
    const { global: existingGlobal, localized: existingLocalized } = parseStoredVideo(existingContent?.video);

    let video: DualVideoResult | null = null;
    let localizedNotFound = false;

    if (reqType === 'localized' && effectiveLanguage !== 'en') {
      const localizedVid = await this.scraper.searchYouTube(topic, {
        goalTitle: goal.title, phase, category: goal.category, description, language: effectiveLanguage, strictLanguage: true,
      });
      const globalVid =
        existingGlobal ??
        (await this.scraper.searchYouTube(topic, {
          goalTitle: goal.title, phase, category: goal.category, description, language: 'en', strictLanguage: false,
        }));
      localizedNotFound = !localizedVid;
      const primary = localizedVid || globalVid;
      if (primary) {
        video = {
          global: globalVid,
          localized: localizedVid,
          activeType: localizedVid ? 'localized' : 'global',
          ...primary,
        };
      }
    } else if (reqType === 'global' || (reqType === 'localized' && effectiveLanguage === 'en')) {
      const globalVid = await this.scraper.searchYouTube(topic, {
        goalTitle: goal.title, phase, category: goal.category, description, language: 'en', strictLanguage: false,
      });
      const localizedVid = effectiveLanguage === 'en' ? null : existingLocalized;
      const primary = globalVid || localizedVid;
      if (primary) {
        video = { global: globalVid, localized: localizedVid, activeType: 'global', ...primary };
      }
    } else {
      video = await this.scraper.searchDualYouTube(topic, {
        goalTitle: goal.title, phase, category: goal.category, description, language: effectiveLanguage,
      });
      localizedNotFound = effectiveLanguage !== 'en' && !video?.localized;
    }

    const videoJson: Prisma.InputJsonValue | typeof Prisma.JsonNull = video
      ? (video as unknown as Prisma.InputJsonValue)
      : Prisma.JsonNull;

    await this.dayModel.upsertDayContent(
      goalId,
      day,
      { goalId, day, video: videoJson, docs: Prisma.JsonNull, text: Prisma.JsonNull },
      { video: videoJson },
    );

    return { video, localizedNotFound };
  }

  async getQuiz(goalId: string, dayStr: string, userId: string) {
    await this.prisma.ensureDatabaseSchema();
    const day = this.parseDay(dayStr);
    const goal = await this.dayModel.findOwnedGoal(goalId, userId);
    if (!goal) throw new NotFoundException('Not found');

    let quiz = await this.dayModel.findQuiz(goalId, day);
    if (!quiz) {
      const [task, content] = await Promise.all([
        this.dayModel.findTask(goalId, day),
        this.dayModel.findDayContent(goalId, day),
      ]);
      const topic = task?.title || `${goal.title} — day ${day}`;
      const grounding = content ? buildGrounding(content.text, content.docs) : '';
      const questions = await this.ai.generateQuiz(topic, task?.description || '', grounding, 5, goal.language);
      if (questions.length === 0) throw new BadRequestException('Could not generate a quiz');
      quiz = await this.dayModel.createQuiz(goalId, day, questions as unknown as Prisma.InputJsonValue);
    }

    const questions = quiz.questions as unknown as QuizQuestion[];
    const lastAttempt = await this.dayModel.findLastAttempt(goalId, day, userId);
    return {
      questions: questions.map((q) => ({ question: q.question, options: q.options })),
      lastAttempt,
    };
  }

  async submitQuiz(goalId: string, dayStr: string, userId: string, answers: number[]) {
    await this.prisma.ensureDatabaseSchema();
    const day = this.parseDay(dayStr);
    const goal = await this.dayModel.findOwnedGoal(goalId, userId);
    if (!goal) throw new NotFoundException('Not found');
    if (!Array.isArray(answers)) throw new BadRequestException('Answers are required');

    const quiz = await this.dayModel.findQuiz(goalId, day);
    if (!quiz) throw new NotFoundException('Quiz not found');

    const questions = quiz.questions as unknown as QuizQuestion[];
    const results = questions.map((q, i) => {
      const chosen = typeof answers[i] === 'number' ? answers[i] : -1;
      return { chosen, correct: chosen === q.answerIndex, answerIndex: q.answerIndex, explanation: q.explanation };
    });
    const score = results.filter((r) => r.correct).length;
    const total = questions.length;
    const passed = total > 0 && score / total >= PASS_RATIO;

    await this.dayModel.createQuizAttempt({ goalId, day, userId, score, total, passed });
    return { score, total, passed, passRatio: PASS_RATIO, results };
  }

  async getPractice(goalId: string, dayStr: string, userId: string) {
    await this.prisma.ensureDatabaseSchema();
    const day = this.parseDay(dayStr);
    const goal = await this.dayModel.findOwnedGoal(goalId, userId);
    if (!goal) throw new NotFoundException('Not found');

    const passed = await this.dayModel.findPassedAttempt(goalId, day, userId);
    if (!passed) throw new ForbiddenException('Pass the quiz to unlock practice');

    const content = await this.dayModel.findDayContent(goalId, day);
    const existing = content?.practice as unknown as PracticeTask | null;
    if (existing?.title) return { task: existing };

    const dayTask = await this.dayModel.findTask(goalId, day);
    const topic = dayTask?.title || `${goal.title} — day ${day}`;
    const grounding = content ? buildGrounding(content.text, content.docs) : '';
    const task = await this.ai.generatePracticeTask(
      topic,
      dayTask?.description || '',
      goal.category,
      grounding,
      dayTask?.type,
      goal.language,
    );
    const taskJson = task as unknown as Prisma.InputJsonValue;
    await this.dayModel.upsertDayContent(
      goalId,
      day,
      { goalId, day, practice: taskJson },
      { practice: taskJson },
    );
    return { task };
  }

  async submitPractice(
    goalId: string,
    dayStr: string,
    userId: string,
    body: { code?: string; submission?: string; language?: string },
  ) {
    await this.prisma.ensureDatabaseSchema();
    const day = this.parseDay(dayStr);
    const goal = await this.dayModel.findOwnedGoal(goalId, userId);
    if (!goal) throw new NotFoundException('Not found');

    const work =
      typeof body.code === 'string' && body.code.trim()
        ? body.code
        : typeof body.submission === 'string'
        ? body.submission
        : '';
    if (!work.trim()) throw new BadRequestException('A submission is required');

    const content = await this.dayModel.findDayContent(goalId, day);
    const task = content?.practice as unknown as PracticeTask | null;
    if (!task) throw new NotFoundException('No practice task for this day');

    const descriptor = body.code
      ? `${typeof body.language === 'string' ? body.language : task.language} code`
      : 'written answer / approach';

    const result = await this.ai.evaluateSubmission(
      { title: task.title, instructions: task.instructions, checklist: task.checklist },
      work,
      descriptor,
      goal.language,
    );

    if (result.passed) {
      await this.dayModel.completeDayTasks(goalId, day);
      await this.roadmapAccess.setTaskCompletionTimestamp(goalId, day, true);
      await this.roadmapAccess.syncGoalCompletionStatus(goalId);
    }

    return result;
  }
}
