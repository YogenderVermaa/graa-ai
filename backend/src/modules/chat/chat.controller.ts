import { Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OtpVerifiedGuard } from '../../common/guards/otp-verified.guard';
import type { AuthUser } from '../../common/types/auth-user.type';
import { PrismaService } from '../../database/prisma.service';
import { AiService } from '../../shared/ai.service';
import { RagService } from '../../shared/rag.service';
import { UserAiKeyService } from '../../shared/user-ai-key.service';
import { ChatRequestDto } from './dto/chat.dto';

@ApiTags('Chat (RAG)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, OtpVerifiedGuard)
@Controller('chat')
export class ChatController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rag: RagService,
    private readonly ai: AiService,
    private readonly userAiKey: UserAiKeyService,
  ) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async streamChat(
    @CurrentUser() user: AuthUser,
    @Body() body: ChatRequestDto,
    @Res() res: Response,
  ) {
    await this.prisma.ensureDatabaseSchema();

    let augmentedContext = body.goalContext;
    let targetLanguage = body.language || user.language || 'en';

    if (typeof body.goalId === 'string' && body.goalId) {
      const owns = await this.prisma.goal.findFirst({
        where: { id: body.goalId, userId: user.id },
        select: { id: true, language: true },
      });
      if (owns?.language && !body.language) targetLanguage = owns.language;
      const lastUser = [...body.messages].reverse().find((m) => m.role === 'user');
      if (owns && lastUser?.content) {
        const chunks = await this.rag.retrieve(body.goalId, lastUser.content, 5);
        if (chunks.length > 0) {
          const knowledge = chunks.map((c, i) => `[${i + 1}] ${c.content}`).join('\n');
          augmentedContext = `${body.goalContext ? body.goalContext + '\n\n' : ''}Relevant material from the learner's curriculum (use this to answer accurately):\n${knowledge}`;
        }
      }
    }

    const userKey = await this.userAiKey.getDecryptedKey(user.id);
    const stream = await this.ai.openMentorChatStream(body.messages, augmentedContext, {
      language: targetLanguage,
      apiKey: userKey?.apiKey,
      userProvider: userKey?.provider,
    });

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const reader = stream.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(Buffer.from(value));
      }
    } finally {
      reader.cancel().catch(() => {});
      res.end();
    }
  }
}
