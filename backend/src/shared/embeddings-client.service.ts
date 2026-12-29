import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { AppLogger } from '../common/logger/app-logger.service';

@Injectable()
export class EmbeddingsClientService {
  private readonly serviceUrl: string;
  private readonly apiKey: string;
  readonly embeddingDim: number;

  // Fallback Jina API state if Python embedding service is temporarily unreachable
  private readonly keyCooldowns = new Map<string, number>();
  private rrIndex = 0;

  constructor(private readonly logger: AppLogger) {
    this.serviceUrl = (process.env.EMBEDDING_SERVICE_URL || 'http://localhost:8001').replace(/\/+$/, '');
    this.apiKey = (process.env.EMBEDDING_SERVICE_API_KEY || '').trim();
    this.embeddingDim = Number(process.env.EMBEDDING_DIM || 384);
  }

  private getJinaFallbackKeys(): string[] {
    const found: string[] = [];
    for (const [k, v] of Object.entries(process.env)) {
      if (!v || typeof v !== 'string' || !v.trim()) continue;
      if (/^EMBEDDINGS?_API_KEY.*$/i.test(k) || /^EMBEDDINGS?_KEY.*$/i.test(k) || /^JINA_API_KEY.*$/i.test(k)) {
        found.push(v.trim());
      }
    }
    return Array.from(new Set(found));
  }

  get isEnabled(): boolean {
    return Boolean(this.serviceUrl) || this.getJinaFallbackKeys().length > 0;
  }

  private isKeyHealthy(key: string): boolean {
    const until = this.keyCooldowns.get(key);
    if (!until) return true;
    if (Date.now() > until) {
      this.keyCooldowns.delete(key);
      return true;
    }
    return false;
  }

  private getBalancedJinaKeys(): string[] {
    const keys = this.getJinaFallbackKeys();
    if (keys.length <= 1) return keys;
    this.rrIndex = (this.rrIndex + 1) % keys.length;
    const rotated: string[] = [];
    for (let i = 0; i < keys.length; i++) {
      rotated.push(keys[(this.rrIndex + i) % keys.length]);
    }
    return rotated.sort((a, b) => Number(!this.isKeyHealthy(a)) - Number(!this.isKeyHealthy(b)));
  }

  private async embedViaPythonService(texts: string[]): Promise<number[][]> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers['X-API-Key'] = this.apiKey;

    if (texts.length === 1) {
      const res = await axios.post<{ embedding: number[] }>(
        `${this.serviceUrl}/embed`,
        { text: texts[0], normalize: true },
        { headers, timeout: 30000 },
      );
      return [res.data.embedding];
    }

    const res = await axios.post<{ embeddings: number[][] }>(
      `${this.serviceUrl}/embed/batch`,
      { texts, normalize: true },
      { headers, timeout: 45000 },
    );
    return res.data.embeddings;
  }

  private async embedViaJinaFallback(texts: string[]): Promise<number[][]> {
    const keys = this.getBalancedJinaKeys();
    if (keys.length === 0) {
      throw new Error('No Jina fallback API keys configured.');
    }
    const apiUrl = process.env.EMBEDDINGS_API_URL || 'https://api.jina.ai/v1/embeddings';
    const model = process.env.EMBEDDINGS_MODEL || 'jina-embeddings-v3';
    let lastError: Error | null = null;

    for (let round = 0; round < 2; round++) {
      for (const key of this.getBalancedJinaKeys()) {
        if (!this.isKeyHealthy(key) && round < 1) continue;
        try {
          const res = await axios.post<{ data?: Array<{ embedding: number[]; index?: number }> }>(
            apiUrl,
            { model, input: texts, dimensions: this.embeddingDim },
            {
              headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
              timeout: 30000,
            },
          );
          const rows = res.data?.data ?? [];
          return rows
            .slice()
            .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
            .map((r) => r.embedding);
        } catch (err: any) {
          lastError = err instanceof Error ? err : new Error(String(err));
          const status = axios.isAxiosError(err) ? err.response?.status : undefined;
          if (status === 429) this.keyCooldowns.set(key, Date.now() + 35000);
          else if (status === 401 || status === 403) this.keyCooldowns.set(key, Date.now() + 300000);
          else this.keyCooldowns.set(key, Date.now() + 15000);
        }
      }
    }
    throw lastError || new Error('All Jina embedding keys failed.');
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    try {
      return await this.embedViaPythonService(texts);
    } catch (err) {
      this.logger.warn('EMBEDDINGS', 'Python embedding microservice failed; trying Jina fallback if configured', {
        url: this.serviceUrl,
        err: err instanceof Error ? err.message : String(err),
      });
      if (this.getJinaFallbackKeys().length > 0) {
        return this.embedViaJinaFallback(texts);
      }
      throw err;
    }
  }

  async embed(text: string): Promise<number[]> {
    const [vec] = await this.embedBatch([text]);
    return vec;
  }

  toVectorLiteral(vec: number[]): string {
    return `[${vec.join(',')}]`;
  }

  async checkHealth(): Promise<{ reachable: boolean; url: string; details?: unknown }> {
    try {
      const res = await axios.get(`${this.serviceUrl}/health`, { timeout: 5000 });
      return { reachable: true, url: this.serviceUrl, details: res.data };
    } catch (err) {
      return {
        reachable: false,
        url: this.serviceUrl,
        details: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
