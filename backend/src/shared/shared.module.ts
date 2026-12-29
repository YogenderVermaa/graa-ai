import { Global, Module } from '@nestjs/common';
import { AiService } from './ai.service';
import { CryptoService } from './crypto.service';
import { CurriculumParserService } from './curriculum-parser.service';
import { EmbeddingsClientService } from './embeddings-client.service';
import { MailerService } from './mailer.service';
import { RagService } from './rag.service';
import { RoadmapAccessService } from './roadmap-access.service';
import { ScraperService } from './scraper.service';
import { UserAiKeyService } from './user-ai-key.service';

@Global()
@Module({
  providers: [
    CryptoService,
    UserAiKeyService,
    AiService,
    EmbeddingsClientService,
    RagService,
    MailerService,
    RoadmapAccessService,
    ScraperService,
    CurriculumParserService,
  ],
  exports: [
    CryptoService,
    UserAiKeyService,
    AiService,
    EmbeddingsClientService,
    RagService,
    MailerService,
    RoadmapAccessService,
    ScraperService,
    CurriculumParserService,
  ],
})
export class SharedModule {}
