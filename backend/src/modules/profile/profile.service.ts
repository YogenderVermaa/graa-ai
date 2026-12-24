import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { getLanguage, isLanguageAllowed } from '../../common/constants/languages';
import { PrismaService } from '../../database/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ProfileModel } from './profile.model';

@Injectable()
export class ProfileService {
  constructor(
    private readonly profileModel: ProfileModel,
    private readonly prisma: PrismaService,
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
}
