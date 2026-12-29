import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { getLanguage, isLanguageAllowed } from '../../common/constants/languages';
import { PrismaService } from '../../database/prisma.service';
import { AiService } from '../../shared/ai.service';
import { CryptoService } from '../../shared/crypto.service';
import { SaveAiKeyDto } from './dto/ai-key.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ProfileModel } from './profile.model';

@Injectable()
export class ProfileService {
  constructor(
    private readonly profileModel: ProfileModel,
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly crypto: CryptoService,
  ) {}

  async getProfile(userId: string) {
    await this.prisma.ensureDatabaseSchema();
    const user = await this.profileModel.findProfile(userId);
    if (!user) throw new NotFoundException('User profile not found');
    const completedDays = await this.profileModel.countCompletedDays(userId);
    return { user, completedDays };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    await this.prisma.ensureDatabaseSchema();
    const existing = await this.profileModel.findLanguagePrefs(userId);
    if (!existing) throw new NotFoundException('User not found');

    const data: { name?: string; learningStyle?: string | null; language?: string; primaryLanguage?: string } = {};
    if (typeof dto.name === 'string' && dto.name.trim()) data.name = dto.name.trim();
    if (typeof dto.learningStyle === 'string') data.learningStyle = dto.learningStyle || null;

    let effectivePrimary = existing.primaryLanguage;
    if (!effectivePrimary && typeof dto.primaryLanguage === 'string' && dto.primaryLanguage.trim()) {
      effectivePrimary = getLanguage(dto.primaryLanguage.trim()).code;
      data.primaryLanguage = effectivePrimary;
    }

    if (typeof dto.language === 'string' && dto.language.trim()) {
      const requested = getLanguage(dto.language.trim()).code;
      if (effectivePrimary && !isLanguageAllowed(requested, effectivePrimary)) {
        throw new BadRequestException('Only your starting language and English are available.');
      }
      data.language = requested;
    }

    return this.profileModel.updateProfile(userId, data);
  }

  async getAiKeyStatus(userId: string) {
    await this.prisma.ensureDatabaseSchema();
    const meta = await this.profileModel.findAiKeyMeta(userId);
    if (!meta) throw new NotFoundException('User not found');
    return meta;
  }

  async saveAiKey(userId: string, dto: SaveAiKeyDto) {
    await this.prisma.ensureDatabaseSchema();
    const cleanKey = dto.apiKey.trim();

    if (dto.provider === 'groq' && !cleanKey.startsWith('gsk_')) {
      throw new BadRequestException('Groq API keys start with "gsk_". Please double-check your key.');
    }
    if (dto.provider === 'openrouter' && !cleanKey.startsWith('sk-or-')) {
      throw new BadRequestException('OpenRouter API keys start with "sk-or-". Please double-check your key.');
    }

    try {
      await this.ai.validateApiKey(dto.provider, cleanKey);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid API key');
    }

    const encrypted = this.crypto.encrypt(cleanKey);
    const masked = this.crypto.maskKey(cleanKey);
    return this.profileModel.saveAiKey(userId, {
      aiProvider: dto.provider,
      aiApiKeyEnc: encrypted,
      aiKeyHint: masked,
    });
  }

  async removeAiKey(userId: string) {
    await this.prisma.ensureDatabaseSchema();
    return this.profileModel.clearAiKey(userId);
  }

  async skipAiKey(userId: string) {
    await this.prisma.ensureDatabaseSchema();
    return this.profileModel.skipAiKey(userId);
  }
}
