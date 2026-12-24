import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { AppLogger } from '../common/logger/app-logger.service';
import { EmbeddingsClientService } from './embeddings-client.service';

export interface IndexableDay {
  lesson?: {
    summary?: string;
    sections?: { heading: string; body: string }[];
    keyPoints?: string[];
    practiceHint?: string;
  } | null;
  docs?: { title: string; source: string; snippet?: string }[];
}

export interface RetrievedChunk {
  content: string;
  source: string;
  score: number;
}

@Injectable()
export class RagService {
  private storeReady: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingsClientService,
    private readonly logger: AppLogger,
  ) {}

  ensureStore(): Promise<void> {
    if (!this.storeReady) {
      this.storeReady = (async () => {
        const dim = Number(this.embeddings.embeddingDim);
        if (!Number.isInteger(dim) || dim < 1 || dim > 4096) {
          throw new Error(`Invalid EMBEDDING_DIM value: ${this.embeddings.embeddingDim}`);
        }
        await this.prisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS vector');
        await this.prisma.$executeRawUnsafe(
          `CREATE TABLE IF NOT EXISTS content_chunks (
            id text PRIMARY KEY,
            goal_id text NOT NULL,
            day int,
            source text,
            content text NOT NULL,
            embedding vector(${dim})
          )`,
        );
        await this.prisma.$executeRawUnsafe(
          'CREATE INDEX IF NOT EXISTS content_chunks_goal_idx ON content_chunks (goal_id)',
        );
      })().catch((err) => {
        this.storeReady = null;
        throw err;
      });
    }
    return this.storeReady;
  }

  private splitIntoChunks(text: string, maxLen = 900): string[] {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    if (clean.length <= maxLen) return [clean];
    const sentences = clean.split(/(?<=[.!?])\s+/);
    const chunks: string[] = [];
    let current = '';
    for (const s of sentences) {
      if ((current + ' ' + s).length > maxLen && current) {
        chunks.push(current.trim());
        current = s;
      } else {
        current += ' ' + s;
      }
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks;
  }

  async indexDayContent(goalId: string, day: number, data: IndexableDay): Promise<number> {
    if (!this.embeddings.isEnabled) return 0;
    await this.ensureStore();

    const raw: { source: string; text: string }[] = [];
    const lesson = data.lesson;
    if (lesson?.summary) raw.push({ source: 'lesson:summary', text: lesson.summary });
    for (const s of lesson?.sections ?? []) {
      raw.push({ source: 'lesson:section', text: `${s.heading}. ${s.body}` });
    }
    if (lesson?.keyPoints?.length) {
      raw.push({ source: 'lesson:keypoints', text: lesson.keyPoints.join('. ') });
    }
    if (lesson?.practiceHint) {
      raw.push({ source: 'lesson:practice', text: lesson.practiceHint });
    }
    for (const d of data.docs ?? []) {
      if (d.snippet) raw.push({ source: `doc:${d.source}`, text: `${d.title}. ${d.snippet}` });
    }

    const chunks = raw.flatMap((r) =>
      this.splitIntoChunks(r.text).map((text) => ({ source: r.source, text })),
    );
    if (chunks.length === 0) return 0;

    const vectors = await this.embeddings.embedBatch(chunks.map((c) => c.text));

    await this.prisma.$executeRawUnsafe(
      'DELETE FROM content_chunks WHERE goal_id = $1 AND day = $2',
      goalId,
      day,
    );

    for (let i = 0; i < chunks.length; i++) {
      await this.prisma.$executeRawUnsafe(
        'INSERT INTO content_chunks (id, goal_id, day, source, content, embedding) VALUES ($1,$2,$3,$4,$5,$6::vector)',
        randomUUID(),
        goalId,
        day,
        chunks[i].source,
        chunks[i].text,
        this.embeddings.toVectorLiteral(vectors[i]),
      );
    }

    return chunks.length;
  }

  async retrieve(goalId: string, query: string, k = 5): Promise<RetrievedChunk[]> {
    if (!this.embeddings.isEnabled) return [];
    try {
      await this.ensureStore();
      const vec = this.embeddings.toVectorLiteral(await this.embeddings.embed(query));
      return await this.prisma.$queryRawUnsafe<RetrievedChunk[]>(
        `SELECT content, source, 1 - (embedding <=> $1::vector) AS score
         FROM content_chunks
         WHERE goal_id = $2
         ORDER BY embedding <=> $1::vector
         LIMIT $3`,
        vec,
        goalId,
        k,
      );
    } catch (err) {
      this.logger.warn('RAG', 'RAG retrieve failed', {
        goalId,
        err: err instanceof Error ? err.message : String(err),
      });
      return [];
    }
  }
}
