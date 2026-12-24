import { Global, Module } from '@nestjs/common';
import { AiService } from './ai.service';
import { CurriculumParserService } from './curriculum-parser.service';
import { EmbeddingsClientService } from './embeddings-client.service';
import { MailerService } from './mailer.service';
import { RagService } from './rag.service';
import { RoadmapAccessService } from './roadmap-access.service';
import { ScraperService } from './scraper.service';

@Global()
@Module({
  providers: [
    AiService,
    EmbeddingsClientService,
    RagService,
    MailerService,
    RoadmapAccessService,
    ScraperService,
    CurriculumParserService,
  ],
  exports: [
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
