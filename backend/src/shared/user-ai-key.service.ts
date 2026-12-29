import { Injectable } from '@nestjs/common';
import { AppLogger } from '../common/logger/app-logger.service';
import { PrismaService } from '../database/prisma.service';
import { CryptoService } from './crypto.service';

export type ByokProvider = 'groq' | 'gemini' | 'openrouter';

export interface ResolvedUserAiKey {
  provider: ByokProvider;
  apiKey: string;
}

@Injectable()
export class UserAiKeyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly logger: AppLogger,
  ) {}

  async getDecryptedKey(userId?: string): Promise<ResolvedUserAiKey | null> {
    if (!userId) return null;
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { aiProvider: true, aiApiKeyEnc: true },
      });
      if (!user?.aiApiKeyEnc || !user.aiProvider) return null;
      const provider = user.aiProvider.toLowerCase();
      if (provider !== 'groq' && provider !== 'gemini' && provider !== 'openrouter') return null;
      const apiKey = this.crypto.decrypt(user.aiApiKeyEnc);
      if (!apiKey) return null;
      return { provider, apiKey };
    } catch (err) {
      this.logger.warn('BYOK', 'Failed to decrypt user AI key; falling back to platform key', {
        userId,
        err: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }
}
