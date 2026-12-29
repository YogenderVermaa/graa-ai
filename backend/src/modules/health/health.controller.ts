import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { EmbeddingsClientService } from '../../shared/embeddings-client.service';
import { PrismaService } from '../../database/prisma.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingsClientService,
  ) {}

  @Get()
  async check() {
    let dbOk = false;
    try {
      await this.prisma.$queryRawUnsafe('SELECT 1');
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const embeddingService = await this.embeddings.checkHealth();
    const isProd = process.env.NODE_ENV === 'production';
    return {
      status: dbOk ? 'ok' : 'degraded',
      service: 'graa-ai-backend',
      architecture: 'NestJS MVC',
      database: { connected: dbOk },
      embeddingService: isProd
        ? { reachable: embeddingService.reachable }
        : embeddingService,
      timestamp: new Date().toISOString(),
    };
  }
}
